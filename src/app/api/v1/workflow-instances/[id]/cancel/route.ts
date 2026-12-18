import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { decisionSchema } from "@/server/modules/workflows/workflow.schema";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

type P = { id: string };

/** Withdraw a running submission (the submitter, or workflow:configure). */
export const POST = apiHandler<P>({}, async ({ req, params, user, meta }) => {
  const { comment } = await readOptionalJson(req, decisionSchema);
  return ok(await workflowRuntime.cancel(uuidParam(params.id), comment, user, meta));
});
