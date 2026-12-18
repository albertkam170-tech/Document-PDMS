import { apiHandler, readOptionalJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { hasPermission } from "@/server/rbac/authorize";
import { stageService } from "@/server/modules/projects/stage.service";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";
import { submitSchema } from "@/server/modules/workflows/workflow.schema";

type P = { id: string };

/** Stage gate: starts the STAGE_GATE workflow when one is active; otherwise the stage becomes PENDING_APPROVAL. */
export const POST = apiHandler<P>({ permission: "lifecycle:submit" }, async ({ req, params, user, meta }) => {
  const id = uuidParam(params.id);
  const { comment } = await readOptionalJson(req, submitSchema);
  const started = await workflowRuntime.start("PROJECT_STAGE", id, comment, user, meta);
  if (started) return ok({ workflow: started });
  return ok({ workflow: null, stage: await stageService.update(id, { status: "PENDING_APPROVAL" }, user, meta, hasPermission(user, "lifecycle:approve")) });
});
