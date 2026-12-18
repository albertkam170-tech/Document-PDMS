import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({}, async ({ user }) => ok({ unread: await notifications.unreadCount(user) }));
