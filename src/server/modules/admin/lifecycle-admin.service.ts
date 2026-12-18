import "server-only";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, invalidState, notFound } from "@/server/http/errors";
import { getConfigNumber } from "@/server/modules/config/config.service";
import type {
  CreateDocumentCategoryInput,
  CreateLifecycleStageInput,
  UpdateDocumentCategoryInput,
  UpdateLifecycleStageInput,
} from "./admin.schema";

/*
 * Administration › Lifecycle & documents.
 *
 * Lifecycle stages and document categories drive project creation (one
 * ProjectStage per active stage, template documents per category), the
 * document map, reports and workflow conditions. Rules kept here:
 * - codes never change after creation (workflow conditions and reminder
 *   scopes refer to them);
 * - nothing that projects already use is hard-deleted: a stage in use can
 *   only be deactivated, a category with documents only deactivated;
 * - at least one stage stays active, or no project could be created.
 */

// ---------------------------------------------------------------------------
// Lifecycle stages
// ---------------------------------------------------------------------------

const stageSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  sequence: true,
  color: true,
  isActive: true,
  updatedAt: true,
  _count: {
    select: {
      projectStages: true,
      documentCategories: { where: { deletedAt: null } },
      workflowDefinitions: true,
      rolePermissions: true,
    },
  },
} as const;

type StageRow = { _count: { projectStages: number; documentCategories: number; workflowDefinitions: number; rolePermissions: number } } & Record<string, unknown>;

const stageDto = <T extends StageRow>({ _count, ...s }: T) => ({
  ...s,
  projectCount: _count.projectStages,
  categoryCount: _count.documentCategories,
  workflowCount: _count.workflowDefinitions,
  grantCount: _count.rolePermissions,
});

async function findStage(id: string) {
  const s = await prisma.lifecycleStage.findUnique({ where: { id }, select: stageSelect });
  if (!s) throw notFound("Lifecycle stage");
  return s;
}

export const lifecycleAdmin = {
  async listStages() {
    const rows = await prisma.lifecycleStage.findMany({ orderBy: { sequence: "asc" }, select: stageSelect });
    return rows.map(stageDto);
  },

  async createStage(input: CreateLifecycleStageInput, actor: AuthUser, meta: RequestMeta) {
    if (await prisma.lifecycleStage.count({ where: { code: input.code } })) {
      throw conflict(`Stage code ${input.code} already exists`, { field: "code" });
    }
    const row = await prisma.$transaction(async (tx) => {
      // New stages go last; the advisory lock keeps two creates from taking the same sequence.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pdms:lifecycle-sequence'))`;
      const last = await tx.lifecycleStage.aggregate({ _max: { sequence: true } });
      const s = await tx.lifecycleStage.create({
        data: { ...input, sequence: (last._max.sequence ?? 0) + 1, createdById: actor.id, updatedById: actor.id },
      });
      await audit({ action: "CREATE", entityType: "LifecycleStage", entityId: s.id, after: s }, meta, tx);
      return s;
    });
    return stageDto(await findStage(row.id));
  },

  async updateStage(id: string, input: UpdateLifecycleStageInput, actor: AuthUser, meta: RequestMeta) {
    const before = await findStage(id);
    await prisma.$transaction(async (tx) => {
      if (input.isActive === false && before.isActive) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pdms:lifecycle-sequence'))`;
        const othersActive = await tx.lifecycleStage.count({ where: { isActive: true, id: { not: id } } });
        if (!othersActive) throw invalidState("At least one lifecycle stage must stay active");
      }
      const after = await tx.lifecycleStage.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "LifecycleStage", entityId: id, before: stageDto(before), after }, meta, tx);
    });
    return stageDto(await findStage(id));
  },

  /**
   * Sets the order of all stages. Sequence is unique, so rows move to
   * temporary negative values first and then to 1…n, in one transaction.
   */
  async reorderStages(ids: string[], actor: AuthUser, meta: RequestMeta) {
    if (new Set(ids).size !== ids.length) throw badRequest("Each stage may appear only once");
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pdms:lifecycle-sequence'))`;
      const all = await tx.lifecycleStage.findMany({ select: { id: true, code: true, sequence: true }, orderBy: { sequence: "asc" } });
      const known = new Set(all.map((s) => s.id));
      if (ids.length !== all.length || ids.some((i) => !known.has(i))) {
        throw badRequest("Send every lifecycle stage exactly once, in the new order");
      }
      for (const [i, id] of ids.entries()) await tx.lifecycleStage.update({ where: { id }, data: { sequence: -(i + 1) } });
      for (const [i, id] of ids.entries()) await tx.lifecycleStage.update({ where: { id }, data: { sequence: i + 1, updatedById: actor.id } });
      const code = new Map(all.map((s) => [s.id, s.code]));
      await audit(
        { action: "CONFIGURE", entityType: "LifecycleStage", entityId: null, before: { order: all.map((s) => s.code) }, after: { order: ids.map((i) => code.get(i)) } },
        meta,
        tx,
      );
      const rows = await tx.lifecycleStage.findMany({ orderBy: { sequence: "asc" }, select: stageSelect });
      return rows.map(stageDto);
    });
  },

  /** Hard delete, only for a stage nothing refers to (e.g. one created by mistake). */
  async deleteStage(id: string, actor: AuthUser, meta: RequestMeta) {
    const s = await findStage(id);
    const anyCategory = await prisma.documentCategory.count({ where: { lifecycleStageId: id } });
    const uses = [
      s._count.projectStages && `${s._count.projectStages} project(s)`,
      anyCategory && `${anyCategory} document categor${anyCategory === 1 ? "y" : "ies"} (including deleted ones)`,
      s._count.workflowDefinitions && `${s._count.workflowDefinitions} workflow(s)`,
      s._count.rolePermissions && `${s._count.rolePermissions} role permission(s)`,
    ].filter(Boolean);
    if (uses.length) throw invalidState(`This stage is used by ${uses.join(", ")}. Deactivate it instead.`);
    if (s.isActive && !(await prisma.lifecycleStage.count({ where: { isActive: true, id: { not: id } } }))) {
      throw invalidState("At least one lifecycle stage must stay active");
    }
    await prisma.$transaction(async (tx) => {
      await tx.lifecycleStage.delete({ where: { id } });
      await audit({ action: "DELETE", entityType: "LifecycleStage", entityId: id, before: stageDto(s) }, meta, tx);
    });
    void actor;
  },

  // -------------------------------------------------------------------------
  // Document categories
  // -------------------------------------------------------------------------

  async listCategories(params: URLSearchParams) {
    const stageId = params.get("lifecycleStageId");
    const active = params.get("isActive");
    const q = params.get("q")?.trim().slice(0, 100);
    const term = q ? { contains: q, mode: "insensitive" as const } : undefined;
    const rows = await prisma.documentCategory.findMany({
      where: {
        deletedAt: null,
        ...(stageId && /^[0-9a-f-]{36}$/i.test(stageId) ? { lifecycleStageId: stageId } : {}),
        ...(active === "true" || active === "false" ? { isActive: active === "true" } : {}),
        ...(term ? { OR: [{ code: term }, { name: term }, { numberPrefix: term }] } : {}),
      },
      select: categorySelect,
      orderBy: [{ lifecycleStage: { sequence: "asc" } }, { sequence: "asc" }, { name: "asc" }],
    });
    return { categories: rows.map(categoryDto), globalMaxUploadMb: await getConfigNumber("STORAGE.MAX_UPLOAD_MB", 50) };
  },

  async createCategory(input: CreateDocumentCategoryInput, actor: AuthUser, meta: RequestMeta) {
    const existing = await prisma.documentCategory.findUnique({ where: { code: input.code }, select: { deletedAt: true } });
    if (existing) {
      throw conflict(
        existing.deletedAt ? `Code ${input.code} belongs to a deleted category; choose another code` : `Category code ${input.code} already exists`,
        { field: "code" },
      );
    }
    await assertStage(input.lifecycleStageId);
    const row = await prisma.$transaction(async (tx) => {
      let sequence = input.sequence;
      if (sequence === undefined) {
        const last = await tx.documentCategory.aggregate({ where: { lifecycleStageId: input.lifecycleStageId, deletedAt: null }, _max: { sequence: true } });
        sequence = (last._max.sequence ?? 0) + 1;
      }
      const c = await tx.documentCategory.create({ data: { ...input, sequence, createdById: actor.id, updatedById: actor.id } });
      await audit({ action: "CREATE", entityType: "DocumentCategory", entityId: c.id, after: c }, meta, tx);
      return c;
    });
    return categoryDto(await findCategory(row.id));
  },

  async updateCategory(id: string, input: UpdateDocumentCategoryInput, actor: AuthUser, meta: RequestMeta) {
    const before = await findCategory(id);
    if (input.lifecycleStageId && input.lifecycleStageId !== before.lifecycleStage.id) {
      await assertStage(input.lifecycleStageId);
      // Documents sit inside a project stage; moving the category would split them from their stage.
      if (before._count.documents) {
        throw invalidState(`${before._count.documents} document(s) use this category, so it cannot move to another stage. Create a new category instead.`);
      }
    }
    await prisma.$transaction(async (tx) => {
      const after = await tx.documentCategory.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "DocumentCategory", entityId: id, before: categoryDto(before), after }, meta, tx);
    });
    return categoryDto(await findCategory(id));
  },

  /** Soft delete for an unused category; one with documents can only be deactivated. */
  async deleteCategory(id: string, actor: AuthUser, meta: RequestMeta) {
    const c = await findCategory(id);
    if (c._count.documents) throw invalidState(`${c._count.documents} document(s) use this category. Deactivate it instead.`);
    await prisma.$transaction(async (tx) => {
      await tx.projectTemplateDocument.deleteMany({ where: { documentCategoryId: id } });
      await tx.documentCategory.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "DocumentCategory", entityId: id, before: categoryDto(c) }, meta, tx);
    });
  },
};

const categorySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  sequence: true,
  isRequired: true,
  numberPrefix: true,
  allowedExtensions: true,
  maxFileSizeMb: true,
  isActive: true,
  updatedAt: true,
  lifecycleStage: { select: { id: true, code: true, name: true, sequence: true, isActive: true } },
  _count: {
    select: {
      documents: { where: { deletedAt: null, project: { deletedAt: null } } },
      templates: { where: { deletedAt: null } },
      templateDocuments: { where: { template: { deletedAt: null } } },
      workflowDefinitions: true,
      reminderRules: true,
    },
  },
} as const;

type CategoryRow = Awaited<ReturnType<typeof findCategory>>;

const categoryDto = ({ _count, ...c }: CategoryRow) => ({
  ...c,
  documentCount: _count.documents,
  templateCount: _count.templates,
  projectTemplateCount: _count.templateDocuments,
  workflowCount: _count.workflowDefinitions,
  reminderRuleCount: _count.reminderRules,
});

async function findCategory(id: string) {
  const c = await prisma.documentCategory.findFirst({ where: { id, deletedAt: null }, select: categorySelect });
  if (!c) throw notFound("Document category");
  return c;
}

async function assertStage(id: string) {
  if (!(await prisma.lifecycleStage.count({ where: { id } }))) throw badRequest("Lifecycle stage does not exist", { field: "lifecycleStageId" });
}
