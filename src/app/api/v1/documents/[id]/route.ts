import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateDocumentSchema } from "@/server/modules/documents/document.schema";
import { documentService } from "@/server/modules/documents/document.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "document:view" }, async ({ params, user }) =>
  ok(await documentService.get(uuidParam(params.id), user)),
);

export const PUT = apiHandler<P>({ permission: "document:edit" }, async ({ req, params, user, meta }) =>
  ok(await documentService.update(uuidParam(params.id), await readJson(req, updateDocumentSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "document:delete" }, async ({ params, user, meta }) => {
  await documentService.remove(uuidParam(params.id), user, meta);
  return noContent();
});
