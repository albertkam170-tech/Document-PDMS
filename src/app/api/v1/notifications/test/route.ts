import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications, testSchema } from "@/server/modules/notifications/notification.service";

/**
 * POST /notifications/test { channel, to? } — sends a test message at once and logs it.
 * Without `to` it goes to the caller; a custom recipient needs notification:configure.
 */
export const POST = apiHandler(
  { rateLimit: { name: "notification-test", limit: 10, windowMs: 60_000, by: "user" } },
  async ({ req, user, meta }) => ok(await notifications.test(await readJson(req, testSchema), user, meta)),
);
