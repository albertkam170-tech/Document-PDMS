import { apiHandler } from "@/server/http/handler";
import { AppError, badRequest } from "@/server/http/errors";
import { created, ok } from "@/server/http/response";
import { RATE_LIMITS } from "@/server/security/rate-limit";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { documentTemplateFieldsSchema } from "@/server/modules/admin/admin.schema";
import { documentTemplates } from "@/server/modules/admin/document-template.service";

export const dynamic = "force-dynamic";

const MULTIPART_OVERHEAD = 64 * 1024;

/** Filter: documentCategoryId. Includes inactive templates. */
export const GET = apiHandler({ permission: "config:view" }, async ({ req }) => ok(await documentTemplates.listAll(req.nextUrl.searchParams)));

/** multipart/form-data: file, documentCategoryId, name, version. */
export const POST = apiHandler(
  { permission: "config:configure", rateLimit: { name: "upload", limit: 30, windowMs: RATE_LIMITS.api.windowMs, by: "user" } },
  async ({ req, user, meta }) => {
    const maxMb = await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50);
    const length = Number(req.headers.get("content-length") ?? NaN);
    if (!Number.isFinite(length)) throw new AppError(411, "LENGTH_REQUIRED", "Content-Length header is required");
    if (length > maxMb * 1024 * 1024 + MULTIPART_OVERHEAD) throw new AppError(413, "FILE_TOO_LARGE", `Uploads are limited to ${maxMb} MB`);
    if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) throw badRequest("Send the file as multipart/form-data");

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("The upload could not be read");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest('Field "file" is required');
    const str = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" ? v : undefined;
    };
    const fields = documentTemplateFieldsSchema.parse({ documentCategoryId: str("documentCategoryId"), name: str("name"), version: str("version") || undefined });
    const data = Buffer.from(await file.arrayBuffer());
    return created(await documentTemplates.upload(fields, { name: file.name, data }, user, meta));
  },
);
