import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createProjectCategorySchema } from "@/server/modules/admin/admin.schema";
import { projectCatalog } from "@/server/modules/admin/project-catalog.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "config:view" }, async () => ok(await projectCatalog.listCategories()));

export const POST = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  created(await projectCatalog.createCategory(await readJson(req, createProjectCategorySchema), user, meta)),
);
