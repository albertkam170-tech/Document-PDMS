import { apiHandler, readJson } from "@/server/http/handler";
import { created, paginated } from "@/server/http/response";
import { createProjectSchema } from "@/server/modules/projects/project.schema";
import { projectService } from "@/server/modules/projects/project.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "project:view" }, async ({ req, user }) => {
  const { data, meta } = await projectService.list(req.nextUrl.searchParams, user);
  return paginated(data, meta);
});

export const POST = apiHandler({ permission: "project:create" }, async ({ req, user, meta }) =>
  created(await projectService.create(await readJson(req, createProjectSchema), user, meta)),
);
