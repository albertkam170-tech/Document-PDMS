import { apiHandler } from "@/server/http/handler";
import { paginated } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

export const dynamic = "force-dynamic";

/** GET /notifications?unread=true — the signed-in user's in-app notifications (meta.unread = unread count). */
export const GET = apiHandler({}, async ({ req, user }) => {
  const { rows, meta } = await notifications.mine(req.nextUrl.searchParams, user);
  return paginated(rows, meta);
});
