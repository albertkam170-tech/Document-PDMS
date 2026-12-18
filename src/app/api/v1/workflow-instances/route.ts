import { apiHandler } from "@/server/http/handler";
import { paginated } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

/** Monitoring. Filters: status, projectId, entityType, entityId, overdue=true, mine=true. */
export const GET = apiHandler({ permission: "workflow:view" }, async ({ req, user }) => {
  const { data, meta } = await workflowRuntime.list(req.nextUrl.searchParams, user);
  return paginated(data, meta);
});
