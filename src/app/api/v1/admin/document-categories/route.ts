import { apiHandler, readJson } from "@/server/http/handler";
import { created, ok } from "@/server/http/response";
import { createDocumentCategorySchema } from "@/server/modules/admin/admin.schema";
import { lifecycleAdmin } from "@/server/modules/admin/lifecycle-admin.service";

export const dynamic = "force-dynamic";

/** Filters: lifecycleStageId, isActive (true|false), q. */
export const GET = apiHandler({ permission: "config:view" }, async ({ req }) => ok(await lifecycleAdmin.listCategories(req.nextUrl.searchParams)));

export const POST = apiHandler({ permission: "config:configure" }, async ({ req, user, meta }) =>
  created(await lifecycleAdmin.createCategory(await readJson(req, createDocumentCategorySchema), user, meta)),
);
