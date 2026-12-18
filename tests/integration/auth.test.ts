import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { prisma } from "@/server/db/prisma";
import { ADMIN, admin, Client, data, uniq } from "../helpers/api";

after(() => prisma.$disconnect());

describe("authentication and session", () => {
  test("login sets an HttpOnly, SameSite=Lax session cookie and /auth/me returns the user", async () => {
    const c = new Client();
    const r = await c.call("POST", "auth/login", { body: ADMIN });
    assert.equal(r.status, 200);
    const cookie = r.headers.get("set-cookie") ?? "";
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const me = data(await c.call<{ user: { email: string; roles: string[] }; permissions: string[] }>("GET", "auth/me"));
    assert.equal(me.user.email, ADMIN.identifier);
    assert.ok(me.user.roles.includes("SYSTEM_ADMIN"));
  });

  test("wrong password → 401 with a generic message (no user enumeration)", async () => {
    const wrong = await new Client().call("POST", "auth/login", { body: { identifier: ADMIN.identifier, password: "Nope-Nope-123" } });
    const unknown = await new Client().call("POST", "auth/login", { body: { identifier: "nobody@pdms.local", password: "Nope-Nope-123" } });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body?.error?.message, unknown.body?.error?.message);
  });

  test("account locks after the configured number of failures and unlocks on password reset", async () => {
    const a = await admin();
    const roles = data(await a.call<{ id: string; code: string }[]>("GET", "roles"));
    const username = uniq("lock").toLowerCase();
    const pw = "Lock-Test-2026x";
    const u = data(await a.call<{ id: string }>("POST", "users", { body: { username, email: `${username}@pdms.local`, fullName: "Lock test", password: pw, roleIds: [roles.find((r) => r.code === "PROJECT_MEMBER")!.id] } }));
    const c = new Client();
    for (let i = 0; i < 5; i++) await c.call("POST", "auth/login", { body: { identifier: username, password: "Wrong-Pass-123" } });
    const lockedOut = await c.call("POST", "auth/login", { body: { identifier: username, password: pw } });
    assert.equal(lockedOut.status, 423, "correct password is refused while locked");
    await a.call("PUT", "users/[id]", { params: { id: u.id }, body: { password: "Lock-Reset-2026y" } });
    const ok = await new Client().call("POST", "auth/login", { body: { identifier: username, password: "Lock-Reset-2026y" } });
    assert.equal(ok.status, 200);
  });

  test("logout ends the session server-side", async () => {
    const c = await admin();
    const stolen = c.cookie;
    assert.equal((await c.call("POST", "auth/logout")).status, 200);
    const replay = new Client();
    replay.cookie = stolen;
    assert.equal((await replay.call("GET", "auth/me")).status, 401);
  });

  test("a forged or garbage session cookie is rejected", async () => {
    const c = new Client();
    c.cookie = "pdms_session=eyJhbGciOiJIUzI1NiJ9.eyJzaWQiOiJ4In0.forged";
    assert.equal((await c.call("GET", "auth/me")).status, 401);
  });

  test("deactivating a user ends their open sessions at once", async () => {
    const a = await admin();
    const username = uniq("deact").toLowerCase();
    const pw = "Deact-Test-2026x";
    const u = data(await a.call<{ id: string }>("POST", "users", { body: { username, email: `${username}@pdms.local`, fullName: "Deactivate test", password: pw, roleIds: [] } }));
    const c = await new Client().login(username, pw);
    assert.equal((await c.call("GET", "auth/me")).status, 200);
    await a.call("PUT", "users/[id]", { params: { id: u.id }, body: { isActive: false } });
    assert.equal((await c.call("GET", "auth/me")).status, 401);
  });

  test("cross-origin writes are rejected (CSRF)", async () => {
    const c = await admin();
    const r = await c.call("POST", "projects", { body: {}, headers: { origin: "https://evil.example" } });
    assert.equal(r.status, 403);
    assert.equal(r.body?.error?.code, "CSRF_REJECTED");
    const s = await c.call("POST", "projects", { body: {}, headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(s.status, 403);
    assert.equal(s.body?.error?.code, "CSRF_REJECTED");
  });

  test("oversized JSON bodies are refused with 413 before parsing", async () => {
    const c = await admin();
    const r = await c.call("POST", "projects", { body: { name: "x".repeat(1024 * 1024 + 10) } });
    assert.equal(r.status, 413);
    assert.equal(r.body?.error?.code, "PAYLOAD_TOO_LARGE");
  });

  test("login is rate limited per IP", async () => {
    const c = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await c.call("POST", "auth/login", { body: { identifier: "rate@pdms.local", password: "x-Rate-123" } })).status);
    assert.ok(statuses.includes(429), `expected a 429 in ${statuses.join(",")}`);
    const limited = await c.call("POST", "auth/login", { body: { identifier: "rate@pdms.local", password: "x-Rate-123" } });
    assert.ok(Number(limited.headers.get("retry-after")) > 0, "Retry-After header is set");
  });
});
