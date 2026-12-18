import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { reminderRules, ruleSchema } from "@/server/modules/notifications/reminder-rule.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: ["notification:configure", "notification:view"] }, async ({ req }) => ok(await reminderRules.list(req.nextUrl.searchParams)));

export const POST = apiHandler({ permission: "notification:configure" }, async ({ req, user, meta }) =>
  created(await reminderRules.create(await readJson(req, ruleSchema), user, meta)),
);
