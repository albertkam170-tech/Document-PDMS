import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { prisma } from "@/server/db/prisma";
import { admin, Client, makeUser } from "../helpers/api";

/*
 * Route inventory: finds every route.ts under src/app/api/v1 and checks, for
 * every exported method, that
 *  - it is wrapped in apiHandler (so origin, session, rate limit and error
 *    handling always run);
 *  - without a session it answers 401 (only health and login are public);
 *  - for a signed-in user with no roles, every permission-protected endpoint
 *    answers 403, and nothing answers 5xx.
 */

const ROOT = path.resolve("src/app/api/v1");
const METHODS = ["GET", "POST", "PUT", "DELETE"] as const;
const PUBLIC = new Set(["health:GET", "auth/login:POST", "auth/logout:POST"]);
const DUMMY = "00000000-0000-4000-8000-000000000000";

type Entry = { route: string; method: (typeof METHODS)[number]; options: string; params: Record<string, string> };

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f === "route.ts" ? [p] : [];
  });
}

const entries: Entry[] = walk(ROOT).flatMap((file) => {
  const route = path.relative(ROOT, path.dirname(file)).split(path.sep).join("/");
  const src = readFileSync(file, "utf8");
  const params: Record<string, string> = {};
  for (const m of route.matchAll(/\[(\w+)\]/g)) params[m[1]!] = m[1] === "register" ? "risks" : m[1] === "decision" || m[1] === "action" ? "approve" : m[1] === "name" ? "project-summary" : DUMMY;
  return METHODS.filter((m) => new RegExp(`export const ${m}\\b`).test(src)).map((method) => {
    const decl = src.slice(src.search(new RegExp(`export const ${method}\\b`)));
    const options = decl.slice(0, decl.indexOf("async")).replace(/\s+/g, " ");
    return { route, method, options, params };
  });
});

let noRoles: Client;
before(async () => {
  noRoles = (await makeUser(await admin(), [])).client;
});
after(() => prisma.$disconnect());

describe("route inventory", () => {
  test(`found the API routes (${entries.length} handlers)`, () => {
    assert.ok(entries.length > 100, String(entries.length));
  });

  test("every handler is wrapped in apiHandler", () => {
    const raw = entries.filter((e) => !/=\s*apiHandler\b/.test(e.options));
    assert.deepEqual(raw.map((e) => `${e.method} ${e.route}`), []);
  });

  test("only health and login are public", () => {
    const pub = entries.filter((e) => /auth:\s*false/.test(e.options)).map((e) => `${e.route}:${e.method}`);
    for (const p of pub) assert.ok(PUBLIC.has(p), `unexpected public endpoint ${p}`);
  });

  test("without a session every protected handler answers 401", async () => {
    const anon = new Client();
    const wrong: string[] = [];
    for (const e of entries) {
      if (PUBLIC.has(`${e.route}:${e.method}`)) continue;
      const r = await anon.call(e.method, e.route, { params: e.params, body: e.method === "GET" ? undefined : {} });
      if (r.status !== 401) wrong.push(`${e.method} ${e.route} → ${r.status}`);
    }
    assert.deepEqual(wrong, []);
  });

  test("a user without roles gets 403 from every permission-protected handler and never a 5xx", async () => {
    const wrong: string[] = [];
    for (const e of entries) {
      if (PUBLIC.has(`${e.route}:${e.method}`)) continue;
      const protectedRoute = /permission:/.test(e.options);
      const r = await noRoles.call(e.method, e.route, { params: e.params, body: e.method === "GET" ? undefined : {} });
      if (r.status >= 500) wrong.push(`${e.method} ${e.route} → ${r.status}`);
      else if (protectedRoute && r.status !== 403) wrong.push(`${e.method} ${e.route} → ${r.status} (expected 403)`);
    }
    assert.deepEqual(wrong, []);
  });
});
