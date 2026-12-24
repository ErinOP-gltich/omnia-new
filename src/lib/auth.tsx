import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { toast } from "sonner";

export type User = { uid: string; name: string; email: string; plan: string };
export const PLANS = ["Starter", "Family", "Business"] as const;

/** Firebase, downloaded the first time it is needed. */
export const backend = () => import("@/lib/backend");

// Last signed-in user, so the header is right on first paint. Only a hint: Firebase decides who is really signed in.
const HINT = "omnia:me";
const store = {
  get<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage blocked or full: the hint is optional */
    }
  },
};

type Auth = {
  user: User | null;
  /** false until Firebase has confirmed who is signed in */
  ready: boolean;
  connect: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string, plan: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  setPlan: (plan: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(() => store.get<User>(HINT));
  const [ready, setReady] = useState(false);
  const connected = useRef(false);

  const setUser = useCallback((u: User | null) => {
    store.set(HINT, u);
    setUserState(u);
    setReady(true);
  }, []);

  const connect = useCallback(() => {
    if (connected.current) return;
    connected.current = true;
    backend().then(
      (b) => b.watchUser(setUser, () => store.get<User>(HINT)),
      () => {
        connected.current = false;
        toast.error("Can't reach the account service. Check your connection and reload.");
      },
    );
  }, [setUser]);

  // Someone was signed in here before: confirm it in the background. Everyone else never loads Firebase.
  useEffect(() => {
    if (store.get(HINT)) connect();
  }, [connect]);

  const value = useMemo<Auth>(
    () => ({
      user,
      ready,
      connect,
      signIn: async (email, password) => {
        try {
          await (await backend()).signIn(email.trim(), password);
        } catch (e) {
          const old = store.get<Record<string, unknown>>("omnia:users");
          if (old?.[email.trim().toLowerCase()]) throw new Error("OMNIA accounts are now online. Create yours again with the same email and your dashboard comes with you.");
          throw e;
        }
      },
      signUp: async (name, email, password, plan) => setUser(await (await backend()).signUp(name.trim(), email.trim(), password, plan)),
      resetPassword: async (email) => (await backend()).resetPassword(email.trim()),
      signOut: async () => {
        await saver.current?.flush();
        await (await backend()).signOut();
      },
      setPlan: async (plan) => {
        if (!user) return;
        await (await backend()).saveProfile(user.uid, { name: user.name, plan });
        setUser({ ...user, plan });
      },
      deleteAccount: async (password) => {
        await saver.current?.flush(); // or a pending save could recreate the data just deleted
        await (await backend()).deleteAccount(password);
      },
    }),
    [user, ready, connect, setUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext)!;

export const Loading = ({ children = "Unlocking your dashboard…" }: { children?: ReactNode }) => (
  <div role="status" className="flex min-h-[70vh] items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
    <span className="animate-pulse">{children}</span>
  </div>
);

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready, connect } = useAuth();
  const location = useLocation();
  const wasIn = useRef(false);
  if (ready && user) wasIn.current = true;
  useEffect(connect, [connect]);
  if (!ready) return <Loading />;
  // keyed by account, so one person's dashboard state can never carry over to the next
  return user ? <div key={user.uid} className="contents">{children}</div> : <Navigate to={wasIn.current ? "/" : "/login"} replace state={{ from: location.pathname }} />;
}

// ---------------- dashboard storage

const saver: { current: { flush: () => Promise<void> } | null } = { current: null };

/** Loads the account's dashboard. A first visit brings over anything saved in this browser before accounts were online. */
export async function loadDashboard<T>(user: User, fresh: () => T): Promise<T> {
  const b = await backend();
  const cloud = await b.loadDashboard<T>(user.uid);
  if (cloud) return cloud;
  const email = user.email.toLowerCase(), key = `omnia:data:${email}`;
  const data = store.get<T>(key) ?? fresh();
  await b.saveDashboard(user.uid, data);
  // now safely online: clear the old browser-only copy and its password hash
  store.set(key, null);
  store.set("omnia:session", null);
  const old = store.get<Record<string, unknown>>("omnia:users");
  if (old) {
    delete old[email];
    store.set("omnia:users", Object.keys(old).length ? old : null);
  }
  return data;
}

/**
 * Saves `value` to the account shortly after each change, and right away when the tab is hidden or the page is left.
 * ponytail: whole-document, last write wins. Two devices edited at the same moment keep the later one; split into
 * per-item documents if people start sharing an account.
 */
export function useAutosave(uid: string, value: unknown) {
  const latest = useRef(value);
  const saved = useRef(value);
  const touch = useRef(() => {});
  useEffect(() => {
    let timer = 0, gone = false, queue = Promise.resolve();
    const save = async () => {
      clearTimeout(timer);
      const v = latest.current, before = saved.current;
      if (v === before) return;
      saved.current = v;
      try {
        await (await backend()).saveDashboard(uid, v);
        toast.dismiss("save");
      } catch {
        saved.current = before;
        if (gone) return void toast.error("Your last change couldn't be saved.", { id: "save", duration: 8000 });
        toast.error("Your last change isn't saved yet. Retrying…", { id: "save", duration: Infinity });
        clearTimeout(timer);
        timer = window.setTimeout(flush, 8000);
      }
    };
    const flush = () => (queue = queue.then(save)); // one at a time, so an older save can never land last
    touch.current = () => {
      clearTimeout(timer);
      timer = window.setTimeout(flush, 700);
    };
    const me = { flush };
    saver.current = me;
    const hide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      gone = true;
      flush();
      if (saver.current === me) saver.current = null;
    };
  }, [uid]);
  useEffect(() => {
    latest.current = value;
    if (value !== saved.current) touch.current();
  }, [value]);
}
