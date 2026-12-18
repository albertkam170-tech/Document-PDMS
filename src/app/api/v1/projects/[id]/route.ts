import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { noContent, ok } from "@/server/http/response";
import { updateProjectSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "project:view" }, async ({ params, user }) =>
  ok(await projectService.get(uuidParam(params.id), user)),
);

export const PUT = apiHandler<P>({ permission: "project:edit" }, async ({ req, params, user, meta }) =>
  ok(await projectService.update(uuidParam(params.id), await readJson(req, updateProjectSchema), user, meta)),
);

export const DELETE = apiHandler<P>({ permission: "project:delete" }, async ({ params, user, meta }) => {
  await projectService.remove(uuidParam(params.id), user, meta);
  return noContent();
});
