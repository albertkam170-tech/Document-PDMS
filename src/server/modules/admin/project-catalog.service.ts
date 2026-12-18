import "server-only";
import { prisma } from "@/server/db/prisma";
import type { Tx } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, invalidState, notFound } from "@/server/http/errors";
import type {
  CreateProjectCategoryInput,
  CreateProjectTemplateInput,
  UpdateProjectCategoryInput,
  UpdateProjectTemplateInput,
} from "./admin.schema";

/*
 * Administration › Project templates: project categories and the templates
 * that decide which documents a new project starts with. Changing a template
 * affects only projects created afterwards; existing projects keep their
 * documents.
 */

// ---------------------------------------------------------------------------
// Project categories
// ---------------------------------------------------------------------------

const categorySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isActive: true,
  updatedAt: true,
  _count: { select: { projects: { where: { deletedAt: null } }, templates: { where: { deletedAt: null } } } },
} as const;

async function findCategory(id: string) {
  const c = await prisma.projectCategory.findFirst({ where: { id, deletedAt: null }, select: categorySelect });
  if (!c) throw notFound("Project category");
  return c;
}

const categoryDto = ({ _count, ...c }: Awaited<ReturnType<typeof findCategory>>) => ({
  ...c,
  projectCount: _count.projects,
  templateCount: _count.templates,
});

// ---------------------------------------------------------------------------
// Project templates
// ---------------------------------------------------------------------------

const templateSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isActive: true,
  updatedAt: true,
  category: { select: { id: true, code: true, name: true } },
  documents: {
    select: {
      id: true,
      isRequired: true,
      dueOffsetDays: true,
      documentCategory: {
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          deletedAt: true,
          sequence: true,
          lifecycleStage: { select: { id: true, code: true, name: true, sequence: true, isActive: true } },
        },
      },
    },
  },
  _count: { select: { projects: { where: { deletedAt: null } } } },
} as const;

async function findTemplate(id: string) {
  const t = await prisma.projectTemplate.findFirst({ where: { id, deletedAt: null }, select: templateSelect });
  if (!t) throw notFound("Project template");
  return t;
}

function templateDto({ _count, documents, ...t }: Awaited<ReturnType<typeof findTemplate>>) {
  const docs = documents
    .filter((d) => !d.documentCategory.deletedAt)
    .sort(
      (a, b) =>
        a.documentCategory.lifecycleStage.sequence - b.documentCategory.lifecycleStage.sequence ||
        a.documentCategory.sequence - b.documentCategory.sequence,
    )
    .map(({ documentCategory: { deletedAt, ...c }, ...d }) => {
      void deletedAt;
      return { ...d, documentCategory: c };
    });
  return {
    ...t,
    projectCount: _count.projects,
    documentCount: docs.length,
    // Documents a new project will actually get (active category in an active stage).
    effectiveDocumentCount: docs.filter((d) => d.documentCategory.isActive && d.documentCategory.lifecycleStage.isActive).length,
    documents: docs,
  };
}

async function assertCategoryRef(categoryId: string | null | undefined) {
  if (categoryId && !(await prisma.projectCategory.count({ where: { id: categoryId, deletedAt: null } }))) {
    throw badRequest("Project category does not exist", { field: "categoryId" });
  }
}

async function writeDocuments(tx: Tx, templateId: string, docs: NonNullable<CreateProjectTemplateInput["documents"]>) {
  const ids = docs.map((d) => d.documentCategoryId);
  if (new Set(ids).size !== ids.length) throw badRequest("A document category is listed more than once", { field: "documents" });
  if (ids.length) {
    const found = await tx.documentCategory.count({ where: { id: { in: ids }, deletedAt: null } });
    if (found !== ids.length) throw badRequest("One or more document categories do not exist", { field: "documents" });
  }
  await tx.projectTemplateDocument.deleteMany({ where: { templateId } });
  if (docs.length) {
    await tx.projectTemplateDocument.createMany({
      data: docs.map((d) => ({ templateId, documentCategoryId: d.documentCategoryId, isRequired: d.isRequired, dueOffsetDays: d.dueOffsetDays })),
    });
  }
}

export const projectCatalog = {
  async listCategories() {
    const rows = await prisma.projectCategory.findMany({ where: { deletedAt: null }, select: categorySelect, orderBy: { name: "asc" } });
    return rows.map(categoryDto);
  },

  async createCategory(input: CreateProjectCategoryInput, actor: AuthUser, meta: RequestMeta) {
    const existing = await prisma.projectCategory.findUnique({ where: { code: input.code }, select: { deletedAt: true } });
    if (existing) {
      throw conflict(existing.deletedAt ? `Code ${input.code} belongs to a deleted category; choose another code` : `Category code ${input.code} already exists`, { field: "code" });
    }
    const row = await prisma.$transaction(async (tx) => {
      const c = await tx.projectCategory.create({ data: { ...input, createdById: actor.id, updatedById: actor.id } });
      await audit({ action: "CREATE", entityType: "ProjectCategory", entityId: c.id, after: c }, meta, tx);
      return c;
    });
    return categoryDto(await findCategory(row.id));
  },

  async updateCategory(id: string, input: UpdateProjectCategoryInput, actor: AuthUser, meta: RequestMeta) {
    const before = await findCategory(id);
    await prisma.$transaction(async (tx) => {
      const after = await tx.projectCategory.update({ where: { id }, data: { ...input, updatedById: actor.id } });
      await audit({ action: "UPDATE", entityType: "ProjectCategory", entityId: id, before: categoryDto(before), after }, meta, tx);
    });
    return categoryDto(await findCategory(id));
  },

  async deleteCategory(id: string, actor: AuthUser, meta: RequestMeta) {
    const c = await findCategory(id);
    if (c._count.projects || c._count.templates) {
      throw invalidState(`Used by ${c._count.projects} project(s) and ${c._count.templates} template(s). Deactivate it instead.`);
    }
    await prisma.$transaction(async (tx) => {
      await tx.projectCategory.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ProjectCategory", entityId: id, before: categoryDto(c) }, meta, tx);
    });
  },

  async listTemplates() {
    const rows = await prisma.projectTemplate.findMany({ where: { deletedAt: null }, select: templateSelect, orderBy: { name: "asc" } });
    return rows.map(templateDto);
  },

  getTemplate: async (id: string) => templateDto(await findTemplate(id)),

  async createTemplate(input: CreateProjectTemplateInput, actor: AuthUser, meta: RequestMeta) {
    const existing = await prisma.projectTemplate.findUnique({ where: { code: input.code }, select: { deletedAt: true } });
    if (existing) {
      throw conflict(existing.deletedAt ? `Code ${input.code} belongs to a deleted template; choose another code` : `Template code ${input.code} already exists`, { field: "code" });
    }
    await assertCategoryRef(input.categoryId);
    const { documents, ...data } = input;
    const row = await prisma.$transaction(async (tx) => {
      const t = await tx.projectTemplate.create({ data: { ...data, createdById: actor.id, updatedById: actor.id } });
      if (documents) await writeDocuments(tx, t.id, documents);
      await audit({ action: "CREATE", entityType: "ProjectTemplate", entityId: t.id, after: { ...t, documents } }, meta, tx);
      return t;
    });
    return this.getTemplate(row.id);
  },

  async updateTemplate(id: string, input: UpdateProjectTemplateInput, actor: AuthUser, meta: RequestMeta) {
    const before = templateDto(await findTemplate(id));
    await assertCategoryRef(input.categoryId);
    const { documents, ...data } = input;
    await prisma.$transaction(async (tx) => {
      // Lock the template row so two editors cannot interleave their document lists.
      const after = await tx.projectTemplate.update({ where: { id }, data: { ...data, updatedById: actor.id } });
      if (documents) await writeDocuments(tx, id, documents);
      const beforeAudit = {
        ...before,
        documents: before.documents.map((d) => ({ code: d.documentCategory.code, isRequired: d.isRequired, dueOffsetDays: d.dueOffsetDays })),
      };
      await audit({ action: "UPDATE", entityType: "ProjectTemplate", entityId: id, before: beforeAudit, after: { ...after, documents } }, meta, tx);
    });
    return this.getTemplate(id);
  },

  /** Soft delete. Projects made from the template keep their documents and the reference. */
  async deleteTemplate(id: string, actor: AuthUser, meta: RequestMeta) {
    const t = templateDto(await findTemplate(id));
    await prisma.$transaction(async (tx) => {
      await tx.projectTemplate.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ProjectTemplate", entityId: id, before: { ...t, documents: t.documents.length } }, meta, tx);
    });
  },
};
