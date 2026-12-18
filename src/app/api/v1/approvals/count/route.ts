import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

/** Number of my open approval tasks (sidebar badge). */
export const GET = apiHandler({}, async ({ user }) => ok({ pending: await workflowRuntime.pendingCount(user) }));
