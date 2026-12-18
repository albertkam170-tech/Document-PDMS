import { NextRequest } from "next/server";

/*
 * Calls App Router route handlers in-process: no server, real handler chain
 * (origin check, session, rate limit, permission, validation, service,
 * PostgreSQL). Each simulated client gets its own IP so per-IP limits do not
 * leak between tests.
 */

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "DELETE", Handler>>;

export const BASE = "http://localhost:3000";
export const ADMIN = { identifier: "admin@pdms.local", password: "Test-Admin-Pass-2026x" };

export type Result<T = unknown> = { status: number; body: { success: boolean; data?: T; meta?: unknown; error?: { code: string; message: string; details?: unknown } } | null; headers: Headers; raw: Response };

let ipCounter = 1;

export class Client {
  cookie = "";
  ip = `10.0.0.${ipCounter++}`;

  /**
   * `route` is the module path under src/app/api/v1, e.g. "projects/[id]";
   * `params` fills its dynamic segments; `path` is the URL (with query).
   */
  async call<T = unknown>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    route: string,
    opts: { path?: string; params?: Record<string, string>; body?: unknown; form?: FormData; headers?: Record<string, string> } = {},
  ): Promise<Result<T>> {
    const mod = (await import(`@/app/api/v1/${route}/route`)) as RouteModule;
    const handler = mod[method];
    if (!handler) throw new Error(`${route} has no ${method} handler`);
    const params = opts.params ?? {};
    const path = opts.path ?? `/${route.replace(/\[(\w+)\]/g, (_m, k: string) => params[k] ?? `:${k}`)}`;
    const headers = new Headers({ "x-forwarded-for": this.ip, "user-agent": "pdms-tests", ...opts.headers });
    if (this.cookie) headers.set("cookie", this.cookie);
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers.set("content-type", "application/json");
    }
    if (method !== "GET" && !headers.has("origin")) headers.set("origin", BASE);
    let req = new NextRequest(`${BASE}/api/v1${path}`, { method, headers, body });
    if (opts.form) {
      // Give multipart bodies a Content-Length, as browsers do.
      const buf = await req.arrayBuffer();
      headers.set("content-length", String(buf.byteLength));
      headers.set("content-type", req.headers.get("content-type")!);
      req = new NextRequest(`${BASE}/api/v1${path}`, { method, headers, body: buf });
    }
    const res = await handler(req, { params: Promise.resolve(params) });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0]!;
    const type = res.headers.get("content-type") ?? "";
    const json = type.includes("application/json") ? ((await res.clone().json()) as Result<T>["body"]) : null;
    return { status: res.status, body: json, headers: res.headers, raw: res };
  }

  async login(identifier: string, password: string) {
    const r = await this.call("POST", "auth/login", { body: { identifier, password } });
    if (r.status !== 200) throw new Error(`login ${identifier} failed: ${r.status} ${JSON.stringify(r.body?.error)}`);
    return this;
  }
}

export const admin = () => new Client().login(ADMIN.identifier, ADMIN.password);

export function data<T>(r: Result<T>): T {
  if (!r.body?.success) throw new Error(`expected success, got ${r.status} ${JSON.stringify(r.body?.error)}`);
  return r.body.data as T;
}

let seq = 0;
/** Short unique code for records created by a test run. */
export const uniq = (prefix: string) => `${prefix}${Date.now().toString(36).toUpperCase()}${(seq++).toString(36).toUpperCase()}`.slice(0, 24);

export const TEST_PASSWORD = "Test-User-Pass-2026x";

/** Creates an active user with the given role codes and returns a signed-in client. */
export async function makeUser(a: Client, roleCodes: string[], extra: Record<string, unknown> = {}) {
  const roles = data(await a.call<{ id: string; code: string }[]>("GET", "roles"));
  const username = uniq("u").toLowerCase();
  const u = data(
    await a.call<{ id: string; fullName: string }>("POST", "users", {
      body: { username, email: `${username}@pdms.local`, fullName: `Test ${username}`, password: TEST_PASSWORD, roleIds: roleCodes.map((c) => roles.find((r) => r.code === c)!.id), ...extra },
    }),
  );
  const client = await new Client().login(username, TEST_PASSWORD);
  return { id: u.id, username, client };
}

/** Creates a project (optionally from the STANDARD template) managed by `managerId`. */
export async function makeProject(a: Client, managerId: string, opts: { template?: boolean; plannedStart?: string; plannedEnd?: string; budgetAmount?: number } = {}) {
  let templateId: string | undefined;
  if (opts.template) templateId = data(await a.call<{ id: string; code: string }[]>("GET", "project-templates")).find((t) => t.code === "STANDARD")!.id;
  return data(
    await a.call<{ id: string; code: string }>("POST", "projects", {
      body: { code: uniq("P"), name: "Test project", managerId, templateId, plannedStart: opts.plannedStart ?? "2027-01-04", plannedEnd: opts.plannedEnd ?? "2027-12-17", budgetAmount: opts.budgetAmount ?? 0 },
    }),
  );
}
