import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { workflowDefinitions } from "@/server/modules/workflows/workflow-definition.service";

/** Options for the workflow designer (enums, condition fields, roles, departments, stages, categories). */
export const GET = apiHandler({ permission: "workflow:view" }, async () => ok(await workflowDefinitions.meta()));
