import { apiHandler, readJson } from "@/server/http/handler";
import { created, paginated } from "@/server/http/response";
import { createDocumentSchema } from "@/server/modules/documents/document.schema";
import { documentService } from "@/server/modules/documents/document.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler({ permission: "document:view" }, async ({ req, user }) => {
  const { data, meta } = await documentService.list(req.nextUrl.searchParams, user);
  return paginated(data, meta);
});

export const POST = apiHandler({ permission: "document:create" }, async ({ req, user, meta }) =>
  created(await documentService.create(await readJson(req, createDocumentSchema), user, meta)),
);
