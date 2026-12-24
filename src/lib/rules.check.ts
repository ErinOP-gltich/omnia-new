// Checks firestore.rules on the real project with two throwaway accounts, then deletes them.
// Run after changing the rules: npx tsx src/lib/rules.check.ts
// New rules take up to 10 minutes to reach every Google server; until then results can flip between runs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { firebaseConfig as c } from "../config/firebase";

const auth = async (method: string, body: object) => {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${c.apiKey}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const docs = async (method: string, path: string, token?: string, fields?: object) =>
  (await fetch(`https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: fields && JSON.stringify({ fields }),
  })).status;

const str = (stringValue: string) => ({ stringValue });
const profile = (plan = "Starter", extra = {}) => ({ name: str("Test"), plan: str(plan), ...extra });
const dash = (extra = {}) => ({ data: { mapValue: { fields: { a: str("b") } } }, updatedAt: str(new Date().toISOString()), ...extra });
const newAccount = async () => {
  const email = `check-${randomUUID()}@example.com`, r = await auth("signUp", { email, password: randomUUID(), returnSecureToken: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { email, uid: r.body.localId as string, token: r.body.idToken as string };
};

const people = [await newAccount(), await newAccount()];
const [a, b] = people;
let n = 0;
const expect = async (what: string, got: Promise<number>, want: number) => {
  const status = await got;
  assert.equal(status, want, `${what}: got ${status}, wanted ${want}`);
  console.log("PASS", what);
  n++;
};
try {
  await expect("owner saves profile", docs("PATCH", `users/${a.uid}`, a.token, profile()), 200);
  await expect("owner saves dashboard", docs("PATCH", `dashboards/${a.uid}`, a.token, dash()), 200);
  await expect("owner reads dashboard", docs("GET", `dashboards/${a.uid}`, a.token), 200);
  for (const col of ["users", "dashboards"]) {
    const good = col === "users" ? profile() : dash();
    for (const [who, token] of [["another account", b.token], ["signed-out visitor", undefined]] as const) {
      await expect(`${who} can't read ${col}`, docs("GET", `${col}/${a.uid}`, token), 403);
      await expect(`${who} can't change ${col}`, docs("PATCH", `${col}/${a.uid}`, token, good), 403);
      await expect(`${who} can't delete ${col}`, docs("DELETE", `${col}/${a.uid}`, token), 403);
      await expect(`${who} can't list ${col}`, docs("GET", col, token), 403);
    }
  }
  await expect("made-up plan refused", docs("PATCH", `users/${a.uid}`, a.token, profile("Free forever")), 403);
  await expect("extra profile field refused", docs("PATCH", `users/${a.uid}`, a.token, profile("Starter", { admin: { booleanValue: true } })), 403);
  await expect("huge name refused", docs("PATCH", `users/${a.uid}`, a.token, { ...profile(), name: str("x".repeat(101)) }), 403);
  await expect("extra dashboard field refused", docs("PATCH", `dashboards/${a.uid}`, a.token, dash({ x: str("y") })), 403);
  await expect("other collections closed", docs("PATCH", `anything/${a.uid}`, a.token, dash()), 403);
  await expect("owner deletes profile", docs("DELETE", `users/${a.uid}`, a.token), 200);
  await expect("owner deletes dashboard", docs("DELETE", `dashboards/${a.uid}`, a.token), 200);
  // sign-in errors must not reveal who has an account
  const wrong = await auth("signInWithPassword", { email: a.email, password: "wrong-password" });
  const nobody = await auth("signInWithPassword", { email: `nobody-${randomUUID()}@example.com`, password: "wrong-password" });
  assert.equal(wrong.body.error.message, nobody.body.error.message, "sign-in reveals whether an account exists");
  console.log("PASS sign-in doesn't reveal who has an account");
  n++;
} finally {
  for (const p of people) {
    await docs("DELETE", `users/${p.uid}`, p.token);
    await docs("DELETE", `dashboards/${p.uid}`, p.token);
    const r = await auth("delete", { idToken: p.token });
    if (r.status !== 200) console.error("could not delete test account", p.email);
  }
}
console.log(`rules check: ${n} passed, test accounts deleted`);
