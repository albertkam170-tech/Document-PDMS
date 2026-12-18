import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { documentService } from "@/server/modules/documents/document.service";

type P = { id: string };

/** Approval history (submit, approve, reject, revision, delegate, withdraw), newest first. */
export const GET = apiHandler<P>({ permission: "document:view" }, async ({ params, user }) =>
  ok((await documentService.get(uuidParam(params.id), user)).approvals),
);
