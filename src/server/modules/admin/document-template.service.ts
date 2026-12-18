import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { AppError, badRequest, notFound } from "@/server/http/errors";
import { hasPermission } from "@/server/rbac/authorize";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { FILE_TYPES, sanitizeFileName, validateUpload } from "@/server/storage/file-validation";
import { providerFor, storage } from "@/server/storage/storage";
import { contentDisposition } from "@/server/http/content-disposition";
import type { z } from "zod";
import type { documentTemplateFieldsSchema, updateDocumentTemplateSchema } from "./admin.schema";

/*
 * Blank forms per document category (e.g. a Project Charter .docx). Admins
 * upload and retire them; anyone who can view documents downloads the active
 * ones. Files go through the same checks as project documents (extension and
 * file signature, global size limit) and the same storage provider.
 */

const ALL_TYPES = Object.keys(FILE_TYPES).join(",");

const select = {
  id: true,
  name: true,
  version: true,
  mimeType: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  documentCategory: { select: { id: true, code: true, name: true, lifecycleStage: { select: { code: true, name: true, sequence: true } } } },
} as const;

async function find(id: string) {
  const t = await prisma.documentTemplate.findFirst({ where: { id, deletedAt: null }, select: { ...select, storageKey: true, storageProvider: true } });
  if (!t) throw notFound("Document template");
  return t;
}

const dto = ({ storageKey, storageProvider, ...t }: Awaited<ReturnType<typeof find>>) => {
  void storageKey;
  void storageProvider;
  return t;
};

export const documentTemplates = {
  /** Admin list: every template not deleted, active or not. */
  async listAll(params: URLSearchParams) {
    const categoryId = params.get("documentCategoryId");
    return prisma.documentTemplate.findMany({
      where: { deletedAt: null, ...(categoryId && /^[0-9a-f-]{36}$/i.test(categoryId) ? { documentCategoryId: categoryId } : {}) },
      select,
      orderBy: [{ documentCategory: { lifecycleStage: { sequence: "asc" } } }, { documentCategory: { sequence: "asc" } }, { name: "asc" }],
    });
  },

  /** For users: active templates of one category (or all). */
  async listActive(params: URLSearchParams) {
    const categoryId = params.get("documentCategoryId");
    if (categoryId && !/^[0-9a-f-]{36}$/i.test(categoryId)) throw badRequest("documentCategoryId must be a UUID");
    return prisma.documentTemplate.findMany({
      where: { deletedAt: null, isActive: true, documentCategory: { deletedAt: null }, ...(categoryId ? { documentCategoryId: categoryId } : {}) },
      select: { id: true, name: true, version: true, mimeType: true, updatedAt: true, documentCategory: { select: { id: true, code: true, name: true } } },
      orderBy: { name: "asc" },
    });
  },

  async upload(
    fields: z.infer<typeof documentTemplateFieldsSchema>,
    file: { name: string; data: Buffer },
    actor: AuthUser,
    meta: RequestMeta,
  ) {
    if (!(await prisma.documentCategory.count({ where: { id: fields.documentCategoryId, deletedAt: null } }))) {
      throw badRequest("Document category does not exist", { field: "documentCategoryId" });
    }
    const globalMaxMb = await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50);
    const originalName = sanitizeFileName(file.name);
    const { ext, mime } = validateUpload(originalName, file.data, { allowedExtensions: ALL_TYPES, maxFileSizeMb: globalMaxMb, globalMaxMb });
    const provider = storage();
    const storageKey = `templates/${fields.documentCategoryId}/${randomUUID()}${ext}`;
    await provider.put(storageKey, file.data, mime);
    try {
      const row = await prisma.$transaction(async (tx) => {
        const t = await tx.documentTemplate.create({
          data: {
            ...fields,
            storageProvider: provider.name,
            storageKey,
            mimeType: mime,
            createdById: actor.id,
            updatedById: actor.id,
          },
          select: { id: true },
        });
        await audit(
          {
            action: "UPLOAD",
            entityType: "DocumentTemplate",
            entityId: t.id,
            after: { ...fields, originalName, sizeBytes: file.data.length, checksumSha256: createHash("sha256").update(file.data).digest("hex") },
          },
          meta,
          tx,
        );
        return t;
      });
      return dto(await find(row.id));
    } catch (err) {
      await provider.delete(storageKey).catch(() => undefined);
      throw err;
    }
  },

  async update(id: string, input: z.infer<typeof updateDocumentTemplateSchema>, actor: AuthUser, meta: RequestMeta) {
    const before = dto(await find(id));
    await prisma.$transaction(async (tx) => {
      const after = await tx.documentTemplate.update({ where: { id }, data: { ...input, updatedById: actor.id }, select });
      await audit({ action: "UPDATE", entityType: "DocumentTemplate", entityId: id, before, after }, meta, tx);
    });
    return dto(await find(id));
  },

  /** Soft delete; the stored file is kept so the audit trail still points at real content. */
  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const before = dto(await find(id));
    await prisma.$transaction(async (tx) => {
      await tx.documentTemplate.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "DocumentTemplate", entityId: id, before }, meta, tx);
    });
  },

  /** Inactive templates can be downloaded only by administrators (to check them before activating). */
  async download(id: string, user: AuthUser, meta: RequestMeta): Promise<Response> {
    const t = await find(id);
    if (!t.isActive && !hasPermission(user, "config:view")) throw notFound("Document template");
    let object;
    try {
      object = await providerFor(t.storageProvider).get(t.storageKey);
    } catch (err) {
      console.error(JSON.stringify({ level: "error", requestId: meta.requestId, msg: "storage read failed", key: t.storageKey, err: String(err) }));
      throw new AppError(404, "FILE_MISSING", "The stored file for this template could not be read");
    }
    await audit({ action: "DOWNLOAD", entityType: "DocumentTemplate", entityId: id, after: { name: t.name, version: t.version } }, meta);
    const ext = Object.entries(FILE_TYPES).find(([, s]) => s.mime === t.mimeType)?.[0] ?? "";
    const fileName = sanitizeFileName(`${t.name} v${t.version}${ext}`);
    const headers = new Headers({
      "Content-Type": t.mimeType,
      "Content-Disposition": contentDisposition("attachment", fileName),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (object.size) headers.set("Content-Length", String(object.size));
    return new Response(object.stream, { status: 200, headers });
  },
};
