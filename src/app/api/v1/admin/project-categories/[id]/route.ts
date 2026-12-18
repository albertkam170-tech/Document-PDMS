import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateProjectCategorySchema } from "@/server/modules/admin/admin.schema";
import { projectCatalog } from "@/server/modules/admin/project-catalog.service";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "config:configure" }, async ({ req, params, user, meta }) =>
  ok(await projectCatalog.updateCategory(uuidParam(params.id), await readJson(req, updateProjectCategorySchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "config:configure" }, async ({ params, user, meta }) => {
  await projectCatalog.deleteCategory(uuidParam(params.id), user, meta);
  return noContent();
});
