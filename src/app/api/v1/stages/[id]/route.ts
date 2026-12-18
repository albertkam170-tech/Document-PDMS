import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { prisma } from "@/server/db/prisma";
import { hasPermission } from "@/server/rbac/authorize";
import { updateStageSchema } from "@/server/modules/projects/project.schema";
import { stageService } from "@/server/modules/projects/stage.service";
import { assertManualDecisionAllowed, assertNotInReview } from "@/server/modules/workflows/workflow-guards";

type P = { id: string };

export const PUT = apiHandler<P>({ permission: "lifecycle:edit" }, async ({ req, params, user, meta }) => {
  const id = uuidParam(params.id);
  const input = await readJson(req, updateStageSchema);
  if (input.status) {
    // A stage in a gate workflow keeps its status until the workflow decides;
    // with an active stage-gate workflow, approval only happens through it.
    await assertNotInReview(prisma, "PROJECT_STAGE", id);
    if (input.status === "APPROVED") await assertManualDecisionAllowed(prisma, "PROJECT_STAGE", id);
  }
  return ok(await stageService.update(id, input, user, meta, hasPermission(user, "lifecycle:approve")));
});
