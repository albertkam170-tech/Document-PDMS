import { isProduction } from "@/server/config/env";
import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { clearSessionCookie } from "@/server/auth/token";
import { logout } from "@/server/modules/auth/auth.service";

export const POST = apiHandler({}, async ({ user, meta }) => {
  await logout(user, meta);
  const res = ok({ loggedOut: true });
  res.headers.append("Set-Cookie", clearSessionCookie(isProduction()));
  return res;
});
