import { z } from "zod";
import { apiHandler, readJson, readOptionalJson, uuidParam } from "@/server/http/handler";
import { notFound } from "@/server/http/errors";
import { created, ok } from "@/server/http/response";
import { controls } from "@/server/modules/registers/project-controls.service";

type P = { id: string; register: string; itemId: string; action: string };

/**
 * Register actions:
 *  GET/POST tasks/:taskId/dependencies   predecessors of a task (network diagram)
 *  POST     issues/:issueId/escalate     raise the escalation level
 *  POST     change-requests/:crId/submit starts the approval workflow (or DRAFT → SUBMITTED)
 *  POST     budgets/:budgetId/submit     starts the approval workflow (or → SUBMITTED)
 */
export const GET = apiHandler<P>({}, async ({ params, user }) => {
  if (params.register === "tasks" && params.action === "dependencies") {
    return ok(await controls.dependencies(uuidParam(params.id), uuidParam(params.itemId, "taskId"), user));
  }
  throw notFound("Resource");
});

export const POST = apiHandler<P>({}, async ({ req, params, user, meta }) => {
  const projectId = uuidParam(params.id);
  const itemId = uuidParam(params.itemId, "itemId");
  const key = `${params.register}/${params.action}`;
  if (key === "tasks/dependencies") return created(await controls.addDependency(projectId, itemId, await readJson(req, z.unknown()), user, meta));
  if (key === "issues/escalate") return ok(await controls.escalateIssue(projectId, itemId, await readOptionalJson(req, z.unknown()), user, meta));
  if (key === "change-requests/submit") return ok(await controls.submitChangeRequest(projectId, itemId, await readOptionalJson(req, z.unknown()), user, meta));
  if (key === "budgets/submit") return ok(await controls.submitBudget(projectId, itemId, await readOptionalJson(req, z.unknown()), user, meta));
  throw notFound("Resource");
});
