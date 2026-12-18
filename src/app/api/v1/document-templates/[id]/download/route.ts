import { apiHandler, uuidParam } from "@/server/http/handler";
import { documentTemplates } from "@/server/modules/admin/document-template.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "document:download" }, async ({ params, user, meta }) =>
  documentTemplates.download(uuidParam(params.id), user, meta),
);
