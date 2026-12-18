import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateStakeholderSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

type P = { id: string; stakeholderId: string };

export const PUT = apiHandler<P>({ permission: "project:edit" }, async ({ req, params, user, meta }) =>
  ok(
    await projectService.updateStakeholder(
      uuidParam(params.id),
      uuidParam(params.stakeholderId, "stakeholderId"),
      await readJson(req, updateStakeholderSchema),
      user,
      meta,
    ),
  ),
);

export const DELETE = apiHandler<P>({ permission: "project:edit" }, async ({ params, user, meta }) => {
  await projectService.removeStakeholder(uuidParam(params.id), uuidParam(params.stakeholderId, "stakeholderId"), user, meta);
  return noContent();
});
