import { apiHandler, readJson } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { reorderLifecycleStagesSchema } from "@/server/modules/admin/admin.schema";
import { lifecycleAdmin } from "@/server/modules/admin/lifecycle-admin.service";

/** Body: { ids: [every stage id, in the new order] }. */
export const PUT = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  ok(await lifecycleAdmin.reorderStages((await readJson(req, reorderLifecycleStagesSchema)).ids, user, meta)),
);
