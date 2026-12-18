import { apiHandler, readJson, uuidParam } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { stakeholderSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

type P = { id: string };

export const GET = apiHandler<P>({ permission: "project:view" }, async ({ params, user }) =>
  ok(await projectService.listStakeholders(uuidParam(params.id), user)),
);

export const POST = apiHandler<P>({ permission: "project:edit" }, async ({ req, params, user, meta }) =>
  created(await projectService.createStakeholder(uuidParam(params.id), await readJson(req, stakeholderSchema), user, meta)),
);
