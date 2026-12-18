import { apiHandler, uuidParam } from "@/server/http/handler";
import { AppError, badRequest } from "@/server/http/errors";
import { created } from "@/server/http/response";
import { RATE_LIMITS } from "@/server/security/rate-limit";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { changeNoteSchema } from "@/server/modules/documents/document.schema";
import { documentService } from "@/server/modules/documents/document.service";

type P = { id: string };

// Multipart envelope (boundaries, field headers, change note) on top of the file.
const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * multipart/form-data: `file` (required) and `changeNote` (optional).
 * The Content-Length check rejects oversized bodies before they are read
 * into memory; the exact per-category limit is checked after parsing.
 */
export const POST = apiHandler<P>(
  { permission: "document:upload", rateLimit: { name: "upload", limit: 30, windowMs: RATE_LIMITS.api.windowMs, by: "user" } },
  async ({ req, params, user, meta }) => {
    const id = uuidParam(params.id);
    const maxMb = await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50);
    const length = Number(req.headers.get("content-length") ?? NaN);
    if (!Number.isFinite(length)) throw new AppError(411, "LENGTH_REQUIRED", "Content-Length header is required");
    if (length > maxMb * 1024 * 1024 + MULTIPART_OVERHEAD) {
      throw new AppError(413, "FILE_TOO_LARGE", `Uploads are limited to ${maxMb} MB`);
    }
    if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      throw badRequest("Send the file as multipart/form-data");
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("The upload could not be read");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest('Field "file" is required');
    const note = form.get("changeNote");
    const changeNote = changeNoteSchema.parse(typeof note === "string" ? note : undefined);

    const data = Buffer.from(await file.arrayBuffer());
    return created(await documentService.upload(id, { name: file.name, data }, changeNote, user, meta));
  },
);
