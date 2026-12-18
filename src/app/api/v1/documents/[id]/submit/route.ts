import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";
import { submitSchema } from "@/server/modules/workflows/workflow.schema";

type P = { id: string };

/** Submits the current version for approval through the document's workflow. */
export const POST = apiHandler<P>({ permission: "document:submit" }, async ({ req, params, user, meta }) => {
  const { comment } = await readOptionalJson(req, submitSchema);
  return ok(await workflowRuntime.start("DOCUMENT", uuidParam(params.id), comment, user, meta));
});
