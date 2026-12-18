import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateMemberSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

type P = { id: string; memberId: string };

export const PUT = apiHandler<P>({ permission: "project:edit" }, async ({ req, params, user, meta }) => {
  const { projectRole } = await readJson(req, updateMemberSchema);
  return ok(await projectService.updateMember(uuidParam(params.id), uuidParam(params.memberId, "memberId"), projectRole, user, meta));
});

export const DELETE = apiHandler<P>({ permission: "project:edit" }, async ({ params, user, meta }) => {
  await projectService.removeMember(uuidParam(params.id), uuidParam(params.memberId, "memberId"), user, meta);
  return noContent();
});
