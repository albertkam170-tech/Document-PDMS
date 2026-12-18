import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

export const POST = apiHandler({}, async ({ user }) => ok(await notifications.markAllRead(user)));
