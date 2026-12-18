import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, invalidState, notFound } from "@/server/http/errors";
import { csvParam, pageMeta, parseListQuery } from "@/server/http/pagination";
import { assertProjectAccess, projectAccessWhere } from "@/server/rbac/authorize";
import { addDays, dayOf, daysBetween, parseDay } from "@/server/domain/dates";
import { completionByProject } from "@/server/modules/documents/document-stats";
import { refreshCurrentStage } from "./stage.service";
import {
  PROJECT_SORTABLE,
  stakeholderStrategy,
  type CreateProjectInput,
  type StakeholderInput,
  type UpdateProjectInput,
} from "./project.schema";

const person = { select: { id: true, fullName: true, email: true } } as const;

const projectInclude = {
  category: { select: { id: true, code: true, name: true } },
  template: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  sponsor: person,
  manager: person,
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

const day = (d: Date | null) => (d ? dayOf(d) : null);

function toProjectDto(p: ProjectRow, completionPct?: number) {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    objectives: p.objectives,
    businessJustification: p.businessJustification,
    category: p.category,
    template: p.template,
    department: p.department,
    sponsor: p.sponsor,
    manager: p.manager,
    status: p.status,
    health: p.health,
    priority: p.priority,
    plannedStart: day(p.plannedStart),
    plannedEnd: day(p.plannedEnd),
    actualStart: day(p.actualStart),
    actualEnd: day(p.actualEnd),
    budgetAmount: p.budgetAmount.toString(),
    currency: p.currency,
    telegramChatId: p.telegramChatId,
    completionPct: completionPct ?? Number(p.completionPct),
    currentStageCode: p.currentStageCode,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
export type ProjectDto = ReturnType<typeof toProjectDto>;

async function assertActiveUser(db: Db, id: string | null | undefined, label: string) {
  if (!id) return;
  const ok = await db.user.count({ where: { id, isActive: true, deletedAt: null } });
  if (!ok) throw badRequest(`${label} does not exist or is inactive`);
}

async function assertReferences(
  db: Db,
  input: { categoryId?: string | null; templateId?: string | null; departmentId?: string | null; sponsorId?: string | null; managerId?: string | null },
) {
  await assertActiveUser(db, input.managerId, "Project manager");
  await assertActiveUser(db, input.sponsorId, "Project sponsor");
  if (input.categoryId && !(await db.projectCategory.count({ where: { id: input.categoryId, isActive: true, deletedAt: null } }))) {
    throw badRequest("Project category does not exist");
  }
  if (input.templateId && !(await db.projectTemplate.count({ where: { id: input.templateId, isActive: true, deletedAt: null } }))) {
    throw badRequest("Project template does not exist");
  }
  if (input.departmentId && !(await db.department.count({ where: { id: input.departmentId, deletedAt: null } }))) {
    throw badRequest("Department does not exist");
  }
}

/** Keeps the manager and sponsor in ProjectMembers so access checks see them. */
async function ensureMember(db: Db, projectId: string, userId: string, projectRole: string, actorId: string) {
  await db.projectMember.upsert({
    where: { projectId_userId: { projectId, userId } },
    create: { projectId, userId, projectRole, createdById: actorId, updatedById: actorId },
    update: { leftAt: null, projectRole, updatedById: actorId },
  });
}

/**
 * Splits the planned project window into consecutive, equal stage windows.
 * With only a start date every stage starts then (no end); with no dates,
 * stages stay undated. PMs adjust stage dates afterwards.
 */
function stageWindows(plannedStart: Date | null | undefined, plannedEnd: Date | null | undefined, count: number) {
  if (!plannedStart) return [];
  const start = dayOf(plannedStart);
  if (!plannedEnd) return Array.from({ length: count }, () => ({ start, end: null as string | null }));
  const span = daysBetween(start, dayOf(plannedEnd)) + 1;
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((span * i) / count);
    const to = Math.max(from, Math.floor((span * (i + 1)) / count) - 1);
    return { start: addDays(start, from), end: addDays(start, to) as string | null };
  });
}

async function load(db: Db, id: string) {
  const row = await db.project.findFirst({ where: { id, deletedAt: null }, include: projectInclude });
  if (!row) throw notFound("Project");
  return row;
}

export const projectService = {
  async list(params: URLSearchParams, user: AuthUser) {
    const q = parseListQuery(params, { sortable: PROJECT_SORTABLE, defaultSort: { updatedAt: "desc" } });
    const and: Prisma.ProjectWhereInput[] = [projectAccessWhere(user)];
    if (q.q) {
      const term = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ code: term }, { name: term }] });
    }
    const status = csvParam(params, "status");
    if (status) and.push({ status: { in: status } });
    const health = csvParam(params, "health");
    if (health) and.push({ health: { in: health } });
    for (const key of ["categoryId", "departmentId", "managerId", "sponsorId"] as const) {
      const v = params.get(key);
      if (v) and.push({ [key]: v });
    }
    const where: Prisma.ProjectWhereInput = { AND: and };

    const [rows, total] = await prisma.$transaction([
      prisma.project.findMany({ where, include: projectInclude, skip: q.skip, take: q.take, orderBy: q.orderBy }),
      prisma.project.count({ where }),
    ]);
    const completion = await completionByProject(rows.map((r) => r.id));
    return { data: rows.map((r) => toProjectDto(r, completion.get(r.id) ?? 0)), meta: pageMeta(q, total) };
  },

  async get(id: string, user: AuthUser) {
    await assertProjectAccess(prisma, user, id);
    const row = await load(prisma, id);
    const completion = await completionByProject([id]);
    return toProjectDto(row, completion.get(id) ?? 0);
  },

  /**
   * Creates the project with one ProjectStage per active lifecycle stage and,
   * when a template is chosen, the template's required documents (numbered
   * `<project code>-<prefix>-001`, owned by the manager, due relative to the
   * planned start). Everything happens in one transaction.
   */
  async create(input: CreateProjectInput, actor: AuthUser, meta: RequestMeta) {
    return prisma.$transaction(async (tx) => {
      await assertReferences(tx, input);
      const stages = await tx.lifecycleStage.findMany({ where: { isActive: true }, orderBy: { sequence: "asc" } });
      if (!stages.length) throw invalidState("No active lifecycle stages are configured");

      const project = await tx.project.create({
        data: {
          ...input,
          currentStageCode: stages[0]!.code,
          createdById: actor.id,
          updatedById: actor.id,
        },
      });

      const windows = stageWindows(input.plannedStart, input.plannedEnd, stages.length);
      const stageByLifecycle = new Map<string, { id: string; start: string | null; end: string | null }>();
      for (const [i, s] of stages.entries()) {
        const w = windows[i];
        const ps = await tx.projectStage.create({
          data: {
            projectId: project.id,
            lifecycleStageId: s.id,
            plannedStart: w?.start ? parseDay(w.start) : null,
            plannedEnd: w?.end ? parseDay(w.end) : null,
            createdById: actor.id,
            updatedById: actor.id,
          },
          select: { id: true },
        });
        stageByLifecycle.set(s.id, { id: ps.id, start: w?.start ?? null, end: w?.end ?? null });
      }

      let documentCount = 0;
      if (input.templateId) {
        const templateDocs = await tx.projectTemplateDocument.findMany({
          where: { templateId: input.templateId, documentCategory: { isActive: true, deletedAt: null } },
          include: { documentCategory: true },
          orderBy: [{ documentCategory: { lifecycleStage: { sequence: "asc" } } }, { documentCategory: { sequence: "asc" } }],
        });
        for (const td of templateDocs) {
          const cat = td.documentCategory;
          const stage = stageByLifecycle.get(cat.lifecycleStageId);
          if (!stage) continue; // category belongs to an inactive stage
          // Due = stage start + template offset, but never after the stage ends.
          let due = stage.start ? addDays(stage.start, td.dueOffsetDays) : null;
          if (due && stage.end && due > stage.end) due = stage.end;
          await tx.projectDocument.create({
            data: {
              projectId: project.id,
              projectStageId: stage.id,
              documentCategoryId: cat.id,
              documentNumber: `${project.code}-${cat.numberPrefix ?? cat.code}-001`,
              name: cat.name,
              ownerId: input.managerId,
              departmentId: input.departmentId ?? null,
              isRequired: td.isRequired,
              dueDate: due ? parseDay(due) : null,
              createdById: actor.id,
              updatedById: actor.id,
            },
          });
          documentCount++;
        }
      }

      await ensureMember(tx, project.id, input.managerId, "PROJECT_MANAGER", actor.id);
      if (input.sponsorId && input.sponsorId !== input.managerId) {
        await ensureMember(tx, project.id, input.sponsorId, "SPONSOR", actor.id);
      }

      const dto = toProjectDto(await load(tx, project.id), 0);
      await audit(
        { action: "CREATE", entityType: "Project", entityId: project.id, projectId: project.id, after: { ...dto, documentCount } },
        meta,
        tx,
      );
      return dto;
    });
  },

  async update(id: string, input: UpdateProjectInput, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, id);
    return prisma.$transaction(async (tx) => {
      const before = await load(tx, id);
      if (input.status === "ARCHIVED" && before.status !== "ARCHIVED") {
        throw invalidState("Projects are archived through project closure (approve the closure, then archive)");
      }
      if (before.status === "ARCHIVED" && input.status !== "ACTIVE" && input.status !== "PLANNING") {
        throw invalidState("Archived projects are read-only; change the status first to reopen it");
      }
      await assertReferences(tx, input);
      const plannedStart = input.plannedStart === undefined ? before.plannedStart : input.plannedStart;
      const plannedEnd = input.plannedEnd === undefined ? before.plannedEnd : input.plannedEnd;
      if (plannedStart && plannedEnd && plannedEnd < plannedStart) throw badRequest("Planned end must be on or after planned start");

      await tx.project.update({
        where: { id },
        data: {
          ...input,
          archivedAt: input.status === "ARCHIVED" ? new Date() : input.status ? null : undefined,
          updatedById: actor.id,
        },
      });
      if (before.status === "ARCHIVED" && input.status && input.status !== "ARCHIVED") {
        // Reopening undoes the archive step: the documents archived with the
        // project become approved again and the closure returns to draft.
        if (before.archivedAt) {
          await tx.projectDocument.updateMany({
            where: { projectId: id, status: "ARCHIVED", archivedAt: before.archivedAt },
            data: { status: "APPROVED", archivedAt: null, updatedById: actor.id },
          });
        }
        await tx.projectClosure.updateMany({
          where: { projectId: id },
          data: { status: "DRAFT", approvedAt: null, archivedAt: null, updatedById: actor.id },
        });
        // Archiving closed every stage that was not approved; reopen them.
        await tx.projectStage.updateMany({ where: { projectId: id, status: "CLOSED", approvedAt: null, actualStart: { not: null } }, data: { status: "IN_PROGRESS", actualEnd: null, updatedById: actor.id } });
        await tx.projectStage.updateMany({ where: { projectId: id, status: "CLOSED", approvedAt: null, actualStart: null }, data: { status: "NOT_STARTED", actualEnd: null, updatedById: actor.id } });
        await refreshCurrentStage(tx, id, actor.id);
      }
      if (input.managerId) await ensureMember(tx, id, input.managerId, "PROJECT_MANAGER", actor.id);
      if (input.sponsorId) await ensureMember(tx, id, input.sponsorId, "SPONSOR", actor.id);

      const after = toProjectDto(await load(tx, id));
      await audit({ action: "UPDATE", entityType: "Project", entityId: id, projectId: id, before: toProjectDto(before), after }, meta, tx);
      return after;
    });
  },

  /** Soft delete; documents and history stay for audit. */
  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, id);
    await prisma.$transaction(async (tx) => {
      const before = await load(tx, id);
      if (before.status === "ACTIVE") throw invalidState("Put the project on hold, cancel or archive it before deleting");
      await tx.project.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "Project", entityId: id, projectId: id, before: toProjectDto(before) }, meta, tx);
    });
  },

  // ---------------------------------------------------------------- members

  async listMembers(projectId: string, user: AuthUser) {
    await assertProjectAccess(prisma, user, projectId);
    const rows = await prisma.projectMember.findMany({
      where: { projectId, leftAt: null },
      include: { user: { select: { id: true, fullName: true, email: true, department: { select: { name: true } } } } },
      orderBy: { joinedAt: "asc" },
    });
    return rows.map((m) => ({
      id: m.id,
      projectRole: m.projectRole,
      joinedAt: m.joinedAt,
      user: { id: m.user.id, fullName: m.user.fullName, email: m.user.email, department: m.user.department?.name ?? null },
    }));
  },

  async addMember(projectId: string, input: { userId: string; projectRole: string }, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    await prisma.$transaction(async (tx) => {
      await assertActiveUser(tx, input.userId, "User");
      await ensureMember(tx, projectId, input.userId, input.projectRole, actor.id);
      await audit({ action: "CREATE", entityType: "ProjectMember", entityId: input.userId, projectId, after: input }, meta, tx);
    });
    return this.listMembers(projectId, actor);
  },

  async updateMember(projectId: string, memberId: string, projectRole: string, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    await prisma.$transaction(async (tx) => {
      const m = await tx.projectMember.findFirst({ where: { id: memberId, projectId, leftAt: null } });
      if (!m) throw notFound("Project member");
      await tx.projectMember.update({ where: { id: memberId }, data: { projectRole, updatedById: actor.id } });
      await audit(
        { action: "UPDATE", entityType: "ProjectMember", entityId: memberId, projectId, before: { projectRole: m.projectRole }, after: { projectRole } },
        meta,
        tx,
      );
    });
    return this.listMembers(projectId, actor);
  },

  async removeMember(projectId: string, memberId: string, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    await prisma.$transaction(async (tx) => {
      const m = await tx.projectMember.findFirst({ where: { id: memberId, projectId, leftAt: null } });
      if (!m) throw notFound("Project member");
      const project = await load(tx, projectId);
      if (m.userId === project.managerId) throw invalidState("Assign another project manager before removing this member");
      await tx.projectMember.update({ where: { id: memberId }, data: { leftAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ProjectMember", entityId: memberId, projectId, before: m }, meta, tx);
    });
  },

  // ----------------------------------------------------------- stakeholders

  async listStakeholders(projectId: string, user: AuthUser) {
    await assertProjectAccess(prisma, user, projectId);
    return prisma.projectStakeholder.findMany({
      where: { projectId, deletedAt: null },
      orderBy: [{ influence: "desc" }, { interest: "desc" }, { name: "asc" }],
    });
  },

  async createStakeholder(projectId: string, input: StakeholderInput, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    return prisma.$transaction(async (tx) => {
      await assertActiveUser(tx, input.userId, "User");
      const row = await tx.projectStakeholder.create({
        data: {
          ...input,
          projectId,
          strategy: stakeholderStrategy(input.influence, input.interest),
          createdById: actor.id,
          updatedById: actor.id,
        },
      });
      await audit({ action: "CREATE", entityType: "ProjectStakeholder", entityId: row.id, projectId, after: row }, meta, tx);
      return row;
    });
  },

  async updateStakeholder(projectId: string, id: string, input: Partial<StakeholderInput>, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    return prisma.$transaction(async (tx) => {
      const before = await tx.projectStakeholder.findFirst({ where: { id, projectId, deletedAt: null } });
      if (!before) throw notFound("Stakeholder");
      await assertActiveUser(tx, input.userId, "User");
      const influence = input.influence ?? before.influence;
      const interest = input.interest ?? before.interest;
      const row = await tx.projectStakeholder.update({
        where: { id },
        data: { ...input, strategy: stakeholderStrategy(influence, interest), updatedById: actor.id },
      });
      await audit({ action: "UPDATE", entityType: "ProjectStakeholder", entityId: id, projectId, before, after: row }, meta, tx);
      return row;
    });
  },

  async removeStakeholder(projectId: string, id: string, actor: AuthUser, meta: RequestMeta) {
    await assertProjectAccess(prisma, actor, projectId);
    await prisma.$transaction(async (tx) => {
      const before = await tx.projectStakeholder.findFirst({ where: { id, projectId, deletedAt: null } });
      if (!before) throw notFound("Stakeholder");
      await tx.projectStakeholder.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ProjectStakeholder", entityId: id, projectId, before }, meta, tx);
    });
  },
};
