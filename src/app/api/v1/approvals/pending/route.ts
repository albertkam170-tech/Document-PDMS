import { apiHandler } from "@/server/http/handler";
import { paginated } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

/** My open approval tasks. Filters: entityType, overdue=true. */
export const GET = apiHandler({ permission: "approval:view" }, async ({ req, user }) => {
  const { data, meta } = await workflowRuntime.pending(req.nextUrl.searchParams, user);
  return paginated(data, meta);
});
