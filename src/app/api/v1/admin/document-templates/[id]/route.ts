import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateDocumentTemplateSchema } from "@/server/modules/admin/admin.schema";
import { documentTemplates } from "@/server/modules/admin/document-template.service";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "config:configure" }, async ({ req, params, user, meta }) =>
  ok(await documentTemplates.update(uuidParam(params.id), await readJson(req, updateDocumentTemplateSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "config:configure" }, async ({ params, user, meta }) => {
  await documentTemplates.remove(uuidParam(params.id), user, meta);
  return noContent();
});
