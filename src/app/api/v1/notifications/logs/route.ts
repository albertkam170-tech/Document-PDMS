import { apiHandler } from "@/server/http/handler";
import { paginated } from "@/server/http/response";
import { notifications } from "@/server/modules/notifications/notification.service";

export const dynamic = "force-dynamic";

/** GET /notifications/logs?status=&channel=&source=&eventType=&recipientUserId=&from=&to=&q= (meta.last24h = counts by status). */
export const GET = apiHandler({ permission: ["notification:configure", "audit:view"] }, async ({ req }) => {
  const { rows, meta } = await notifications.logs(req.nextUrl.searchParams);
  return paginated(rows, meta);
});
