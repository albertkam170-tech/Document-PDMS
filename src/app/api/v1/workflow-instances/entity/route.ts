import { apiHandler, uuidParam } from "@/server/http/handler";
import { badRequest } from "@/server/http/errors";
import { ok } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

/** Workflow history of one record: ?entityType=DOCUMENT|CHANGE_REQUEST|BUDGET|CLOSURE|PROJECT_STAGE&entityId=… */
export const GET = apiHandler({}, async ({ req, user }) => {
  const p = req.nextUrl.searchParams;
  const entityType = p.get("entityType");
  if (!entityType) throw badRequest("entityType is required", { field: "entityType" });
  return ok(await workflowRuntime.forEntity(entityType, uuidParam(p.get("entityId") ?? "", "entityId"), user));
});
