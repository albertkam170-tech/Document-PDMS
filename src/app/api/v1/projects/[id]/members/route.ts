import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { memberSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "project:view" }, async ({ params, user }) =>
  ok(await projectService.listMembers(uuidParam(params.id), user)),
);

export const POST = apiHandler<P>({ permission: "project:edit" }, async ({ req, params, user, meta }) =>
  created(await projectService.addMember(uuidParam(params.id), await readJson(req, memberSchema), user, meta)),
);
