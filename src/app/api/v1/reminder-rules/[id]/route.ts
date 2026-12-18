import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { reminderRules, ruleSchema } from "@/server/modules/notifications/reminder-rule.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: ["notification:configure", "notification:view"] }, async ({ params }) => ok(await reminderRules.get(uuidParam(params.id))));

export const PUT = apiHandler<P>({ permission: "notification:configure" }, async ({ req, params, user, meta }) =>
  ok(await reminderRules.update(uuidParam(params.id), await readJson(req, ruleSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "notification:configure" }, async ({ params, user, meta }) => {
  await reminderRules.remove(uuidParam(params.id), user, meta);
  return noContent();
});
