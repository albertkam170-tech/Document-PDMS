import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createProjectTemplateSchema } from "@/server/modules/admin/admin.schema";
import { projectCatalog } from "@/server/modules/admin/project-catalog.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "config:view" }, async () => ok(await projectCatalog.listTemplates()));

export const POST = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  created(await projectCatalog.createTemplate(await readJson(req, createProjectTemplateSchema), user, meta)),
);
