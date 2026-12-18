import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { contentDisposition } from "@/server/http/content-disposition";
import { AppError, badRequest, forbidden, invalidState, notFound } from "@/server/http/errors";
import { csvParam, pageMeta, parseListQuery } from "@/server/http/pagination";
import { assertProjectAccess, hasPermission, projectAccessWhere, type Grant } from "@/server/rbac/authorize";
import type { PermissionCode } from "@/server/rbac/permissions";
import { SYSTEM_ADMIN_ROLE } from "@/server/rbac/permissions";
import { DOCUMENT_STATUSES, type DocumentStatus } from "@/server/domain/constants";
import { addDays, dayOf, parseDay } from "@/server/domain/dates";
import { getConfigNumber } from "@/server/modules/config/config.service";
import { providerFor, storage } from "@/server/storage/storage";
import { PREVIEWABLE, sanitizeFileName, validateUpload } from "@/server/storage/file-validation";
import { DOCUMENT_STATUS_COLOR, effectiveStatus, statusContext } from "./document-stats";
import { DOCUMENT_SORTABLE, type CreateDocumentInput, type UpdateDocumentInput } from "./document.schema";

const person = { select: { id: true, fullName: true, email: true } } as const;

const documentInclude = {
  project: { select: { id: true, code: true, name: true, status: true } },
  projectStage: { select: { id: true, lifecycleStage: { select: { id: true, code: true, name: true, sequence: true } } } },
  documentCategory: {
    select: { id: true, code: true, name: true, lifecycleStageId: true, allowedExtensions: true, maxFileSizeMb: true },
  },
  owner: person,
  approvedBy: person,
  department: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ProjectDocumentInclude;

type DocumentRow = Prisma.ProjectDocumentGetPayload<{ include: typeof documentInclude }>;

const day = (d: Date | null) => (d ? dayOf(d) : null);

/** Statuses that block a new upload: the file under review must not change. */
const LOCKED_FOR_UPLOAD = new Set(["SUBMITTED", "UNDER_REVIEW", "ARCHIVED"]);
const LOCKED_FOR_DELETE = new Set(["SUBMITTED", "UNDER_REVIEW", "APPROVED"]);
/** Stored statuses from which the current version can be submitted for approval. */
const SUBMITTABLE = new Set(["DRAFT", "REVISION_REQUIRED", "REJECTED"]);

const scopeOf = (d: { departmentId: string | null; documentCategory: { id: string; lifecycleStageId: string } }) => ({
  departmentId: d.departmentId,
  lifecycleStageId: d.documentCategory.lifecycleStageId,
  documentCategoryId: d.documentCategory.id,
});

function assertScoped(user: AuthUser, code: PermissionCode, doc: DocumentRow) {
  if (!hasPermission(user, code, scopeOf(doc))) {
    throw forbidden(`Missing permission ${code} for this document category, stage or department`);
  }
}

/**
 * Translates scoped grants into a filter, so a list shows only the documents
 * the user may view. A grant with no scope columns means "all documents".
 */
function grantWhere(user: AuthUser, code: PermissionCode): Prisma.ProjectDocumentWhereInput | null {
  if (user.roles.includes(SYSTEM_ADMIN_ROLE)) return null;
  const grants: Grant[] = user.grants.filter((g) => g.code === code);
  if (grants.some((g) => !g.departmentId && !g.lifecycleStageId && !g.documentCategoryId)) return null;
  if (!grants.length) return { id: { in: [] } };
  return {
    OR: grants.map((g) => ({
      ...(g.departmentId ? { departmentId: g.departmentId } : {}),
      ...(g.lifecycleStageId ? { documentCategory: { lifecycleStageId: g.lifecycleStageId } } : {}),
      ...(g.documentCategoryId ? { documentCategoryId: g.documentCategoryId } : {}),
    })),
  };
}

/**
 * OVERDUE and PENDING are derived from today's date (see effectiveStatus), so
 * filtering by status cannot just compare the stored column.
 */
function statusWhere(statuses: string[], today: string, pendingWindowDays: number): Prisma.ProjectDocumentWhereInput {
  const todayDate = parseDay(today);
  const notExempt = { notIn: ["APPROVED", "ARCHIVED", "SUBMITTED", "UNDER_REVIEW"] };
  const notOverdue: Prisma.ProjectDocumentWhereInput = { OR: [{ dueDate: null }, { dueDate: { gte: todayDate } }] };
  const or: Prisma.ProjectDocumentWhereInput[] = [];
  for (const s of statuses) {
    if (!(DOCUMENT_STATUSES as readonly string[]).includes(s)) throw badRequest(`Unknown status ${s}`);
    if (s === "OVERDUE") {
      or.push({ OR: [{ status: "OVERDUE" }, { status: notExempt, dueDate: { lt: todayDate } }] });
    } else if (s === "PENDING") {
      or.push({
        AND: [
          notOverdue,
          {
            OR: [
              { status: "PENDING" },
              { status: "NOT_STARTED", dueDate: { lte: parseDay(addDays(today, pendingWindowDays)) } },
            ],
          },
        ],
      });
    } else if (s === "NOT_STARTED") {
      or.push({
        status: "NOT_STARTED",
        OR: [{ dueDate: null }, { dueDate: { gt: parseDay(addDays(today, pendingWindowDays)) } }],
      });
    } else if (["APPROVED", "ARCHIVED", "SUBMITTED", "UNDER_REVIEW"].includes(s)) {
      or.push({ status: s });
    } else {
      or.push({ AND: [{ status: s }, notOverdue] });
    }
  }
  return { OR: or };
}

function toListDto(d: DocumentRow, status: DocumentStatus) {
  return {
    id: d.id,
    documentNumber: d.documentNumber,
    name: d.name,
    project: d.project,
    stage: d.projectStage.lifecycleStage,
    category: { id: d.documentCategory.id, code: d.documentCategory.code, name: d.documentCategory.name },
    owner: d.owner,
    department: d.department,
    status,
    storedStatus: d.status,
    color: DOCUMENT_STATUS_COLOR[status],
    isRequired: d.isRequired,
    dueDate: day(d.dueDate),
    currentVersionNo: d.currentVersionNo,
    submittedAt: d.submittedAt,
    approvedAt: d.approvedAt,
    approvedBy: d.approvedBy,
    updatedAt: d.updatedAt,
  };
}

async function load(db: Db, id: string) {
  const row = await db.projectDocument.findFirst({ where: { id, deletedAt: null, project: { deletedAt: null } }, include: documentInclude });
  if (!row) throw notFound("Document");
  return row;
}

/** Loads the document, then checks project membership and the scoped permission. */
async function loadAuthorized(id: string, user: AuthUser, code: PermissionCode) {
  const doc = await load(prisma, id);
  await assertProjectAccess(prisma, user, doc.projectId);
  assertScoped(user, code, doc);
  return doc;
}

async function assertRefs(db: Db, input: { ownerId?: string | null; departmentId?: string | null }) {
  if (input.ownerId && !(await db.user.count({ where: { id: input.ownerId, isActive: true, deletedAt: null } }))) {
    throw badRequest("Document owner does not exist or is inactive");
  }
  if (input.departmentId && !(await db.department.count({ where: { id: input.departmentId, deletedAt: null } }))) {
    throw badRequest("Department does not exist");
  }
}

/** Next free sequence for <project>-<prefix>-NNN (deleted documents keep their numbers). */
async function nextDocumentNumber(db: Db, projectCode: string, prefix: string) {
  const base = `${projectCode}-${prefix}-`;
  const rows = await db.projectDocument.findMany({ where: { documentNumber: { startsWith: base } }, select: { documentNumber: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.documentNumber.slice(base.length)) || 0), 0);
  return `${base}${String(max + 1).padStart(3, "0")}`;
}

export const documentService = {
  async list(params: URLSearchParams, user: AuthUser) {
    const q = parseListQuery(params, { sortable: DOCUMENT_SORTABLE, defaultSort: [{ dueDate: "asc" }, { documentNumber: "asc" }] });
    const { today, pendingWindowDays } = await statusContext();
    const and: Prisma.ProjectDocumentWhereInput[] = [{ deletedAt: null, project: projectAccessWhere(user) }];
    const scoped = grantWhere(user, "document:view");
    if (scoped) and.push(scoped);
    if (q.q) {
      const term = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ documentNumber: term }, { name: term }] });
    }
    for (const key of ["projectId", "documentCategoryId", "ownerId", "departmentId"] as const) {
      const v = params.get(key);
      if (v) and.push({ [key]: v });
    }
    const stage = params.get("stage");
    if (stage) and.push({ projectStage: { lifecycleStage: { code: stage } } });
    const statuses = csvParam(params, "status");
    if (statuses) and.push(statusWhere(statuses, today, pendingWindowDays));
    if (params.get("mine") === "true") and.push({ ownerId: user.id });

    const where: Prisma.ProjectDocumentWhereInput = { AND: and };
    const [rows, total] = await prisma.$transaction([
      prisma.projectDocument.findMany({ where, include: documentInclude, skip: q.skip, take: q.take, orderBy: q.orderBy }),
      prisma.projectDocument.count({ where }),
    ]);
    return {
      data: rows.map((d) => toListDto(d, effectiveStatus(d, today, pendingWindowDays))),
      meta: pageMeta(q, total),
    };
  },

  async get(id: string, user: AuthUser) {
    const doc = await loadAuthorized(id, user, "document:view");
    const { today, pendingWindowDays } = await statusContext();
    const [versions, approvals] = await Promise.all([
      prisma.documentVersion.findMany({
        where: { documentId: id },
        include: { uploadedBy: { select: { id: true, fullName: true } } },
        orderBy: { versionNo: "desc" },
      }),
      prisma.documentApproval.findMany({
        where: { documentId: id },
        include: { actor: { select: { id: true, fullName: true } }, version: { select: { versionNo: true } } },
        orderBy: { actedAt: "desc" },
      }),
    ]);
    const scope = scopeOf(doc);
    return {
      ...toListDto(doc, effectiveStatus(doc, today, pendingWindowDays)),
      description: doc.description,
      remarks: doc.remarks,
      allowedExtensions: doc.documentCategory.allowedExtensions,
      maxFileSizeMb: Math.min(doc.documentCategory.maxFileSizeMb, await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50)),
      versions: versions.map((v) => ({
        id: v.id,
        versionNo: v.versionNo,
        originalName: v.originalName,
        mimeType: v.mimeType,
        sizeBytes: v.sizeBytes,
        checksumSha256: v.checksumSha256,
        changeNote: v.changeNote,
        uploadedBy: v.uploadedBy,
        uploadedAt: v.uploadedAt,
        previewable: PREVIEWABLE.has(v.mimeType),
      })),
      approvals: approvals.map((a) => ({
        id: a.id,
        action: a.action,
        levelNo: a.levelNo,
        comment: a.comment,
        actor: a.actor,
        versionNo: a.version?.versionNo ?? null,
        actedAt: a.actedAt,
      })),
      can: {
        edit: hasPermission(user, "document:edit", scope),
        upload: hasPermission(user, "document:upload", scope) && !LOCKED_FOR_UPLOAD.has(doc.status),
        download: hasPermission(user, "document:download", scope),
        delete: hasPermission(user, "document:delete", scope) && !LOCKED_FOR_DELETE.has(doc.status),
        submit: hasPermission(user, "document:submit", scope) && doc.currentVersionNo > 0 && SUBMITTABLE.has(doc.status) && doc.project.status !== "ARCHIVED",
      },
    };
  },

  async create(input: CreateDocumentInput, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, input.projectId);
    return prisma.$transaction(async (tx) => {
      const [project, category] = await Promise.all([
        tx.project.findUniqueOrThrow({ where: { id: input.projectId } }),
        tx.documentCategory.findFirst({ where: { id: input.documentCategoryId, isActive: true, deletedAt: null } }),
      ]);
      if (!category) throw badRequest("Document category does not exist or is inactive");
      if (project.status === "ARCHIVED") throw invalidState("The project is archived");
      const departmentId = input.departmentId === undefined ? project.departmentId : input.departmentId;
      if (!hasPermission(actor, "document:create", { departmentId, lifecycleStageId: category.lifecycleStageId, documentCategoryId: category.id })) {
        throw forbidden("Missing permission document:create for this document category, stage or department");
      }
      const stage = await tx.projectStage.findUnique({
        where: { projectId_lifecycleStageId: { projectId: project.id, lifecycleStageId: category.lifecycleStageId } },
      });
      if (!stage) throw invalidState("This project has no stage for that document category; sync the project's stages first");
      await assertRefs(tx, input);

      const doc = await tx.projectDocument.create({
        data: {
          projectId: project.id,
          projectStageId: stage.id,
          documentCategoryId: category.id,
          documentNumber: await nextDocumentNumber(tx, project.code, category.numberPrefix ?? category.code),
          name: input.name,
          description: input.description,
          ownerId: input.ownerId === undefined ? actor.id : input.ownerId,
          departmentId,
          isRequired: input.isRequired ?? category.isRequired,
          dueDate: input.dueDate,
          remarks: input.remarks,
          createdById: actor.id,
          updatedById: actor.id,
        },
        select: { id: true },
      });
      const after = await load(tx, doc.id);
      await audit({ action: "CREATE", entityType: "ProjectDocument", entityId: doc.id, projectId: project.id, after }, meta, tx);
      return toListDto(after, after.status as DocumentStatus);
    });
  },

  async update(id: string, input: UpdateDocumentInput, actor: AuthUser, meta: RequestMeta) {
    const before = await loadAuthorized(id, actor, "document:edit");
    if (before.status === "ARCHIVED") throw invalidState("Archived documents are read-only");
    return prisma.$transaction(async (tx) => {
      await assertRefs(tx, input);
      await tx.projectDocument.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      const after = await load(tx, id);
      await audit({ action: "UPDATE", entityType: "ProjectDocument", entityId: id, projectId: after.projectId, before, after }, meta, tx);
      const { today, pendingWindowDays } = await statusContext();
      return toListDto(after, effectiveStatus(after, today, pendingWindowDays));
    });
  },

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const before = await loadAuthorized(id, actor, "document:delete");
    if (LOCKED_FOR_DELETE.has(before.status)) throw invalidState(`A document that is ${before.status.toLowerCase().replace("_", " ")} cannot be deleted`);
    await prisma.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ProjectDocument", entityId: id, projectId: before.projectId, before }, meta, tx);
    });
  },

  /**
   * Stores a new version. The file is written first under a unique key; the
   * version row and the document's version counter are then updated in one
   * transaction (the counter increment locks the document row, so two
   * concurrent uploads get consecutive numbers). If the transaction fails the
   * stored object is removed again. Earlier versions are never touched.
   */
  async upload(id: string, file: { name: string; data: Buffer }, changeNote: string | undefined, actor: AuthUser, meta: RequestMeta) {
    const doc = await loadAuthorized(id, actor, "document:upload");
    if (LOCKED_FOR_UPLOAD.has(doc.status)) {
      throw invalidState(`A new version cannot be uploaded while the document is ${doc.status.toLowerCase().replace("_", " ")}`);
    }
    if (doc.project.status === "ARCHIVED") throw invalidState("The project is archived");

    const originalName = sanitizeFileName(file.name);
    const { ext, mime } = validateUpload(originalName, file.data, {
      allowedExtensions: doc.documentCategory.allowedExtensions,
      maxFileSizeMb: doc.documentCategory.maxFileSizeMb,
      globalMaxMb: await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50),
    });
    const checksumSha256 = createHash("sha256").update(file.data).digest("hex");
    const provider = storage();
    const storageKey = `projects/${doc.projectId}/documents/${doc.id}/${randomUUID()}${ext}`;
    await provider.put(storageKey, file.data, mime);

    try {
      return await prisma.$transaction(async (tx) => {
        const bumped = await tx.projectDocument.update({
          where: { id },
          data: {
            currentVersionNo: { increment: 1 },
            status: "DRAFT",
            approvedAt: null,
            approvedById: null,
            updatedById: actor.id,
          },
          select: { currentVersionNo: true, status: true },
        });
        const version = await tx.documentVersion.create({
          data: {
            documentId: id,
            versionNo: bumped.currentVersionNo,
            originalName,
            mimeType: mime,
            sizeBytes: BigInt(file.data.length),
            checksumSha256,
            storageProvider: provider.name,
            storageKey,
            changeNote: changeNote || null,
            uploadedById: actor.id,
          },
        });
        await audit(
          {
            action: "UPLOAD",
            entityType: "ProjectDocument",
            entityId: id,
            projectId: doc.projectId,
            before: { status: doc.status, currentVersionNo: doc.currentVersionNo },
            after: { status: bumped.status, versionNo: version.versionNo, originalName, sizeBytes: file.data.length, checksumSha256 },
          },
          meta,
          tx,
        );
        return { id: version.id, versionNo: version.versionNo, originalName, mimeType: mime, sizeBytes: file.data.length, checksumSha256 };
      });
    } catch (err) {
      await provider.delete(storageKey).catch(() => undefined);
      throw err;
    }
  },

  async versions(id: string, user: AuthUser) {
    return (await this.get(id, user)).versions;
  },

  /** Streams a stored version. Inline only for types browsers render safely. */
  async download(id: string, versionId: string, inline: boolean, user: AuthUser, meta: RequestMeta): Promise<Response> {
    const doc = await loadAuthorized(id, user, "document:download");
    const version = await prisma.documentVersion.findFirst({ where: { id: versionId, documentId: id } });
    if (!version) throw notFound("Document version");

    let object;
    try {
      object = await providerFor(version.storageProvider).get(version.storageKey);
    } catch (err) {
      console.error(JSON.stringify({ level: "error", requestId: meta.requestId, msg: "storage read failed", key: version.storageKey, err: String(err) }));
      throw new AppError(404, "FILE_MISSING", "The stored file for this version could not be read");
    }
    await audit(
      {
        action: "DOWNLOAD",
        entityType: "DocumentVersion",
        entityId: version.id,
        projectId: doc.projectId,
        after: { documentId: id, versionNo: version.versionNo, inline },
      },
      meta,
    );

    const showInline = inline && PREVIEWABLE.has(version.mimeType);
    const headers = new Headers({
      "Content-Type": version.mimeType,
      "Content-Disposition": contentDisposition(showInline ? "inline" : "attachment", version.originalName),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // A previewed file must not run scripts or load anything from our origin.
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'",
    });
    const size = object.size ?? Number(version.sizeBytes);
    if (size) headers.set("Content-Length", String(size));
    return new Response(object.stream, { status: 200, headers });
  },
};
