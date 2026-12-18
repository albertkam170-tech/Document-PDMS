import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, type Db } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, conflict, invalidState, notFound } from "@/server/http/errors";
import { pageMeta, parseListQuery } from "@/server/http/pagination";
import {
  APPROVAL_MODES,
  APPROVER_TYPES,
  ESCALATE_TO_TYPES,
  PROJECT_ROLES,
  REJECT_BEHAVIOURS,
  WORKFLOW_CATEGORIES,
} from "@/server/domain/constants";
import { CONDITION_FIELDS, CONDITION_OPS, describeCondition, type Condition } from "./workflow-condition";
import { ENTITY_FOR_CATEGORY, type DefinitionInput, type WorkflowCategory } from "./workflow.schema";

const person = { select: { id: true, fullName: true, email: true } } as const;

export const definitionInclude = {
  lifecycleStage: { select: { id: true, code: true, name: true } },
  documentCategory: { select: { id: true, code: true, name: true } },
  stages: {
    orderBy: { sequence: "asc" },
    include: {
      escalateToRole: { select: { id: true, code: true, name: true } },
      escalateToUser: person,
      approvers: {
        orderBy: { createdAt: "asc" },
        include: {
          user: person,
          role: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, code: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.WorkflowDefinitionInclude;

export type DefinitionRow = Prisma.WorkflowDefinitionGetPayload<{ include: typeof definitionInclude }>;

function toDto(d: DefinitionRow, extra: { instanceCount?: number; versions?: { id: string; version: number; status: string }[] } = {}) {
  return {
    id: d.id,
    code: d.code,
    version: d.version,
    name: d.name,
    category: d.category,
    entityType: ENTITY_FOR_CATEGORY[d.category as WorkflowCategory] ?? null,
    description: d.description,
    lifecycleStage: d.lifecycleStage,
    documentCategory: d.documentCategory,
    status: d.status,
    onReject: d.onReject,
    onRevision: d.onRevision,
    restartFrom: d.restartFrom,
    activatedAt: d.activatedAt,
    updatedAt: d.updatedAt,
    levels: d.stages.map((s) => ({
      id: s.id,
      sequence: s.sequence,
      name: s.name,
      approvalMode: s.approvalMode,
      condition: (s.conditionJson as Condition | null) ?? null,
      conditionText: s.conditionJson ? describeCondition(s.conditionJson as Condition) : null,
      slaHours: s.slaHours,
      escalationAfterHours: s.escalationAfterHours,
      escalateToType: s.escalateToType,
      escalateToRole: s.escalateToRole,
      escalateToUser: s.escalateToUser,
      isFinal: s.isFinal,
      approvers: s.approvers.map((a) => ({
        id: a.id,
        approverType: a.approverType,
        user: a.user,
        role: a.role,
        department: a.department,
        projectRole: a.projectRole,
        isRequired: a.isRequired,
      })),
    })),
    ...extra,
  };
}

async function load(db: Db, id: string) {
  const row = await db.workflowDefinition.findFirst({ where: { id, deletedAt: null }, include: definitionInclude });
  if (!row) throw notFound("Workflow");
  return row;
}

/** Checks that every id the definition points at exists, so a level cannot fail at runtime on a typo. */
async function assertRefs(db: Db, input: DefinitionInput) {
  const ids = { users: new Set<string>(), roles: new Set<string>(), departments: new Set<string>() };
  for (const l of input.levels) {
    if (l.escalateToUserId) ids.users.add(l.escalateToUserId);
    if (l.escalateToRoleId) ids.roles.add(l.escalateToRoleId);
    for (const a of l.approvers) {
      if (a.userId) ids.users.add(a.userId);
      if (a.roleId) ids.roles.add(a.roleId);
      if (a.departmentId) ids.departments.add(a.departmentId);
    }
  }
  const [users, roles, departments] = await Promise.all([
    db.user.count({ where: { id: { in: [...ids.users] }, isActive: true, deletedAt: null } }),
    db.role.count({ where: { id: { in: [...ids.roles] }, deletedAt: null } }),
    db.department.count({ where: { id: { in: [...ids.departments] }, deletedAt: null } }),
  ]);
  if (users !== ids.users.size) throw badRequest("An approver or escalation user does not exist or is inactive");
  if (roles !== ids.roles.size) throw badRequest("An approver or escalation role does not exist");
  if (departments !== ids.departments.size) throw badRequest("An approver department does not exist");

  if (input.documentCategoryId) {
    if (input.category !== "DOCUMENT") throw badRequest("Only document workflows can target a document category", { field: "documentCategoryId" });
    const cat = await db.documentCategory.findFirst({ where: { id: input.documentCategoryId, deletedAt: null } });
    if (!cat) throw badRequest("Document category does not exist", { field: "documentCategoryId" });
    if (input.lifecycleStageId && input.lifecycleStageId !== cat.lifecycleStageId) {
      throw badRequest("The document category belongs to another lifecycle stage", { field: "lifecycleStageId" });
    }
  }
  if (input.lifecycleStageId && !(await db.lifecycleStage.count({ where: { id: input.lifecycleStageId } }))) {
    throw badRequest("Lifecycle stage does not exist", { field: "lifecycleStageId" });
  }
  if (!["DOCUMENT", "STAGE_GATE"].includes(input.category) && input.lifecycleStageId) {
    throw badRequest("Only document and stage-gate workflows can target a lifecycle stage", { field: "lifecycleStageId" });
  }
}

/** Writes the levels of a DRAFT definition (replacing any existing ones). */
async function writeLevels(tx: Prisma.TransactionClient, definitionId: string, input: DefinitionInput, actorId: string) {
  const old = await tx.workflowStage.findMany({ where: { workflowDefinitionId: definitionId }, select: { id: true } });
  if (old.length) {
    const oldIds = old.map((s) => s.id);
    await tx.workflowApprover.deleteMany({ where: { workflowStageId: { in: oldIds } } });
    await tx.workflowStage.deleteMany({ where: { id: { in: oldIds } } });
  }
  for (const [i, l] of input.levels.entries()) {
    await tx.workflowStage.create({
      data: {
        workflowDefinitionId: definitionId,
        sequence: i + 1,
        name: l.name,
        approvalMode: l.approvalMode,
        conditionJson: (l.condition ?? undefined) as Prisma.InputJsonValue | undefined,
        slaHours: l.slaHours ?? null,
        escalationAfterHours: l.escalationAfterHours ?? null,
        escalateToType: l.escalateToType ?? null,
        escalateToRoleId: l.escalateToType === "ROLE" ? (l.escalateToRoleId ?? null) : null,
        escalateToUserId: l.escalateToType === "USER" ? (l.escalateToUserId ?? null) : null,
        isFinal: i === input.levels.length - 1,
        createdById: actorId,
        updatedById: actorId,
        approvers: {
          create: l.approvers.map((a) => ({
            approverType: a.approverType,
            userId: a.approverType === "USER" ? (a.userId ?? null) : null,
            roleId: a.approverType === "ROLE" ? (a.roleId ?? null) : null,
            // ROLE may be narrowed to a department; DEPARTMENT_MANAGER without one means "the project's department".
            departmentId: ["ROLE", "DEPARTMENT_MANAGER"].includes(a.approverType) ? (a.departmentId ?? null) : null,
            projectRole: a.approverType === "PROJECT_ROLE" ? (a.projectRole ?? null) : null,
            isRequired: a.isRequired ?? true,
          })),
        },
      },
    });
  }
}

const header = (input: DefinitionInput) => ({
  name: input.name,
  category: input.category,
  description: input.description ?? null,
  lifecycleStageId: input.lifecycleStageId ?? null,
  documentCategoryId: input.documentCategoryId ?? null,
  onReject: input.onReject,
  onRevision: input.onRevision,
  restartFrom: input.restartFrom,
});

export const workflowDefinitions = {
  /** Options for the designer: enums, condition fields and the master data it needs. */
  async meta() {
    const [roles, departments, stages, categories] = await Promise.all([
      prisma.role.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true }, orderBy: { name: "asc" } }),
      prisma.department.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, code: true, name: true, manager: person }, orderBy: { name: "asc" } }),
      prisma.lifecycleStage.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { sequence: "asc" } }),
      prisma.documentCategory.findMany({
        where: { isActive: true, deletedAt: null },
        select: { id: true, code: true, name: true, lifecycleStageId: true },
        orderBy: [{ lifecycleStage: { sequence: "asc" } }, { sequence: "asc" }],
      }),
    ]);
    return {
      categories: WORKFLOW_CATEGORIES,
      approvalModes: APPROVAL_MODES,
      approverTypes: APPROVER_TYPES,
      projectRoles: PROJECT_ROLES,
      escalateToTypes: ESCALATE_TO_TYPES,
      rejectBehaviours: REJECT_BEHAVIOURS,
      conditionFields: Object.entries(CONDITION_FIELDS).map(([key, v]) => ({ key, ...v })),
      conditionOps: CONDITION_OPS,
      roles,
      departments,
      lifecycleStages: stages,
      documentCategories: categories,
    };
  },

  async list(params: URLSearchParams) {
    const q = parseListQuery(params, {
      sortable: ["code", "name", "category", "status", "updatedAt"] as const,
      defaultSort: [{ category: "asc" }, { code: "asc" }],
    });
    const and: Prisma.WorkflowDefinitionWhereInput[] = [{ deletedAt: null }];
    if (q.q) {
      const term = { contains: q.q, mode: "insensitive" as const };
      and.push({ OR: [{ code: term }, { name: term }] });
    }
    for (const key of ["category", "status"] as const) {
      const v = params.get(key);
      if (v) and.push({ [key]: v });
    }
    // By default one row per code: the newest version.
    if (params.get("allVersions") !== "true") {
      const latest = await prisma.workflowDefinition.groupBy({ by: ["code"], where: { deletedAt: null }, _max: { version: true } });
      and.push({ OR: latest.map((l) => ({ code: l.code, version: l._max.version ?? 1 })) });
    }
    const where = { AND: and };
    const [rows, total] = await prisma.$transaction([
      prisma.workflowDefinition.findMany({
        where,
        include: { ...definitionInclude, _count: { select: { instances: true } } },
        orderBy: q.orderBy,
        skip: q.skip,
        take: q.take,
      }),
      prisma.workflowDefinition.count({ where }),
    ]);
    // The version that is live may be an older one than the newest draft.
    const active = await prisma.workflowDefinition.findMany({
      where: { code: { in: rows.map((r) => r.code) }, status: "ACTIVE", deletedAt: null },
      select: { code: true, version: true },
    });
    const activeByCode = new Map(active.map((a) => [a.code, a.version]));
    return {
      data: rows.map((r) => ({ ...toDto(r, { instanceCount: r._count.instances }), activeVersion: activeByCode.get(r.code) ?? null })),
      meta: pageMeta(q, total),
    };
  },

  async get(id: string) {
    const row = await load(prisma, id);
    const [instanceCount, versions] = await Promise.all([
      prisma.workflowInstance.count({ where: { workflowDefinitionId: id } }),
      prisma.workflowDefinition.findMany({
        where: { code: row.code, deletedAt: null },
        select: { id: true, version: true, status: true, activatedAt: true, updatedAt: true },
        orderBy: { version: "desc" },
      }),
    ]);
    return toDto(row, { instanceCount, versions });
  },

  async create(input: DefinitionInput, actor: AuthUser, meta: RequestMeta) {
    if (await prisma.workflowDefinition.count({ where: { code: input.code } })) {
      throw conflict(`Workflow code ${input.code} is already used`, { field: "code" });
    }
    await assertRefs(prisma, input);
    return prisma.$transaction(async (tx) => {
      const def = await tx.workflowDefinition.create({
        data: { code: input.code, version: 1, ...header(input), status: "DRAFT", createdById: actor.id, updatedById: actor.id },
      });
      await writeLevels(tx, def.id, input, actor.id);
      const after = await load(tx, def.id);
      await audit({ action: "CONFIGURE", entityType: "WorkflowDefinition", entityId: def.id, after: toDto(after) }, meta, tx);
      return toDto(after);
    });
  },

  /**
   * A DRAFT is edited in place. Editing an ACTIVE or INACTIVE version creates
   * the next version as a DRAFT (running instances keep the version they
   * started with); if a newer draft already exists, edit that one instead.
   */
  async update(id: string, input: DefinitionInput, actor: AuthUser, meta: RequestMeta) {
    const before = await load(prisma, id);
    if (input.code !== before.code) throw badRequest("The workflow code cannot be changed", { field: "code" });
    await assertRefs(prisma, input);
    return prisma.$transaction(async (tx) => {
      let targetId = id;
      if (before.status === "DRAFT") {
        await tx.workflowDefinition.update({ where: { id }, data: { ...header(input), updatedById: actor.id } });
      } else {
        const newest = await tx.workflowDefinition.findFirst({ where: { code: before.code }, orderBy: { version: "desc" } });
        if (newest && newest.version > before.version && newest.status === "DRAFT" && !newest.deletedAt) {
          throw invalidState(`Version ${newest.version} of this workflow is already a draft; edit that version`);
        }
        const next = await tx.workflowDefinition.create({
          data: {
            code: before.code,
            version: (newest?.version ?? before.version) + 1,
            ...header(input),
            status: "DRAFT",
            createdById: actor.id,
            updatedById: actor.id,
          },
        });
        targetId = next.id;
      }
      await writeLevels(tx, targetId, input, actor.id);
      const after = await load(tx, targetId);
      await audit(
        { action: "CONFIGURE", entityType: "WorkflowDefinition", entityId: targetId, before: targetId === id ? toDto(before) : { basedOn: id }, after: toDto(after) },
        meta,
        tx,
      );
      return { ...toDto(after), newVersion: targetId !== id };
    });
  },

  /**
   * Makes this version the live one: other versions of the same code become
   * INACTIVE. Refused when another workflow already covers exactly the same
   * category and scope, because then the choice at submit time would be ambiguous.
   */
  async activate(id: string, actor: AuthUser, meta: RequestMeta) {
    const def = await load(prisma, id);
    if (def.status === "ACTIVE") throw invalidState("This version is already active");
    if (!def.stages.length) throw invalidState("Add at least one approval level before activating");
    const clash = await prisma.workflowDefinition.findFirst({
      where: {
        code: { not: def.code },
        status: "ACTIVE",
        deletedAt: null,
        category: def.category,
        lifecycleStageId: def.lifecycleStageId,
        documentCategoryId: def.documentCategoryId,
      },
    });
    if (clash) throw conflict(`Workflow ${clash.code} already covers this category and scope; deactivate it first`);
    await prisma.$transaction(async (tx) => {
      await tx.workflowDefinition.updateMany({
        where: { code: def.code, id: { not: id }, status: "ACTIVE" },
        data: { status: "INACTIVE", updatedById: actor.id },
      });
      await tx.workflowDefinition.update({ where: { id }, data: { status: "ACTIVE", activatedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "CONFIGURE", entityType: "WorkflowDefinition", entityId: id, before: { status: def.status }, after: { status: "ACTIVE", version: def.version } }, meta, tx);
    });
    return this.get(id);
  },

  async deactivate(id: string, actor: AuthUser, meta: RequestMeta) {
    const def = await load(prisma, id);
    if (def.status !== "ACTIVE") throw invalidState("Only an active workflow can be deactivated");
    await prisma.$transaction(async (tx) => {
      await tx.workflowDefinition.update({ where: { id }, data: { status: "INACTIVE", updatedById: actor.id } });
      await audit({ action: "CONFIGURE", entityType: "WorkflowDefinition", entityId: id, before: { status: "ACTIVE" }, after: { status: "INACTIVE" } }, meta, tx);
    });
    return this.get(id);
  },

  /** Only a draft that never ran can be deleted (soft delete); used versions stay for the history. */
  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const def = await load(prisma, id);
    if (def.status !== "DRAFT") throw invalidState("Only a draft can be deleted; deactivate an active workflow instead");
    if (await prisma.workflowInstance.count({ where: { workflowDefinitionId: id } })) throw invalidState("This version has run; it is kept for the history");
    await prisma.$transaction(async (tx) => {
      await tx.workflowDefinition.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "WorkflowDefinition", entityId: id, before: toDto(def) }, meta, tx);
    });
  },
};

/**
 * Picks the ACTIVE definition for a submission. A definition scoped to a
 * document category beats one scoped to a lifecycle stage, which beats an
 * unscoped one; a definition scoped to something else does not apply. Ties go
 * to the most recently activated.
 */
export async function resolveDefinition(
  db: Db,
  category: WorkflowCategory,
  scope: { lifecycleStageId?: string | null; documentCategoryId?: string | null },
) {
  const candidates = await db.workflowDefinition.findMany({
    where: {
      category,
      status: "ACTIVE",
      deletedAt: null,
      AND: [
        { OR: [{ documentCategoryId: null }, { documentCategoryId: scope.documentCategoryId ?? "00000000-0000-0000-0000-000000000000" }] },
        { OR: [{ lifecycleStageId: null }, { lifecycleStageId: scope.lifecycleStageId ?? "00000000-0000-0000-0000-000000000000" }] },
      ],
    },
    include: { stages: { orderBy: { sequence: "asc" }, include: { approvers: true } } },
    orderBy: { activatedAt: "desc" },
  });
  const score = (d: { documentCategoryId: string | null; lifecycleStageId: string | null }) =>
    (d.documentCategoryId ? 2 : 0) + (d.lifecycleStageId ? 1 : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0] ?? null;
}
