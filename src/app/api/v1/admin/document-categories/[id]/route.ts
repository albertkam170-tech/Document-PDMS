import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateDocumentCategorySchema } from "@/server/modules/admin/admin.schema";
import { lifecycleAdmin } from "@/server/modules/admin/lifecycle-admin.service";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "config:configure" }, async ({ req, params, user, meta }) =>
  ok(await lifecycleAdmin.updateCategory(uuidParam(params.id), await readJson(req, updateDocumentCategorySchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "config:configure" }, async ({ params, user, meta }) => {
  await lifecycleAdmin.deleteCategory(uuidParam(params.id), user, meta);
  return noContent();
});
