import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateLifecycleStageSchema } from "@/server/modules/admin/admin.schema";
import { lifecycleAdmin } from "@/server/modules/admin/lifecycle-admin.service";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "config:configure" }, async ({ req, params, user, meta }) =>
  ok(await lifecycleAdmin.updateStage(uuidParam(params.id), await readJson(req, updateLifecycleStageSchema), user, meta)),
);

/** Only for a stage nothing uses; otherwise 409 (deactivate it instead). */
export const DELETE = apiHandler<P>({ permission: "config:configure" }, async ({ params, user, meta }) => {
  await lifecycleAdmin.deleteStage(uuidParam(params.id), user, meta);
  return noContent();
});
