import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { changePasswordSchema } from "@/server/modules/auth/auth.schema";
import { changePassword } from "@/server/modules/auth/auth.service";

export const POST = apiHandler(
  { rateLimit: { name: "change-password", limit: 5, windowMs: 15 * 60_000, by: "user" } },
  async ({ req, user, meta }) => {
    await changePassword(user, await readJson(req, changePasswordSchema), meta);
    return ok({ changed: true });
  },
);
