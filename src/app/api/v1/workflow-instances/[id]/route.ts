import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";

type P = { id: string };

/** Instance with its level timeline; visible to workflow viewers, the submitter and the assignees. */
export const GET = apiHandler<P>({}, async ({ params, user }) => ok(await workflowRuntime.get(uuidParam(params.id), user)));
