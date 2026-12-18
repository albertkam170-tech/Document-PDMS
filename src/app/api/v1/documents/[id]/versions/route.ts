import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { documentService } from "@/server/modules/documents/document.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "document:view" }, async ({ params, user }) =>
  ok(await documentService.versions(uuidParam(params.id), user)),
);
