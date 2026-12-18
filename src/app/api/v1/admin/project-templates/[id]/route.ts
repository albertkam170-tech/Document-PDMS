import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateProjectTemplateSchema } from "@/server/modules/admin/admin.schema";
import { projectCatalog } from "@/server/modules/admin/project-catalog.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "config:view" }, async ({ params }) => ok(await projectCatalog.getTemplate(uuidParam(params.id))));

/** `documents`, when sent, replaces the template's whole document list. */
export const PUT = apiHandler<P>({ permission: "config:configure" }, async ({ req, params, user, meta }) =>
  ok(await projectCatalog.updateTemplate(uuidParam(params.id), await readJson(req, updateProjectTemplateSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "config:configure" }, async ({ params, user, meta }) => {
  await projectCatalog.deleteTemplate(uuidParam(params.id), user, meta);
  return noContent();
});
