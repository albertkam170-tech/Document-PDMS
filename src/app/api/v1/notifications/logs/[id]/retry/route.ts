import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

type P = { id: string };

/** Puts a FAILED or SKIPPED email/Telegram message back in the queue. */
export const POST = apiHandler<P>({ permission: "notification:configure" }, async ({ params, user, meta }) =>
  ok(await notifications.retry(uuidParam(params.id), user, meta)),
);
