import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { notFound } from "@/server/http/errors";
import { ok } from "@/server/http/response";
import { decisionSchema, delegateSchema, requiredCommentSchema } from "@/server/modules/workflows/workflow.schema";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

type P = { taskId: string; decision: string };

/**
 * POST /approvals/:taskId/approve   { comment? }
 * POST /approvals/:taskId/reject    { comment }
 * POST /approvals/:taskId/revision  { comment }
 * POST /approvals/:taskId/delegate  { userId, comment? }
 */
export const POST = apiHandler<P>({}, async ({ req, params, user, meta }) => {
  const taskId = uuidParam(params.taskId, "taskId");
  switch (params.decision) {
    case "approve":
      return ok(await workflowRuntime.decide(taskId, "APPROVE", (await readOptionalJson(req, decisionSchema)).comment, user, meta));
    case "reject":
      return ok(await workflowRuntime.decide(taskId, "REJECT", (await readOptionalJson(req, requiredCommentSchema)).comment, user, meta));
    case "revision":
      return ok(await workflowRuntime.decide(taskId, "REVISION", (await readOptionalJson(req, requiredCommentSchema)).comment, user, meta));
    case "delegate": {
      const body = await readOptionalJson(req, delegateSchema);
      return ok(await workflowRuntime.delegate(taskId, body.userId, body.comment, user, meta));
    }
    default:
      throw notFound("Resource");
  }
});
