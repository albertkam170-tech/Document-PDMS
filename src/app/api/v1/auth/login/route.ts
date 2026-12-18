import { isProduction } from "@/server/config/env";
import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { serializeSessionCookie } from "@/server/auth/token";
import { RATE_LIMITS } from "@/server/security/rate-limit";
import { loginSchema } from "@/server/modules/auth/auth.schema";
import { login, toMeDto } from "@/server/modules/auth/auth.service";

export const POST = apiHandler(
  { auth: false, rateLimit: { name: "login", ...RATE_LIMITS.login, by: "ip" } },
  async ({ req, meta }) => {
    const input = await readJson(req, loginSchema);
    const { session, user } = await login(input, meta);
    const res = ok(toMeDto(user));
    res.headers.append("Set-Cookie", serializeSessionCookie(session.token, session.expiresAt, isProduction()));
    return res;
  },
);
