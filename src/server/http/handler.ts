import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { env, isProduction } from "@/server/config/env";
import { getSessionUser, SESSION_COOKIE, type AuthUser } from "@/server/auth/session";
import { serializeSessionCookie } from "@/server/auth/token";
import { assertPermission } from "@/server/rbac/authorize";
import type { PermissionCode } from "@/server/rbac/permissions";
import { rateLimit, RATE_LIMITS } from "@/server/security/rate-limit";
import type { RequestMeta } from "@/server/audit/audit.service";
import { AppError, badRequest, forbidden, rateLimited, unauthenticated, validationError } from "./errors";
import { errorResponse } from "./response";

type RouteSegment<P> = { params: Promise<P> };

export type ApiContext<P, A extends boolean> = {
  req: NextRequest;
  params: P;
  user: A extends false ? AuthUser | null : AuthUser;
  meta: RequestMeta;
  requestId: string;
};

type Options<A extends boolean> = {
  /** Require an authenticated session (default true). */
  auth?: A;
  /** Permission(s) required; with an array, holding any one is enough. */
  permission?: PermissionCode | PermissionCode[];
  /** Rate-limit bucket. Default: per user (or IP) 300/min. */
  rateLimit?: { name: string; limit: number; windowMs: number; by: "ip" | "user" };
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * The client IP, for rate limits, audit and login history. X-Forwarded-For is
 * "client, proxy1, proxy2…" and every proxy appends what it saw, so only the
 * entries added by our own proxies can be trusted: the left part is whatever
 * the client sent. TRUSTED_PROXY_HOPS counts those proxies (1 = the ALB, which
 * appends the real client address; 2 = CloudFront + ALB).
 */
export function clientIp(req: Pick<NextRequest, "headers">, hops = env().TRUSTED_PROXY_HOPS): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd && hops > 0) {
    const chain = fwd.split(",").map((s) => s.trim()).filter(Boolean);
    if (chain.length) return chain[Math.max(0, chain.length - hops)]!;
  }
  return req.headers.get("x-real-ip");
}

/**
 * CSRF defence for cookie-authenticated writes: a browser always sends Origin on
 * cross-site POST/PUT/DELETE, so a write whose Origin is not ours is rejected.
 * (Session cookie is also SameSite=Lax.) Non-browser clients without Origin pass.
 */
function assertSameOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  // Browsers send Sec-Fetch-Site on every request; "cross-site" is never ours.
  if (req.headers.get("sec-fetch-site") === "cross-site") throw forbidden("Cross-origin request rejected", "CSRF_REJECTED");
  const origin = req.headers.get("origin");
  // No Origin: not a browser form/fetch (browsers always send it on writes), so the
  // request cannot carry a victim's cookie by accident. SameSite=Lax backs this up.
  if (!origin) return;
  const allowed = new Set<string>([new URL(env().APP_URL).origin, req.nextUrl.origin]);
  for (const o of env().TRUSTED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)) allowed.add(o);
  if (!allowed.has(origin)) throw forbidden("Cross-origin request rejected", "CSRF_REJECTED");
}

const databaseUnavailable = () =>
  new AppError(503, "DATABASE_UNAVAILABLE", "Database is not reachable. Please try again shortly or contact the administrator.");

function mapError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    // flatten() keeps only top-level fields; issues keep nested paths (e.g. levels.1.approvers.0.roleId).
    return validationError({ ...err.flatten(), issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return new AppError(409, "CONFLICT", "A record with the same unique value already exists", {
        target: err.meta?.target,
      });
    }
    if (err.code === "P2025") return new AppError(404, "NOT_FOUND", "Record not found");
    if (err.code === "P2003") return new AppError(409, "CONFLICT", "Related record does not exist or is still in use");
    // P1001 can't reach server, P1002 timed out, P1017 server closed the connection
    if (["P1001", "P1002", "P1017"].includes(err.code)) return databaseUnavailable();
  }
  if (err instanceof Prisma.PrismaClientInitializationError) return databaseUnavailable();
  return new AppError(500, "INTERNAL_ERROR", "An unexpected error occurred");
}

/**
 * Wraps every route handler: request id, CSRF origin check, rate limiting,
 * authentication, coarse permission check, error → JSON envelope, access log.
 * Handlers stay thin and call one service method.
 */
export function apiHandler<P = Record<string, never>, A extends boolean = true>(
  options: Options<A>,
  fn: (ctx: ApiContext<P, A>) => Promise<Response>,
) {
  return async (req: NextRequest, segment: RouteSegment<P>): Promise<Response> => {
    const started = Date.now();
    const requestId = req.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
    const ip = clientIp(req);
    const userAgent = req.headers.get("user-agent");
    let user: AuthUser | null = null;
    let res: Response;

    try {
      assertSameOrigin(req);

      const requireAuth = options.auth !== false;
      user = await getSessionUser(req.cookies.get(SESSION_COOKIE)?.value);
      if (requireAuth && !user) throw unauthenticated();

      const rl = options.rateLimit ?? { name: "api", limit: env().API_RATE_LIMIT_PER_MINUTE, windowMs: RATE_LIMITS.api.windowMs, by: "user" as const };
      const subject = rl.by === "user" && user ? `u:${user.id}` : `ip:${ip ?? "unknown"}`;
      const verdict = rateLimit(`${rl.name}:${subject}`, rl.limit, rl.windowMs);
      if (!verdict.allowed) throw rateLimited(verdict.retryAfterSeconds);

      if (options.permission && user) {
        const codes = Array.isArray(options.permission) ? options.permission : [options.permission];
        const anyOk = codes.some((c) => {
          try {
            assertPermission(user!, c);
            return true;
          } catch {
            return false;
          }
        });
        if (!anyOk) throw forbidden(`Missing permission ${codes.join(" or ")}`);
      }

      const params = (await segment.params) as P;
      res = await fn({
        req,
        params,
        user: user as ApiContext<P, A>["user"],
        meta: { userId: user?.id ?? null, ip, userAgent, requestId },
        requestId,
      });

      if (user?.renewed) {
        res.headers.append("Set-Cookie", serializeSessionCookie(user.renewed.token, user.renewed.expiresAt, isProduction()));
      }
    } catch (err) {
      const appErr = mapError(err);
      if (appErr.status >= 500) {
        console.error(JSON.stringify({ level: "error", requestId, msg: (err as Error)?.message, stack: (err as Error)?.stack }));
      }
      res = errorResponse(appErr.status, appErr.code, appErr.message, appErr.details, requestId, appErr.headers);
    }

    res.headers.set("X-Request-Id", requestId);
    console.info(
      JSON.stringify({
        level: "info",
        type: "api",
        requestId,
        method: req.method,
        path: req.nextUrl.pathname,
        status: res.status,
        ms: Date.now() - started,
        userId: user?.id ?? null,
        ip,
      }),
    );
    return res;
  };
}

/** Parses and validates a JSON body; returns the schema's output type (after transforms). */
/** JSON bodies larger than this are refused before parsing (uploads use multipart, not JSON). */
export const MAX_JSON_BYTES = 1024 * 1024;

/** Reads the body as text, refusing anything over MAX_JSON_BYTES. */
async function readBodyText(req: NextRequest): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (declared > MAX_JSON_BYTES) throw payloadTooLarge();
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_JSON_BYTES) throw payloadTooLarge();
  return raw;
}

const payloadTooLarge = () =>
  new AppError(413, "PAYLOAD_TOO_LARGE", `Request body exceeds ${MAX_JSON_BYTES / 1024} KB`);

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
}

export async function readJson<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<z.output<S>> {
  return schema.parse(parseJson(await readBodyText(req)));
}

/** Validates route params such as `[id]` as UUIDs. */
export function uuidParam(value: string | undefined, name = "id"): string {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!value || !re.test(value)) throw badRequest(`Invalid ${name}`);
  return value;
}

/** Like readJson, but an empty body counts as `{}` (for actions with optional input). */
export async function readOptionalJson<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<z.output<S>> {
  const raw = await readBodyText(req);
  return schema.parse(raw.trim() ? parseJson(raw) : {});
}
