import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { reminderRules } from "@/server/modules/notifications/reminder-rule.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: ["notification:configure", "notification:view"] }, async () => ok(await reminderRules.meta()));
