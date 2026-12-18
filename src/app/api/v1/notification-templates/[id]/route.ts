import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { notificationTemplates, templateSchema } from "@/server/modules/notifications/template.service";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "notification:configure" }, async ({ req, params, user, meta }) =>
  ok(await notificationTemplates.update(uuidParam(params.id), await readJson(req, templateSchema), user, meta)),
);
