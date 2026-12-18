import { apiHandler } from "@/server/http/handler";
import { ok } from "@/server/http/response";
import { documentTemplates } from "@/server/modules/admin/document-template.service";

export const dynamic = "force-dynamic";

/** Active blank forms, optionally for one documentCategoryId. */
export const GET = apiHandler({ permission: "document:view" }, async ({ req }) => ok(await documentTemplates.listActive(req.nextUrl.searchParams)));
