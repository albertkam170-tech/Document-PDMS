import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notificationTemplates } from "@/server/modules/notifications/template.service";

export const dynamic = "force-dynamic";

/** Templates grouped by code, one entry per channel, plus the placeholder catalogue. */
export const GET = apiHandler({ permission: "notification:configure" }, async () => ok(await notificationTemplates.list()));
