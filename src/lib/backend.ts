// Everything that talks to Firebase. Loaded on demand (see auth.tsx), so signed-out visitors never download it.
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence, createUserWithEmailAndPassword, deleteUser, EmailAuthProvider, indexedDBLocalPersistence, initializeAuth,
  onAuthStateChanged, reauthenticateWithCredential, sendPasswordResetEmail, signInWithEmailAndPassword, signOut as fbSignOut, updateProfile,
  type User as FbUser,
} from "firebase/auth";
import { doc, getDoc, initializeFirestore, setDoc, writeBatch } from "firebase/firestore/lite";
import { firebaseConfig } from "@/config/firebase";
import type { User } from "@/lib/auth";

const app = initializeApp(firebaseConfig);
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
const db = initializeFirestore(app, { ignoreUndefinedProperties: true });
const profileRef = (uid: string) => doc(db, "users", uid);
const dashboardRef = (uid: string) => doc(db, "dashboards", uid);

const messages: Record<string, string> = {
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/user-not-found": "Incorrect email or password.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in, or reset your password.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/weak-password": "Pick a stronger password.",
  "auth/password-does-not-meet-requirements": "Pick a stronger password.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes, or reset your password.",
  "auth/quota-exceeded": "We've sent too many emails today. Try again tomorrow.",
  "auth/network-request-failed": "Can't reach the server. Check your connection and try again.",
};
const code = (e: unknown) => (e as { code?: string })?.code ?? "";
const friendly = (e: unknown) => new Error(messages[code(e)] ?? "Something went wrong on our side. Try again.");
const run = async <T,>(work: Promise<T>) => {
  try {
    return await work;
  } catch (e) {
    throw friendly(e);
  }
};

const toUser = (u: FbUser, profile?: { name?: string; plan?: string }): User => ({
  uid: u.uid,
  email: u.email ?? "",
  name: profile?.name || u.displayName || u.email?.split("@")[0] || "You",
  plan: profile?.plan ?? "Starter",
});

let creating = false; // sign-up reports the user itself once the profile is saved

/** Calls back with the signed-in user (or null) now and on every change, in this tab or another. `last` is the user this browser remembers. */
export const watchUser = (cb: (u: User | null) => void, last: () => User | null) =>
  onAuthStateChanged(auth, async (u) => {
    if (creating) return;
    if (!u) return cb(null);
    const profile = await getDoc(profileRef(u.uid)).then((d) => d.data(), () => {
      const l = last(); // profile unreachable: keep the name and plan we already knew
      return l?.uid === u.uid ? l : undefined;
    });
    if (auth.currentUser?.uid === u.uid) cb(toUser(u, profile));
  });

export const signIn = (email: string, password: string) => run(signInWithEmailAndPassword(auth, email, password));

export async function signUp(name: string, email: string, password: string, plan: string): Promise<User> {
  creating = true;
  try {
    const { user } = await run(createUserWithEmailAndPassword(auth, email, password));
    // the account exists from here on, so a hiccup saving the profile must not look like a failed sign-up
    await updateProfile(user, { displayName: name }).catch(() => {});
    await saveProfile(user.uid, { name, plan }).catch(() => {});
    return toUser(user, { name, plan });
  } finally {
    creating = false;
  }
}

/** Never reveals whether the address has an account. */
export async function resetPassword(email: string) {
  try {
    await sendPasswordResetEmail(auth, email, { url: `${location.origin}/login` });
  } catch (e) {
    if (code(e) === "auth/user-not-found") return;
    // preview and local addresses aren't on the allow list: send the same email without the "continue" link
    if (code(e) === "auth/unauthorized-continue-uri") return run(sendPasswordResetEmail(auth, email));
    throw friendly(e);
  }
}

export const signOut = () => fbSignOut(auth);

export const saveProfile = (uid: string, p: { name: string; plan: string }) => run(setDoc(profileRef(uid), p));

export async function deleteAccount(password: string) {
  const u = auth.currentUser;
  if (!u?.email) throw new Error("Sign in again first.");
  await run(reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password)));
  await run(writeBatch(db).delete(dashboardRef(u.uid)).delete(profileRef(u.uid)).commit()); // both or neither
  await run(deleteUser(u));
}

export const loadDashboard = async <T,>(uid: string) => (await run(getDoc(dashboardRef(uid)))).data()?.data as T | undefined;
export const saveDashboard = (uid: string, data: unknown) => run(setDoc(dashboardRef(uid), { data, updatedAt: new Date().toISOString() }));
