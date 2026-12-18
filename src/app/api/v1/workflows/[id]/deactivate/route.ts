import { apiHandler, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { workflowDefinitions } from "@/server/modules/workflows/workflow-definition.service";

type P = { id: string };

export const POST = apiHandler<P>({ permission: "workflow:configure" }, async ({ params, user, meta }) =>
  ok(await workflowDefinitions.deactivate(uuidParam(params.id), user, meta)),
);
