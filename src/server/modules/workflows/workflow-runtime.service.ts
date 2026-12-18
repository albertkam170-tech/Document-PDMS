import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, type Db, type Tx } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, forbidden, invalidState, notFound } from "@/server/http/errors";
import { pageMeta, parseListQuery } from "@/server/http/pagination";
import { assertPermission, assertProjectAccess, hasPermission, projectAccessWhere } from "@/server/rbac/authorize";
import { SYSTEM_ADMIN_ROLE } from "@/server/rbac/permissions";
import { getConfigBool } from "@/server/modules/config/config.service";
import { adapterFor, ADAPTERS, type Subject } from "./workflow-adapters";
import { describeCondition, evaluateCondition, type Condition, type ConditionContext } from "./workflow-condition";
import { resolveDefinition } from "./workflow-definition.service";
import { notifyWorkflow } from "@/server/modules/notifications/workflow-events";
import type { EntityType } from "./workflow.schema";

/*
 * Workflow runtime. One instance per submission; one task per approver per
 * level. Levels run in sequence; approvers inside a level run in parallel and
 * the level's approvalMode decides when it is complete:
 *   ANY       the first decision settles the level
 *   ALL       every approver must approve; any rejection settles it
 *   MAJORITY  more than half must approve; settled as soon as the outcome is certain
 * A "request revision" always settles the level. Every decision runs in one
 * transaction holding a row lock on the instance, so two approvers acting at
 * the same moment cannot both advance it.
 */

type Definition = NonNullable<Awaited<ReturnType<typeof resolveDefinition>>>;
type Level = Definition["stages"][number];
type Approver = Level["approvers"][number];
type Decision = "APPROVE" | "REJECT" | "REVISION";

const person = { select: { id: true, fullName: true, email: true } } as const;
const OPEN = "IN_PROGRESS";

type RunCtx = {
  subject: Subject;
  submitterId: string;
  project: { id: string; departmentId: string | null; managerId: string | null; sponsorId: string | null };
  fields: ConditionContext;
  allowSelf: boolean;
};

async function lockRow(tx: Tx, table: string, id: string) {
  // Table names come from the adapter registry (constants), never from input.
  await tx.$queryRaw`SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id}::uuid FOR UPDATE`;
}

async function runContext(db: Db, subject: Subject, submitterId: string): Promise<RunCtx> {
  const project = await db.project.findUniqueOrThrow({
    where: { id: subject.projectId },
    select: {
      id: true,
      departmentId: true,
      managerId: true,
      sponsorId: true,
      priority: true,
      budgetAmount: true,
      category: { select: { code: true } },
      department: { select: { code: true } },
    },
  });
  return {
    subject,
    submitterId,
    project,
    allowSelf: await getConfigBool("WORKFLOW.ALLOW_SELF_APPROVAL", false),
    fields: {
      "project.budgetAmount": Number(project.budgetAmount),
      "project.priority": project.priority,
      "project.categoryCode": project.category?.code ?? null,
      "project.departmentCode": project.department?.code ?? null,
      ...subject.fields,
    },
  };
}

const activeUser = { isActive: true, deletedAt: null } as const;

/** Turns one approver rule into users. `missing` explains a required rule that found nobody. */
async function resolveApprover(db: Db, a: Approver, ctx: RunCtx): Promise<{ ids: string[]; missing?: string }> {
  const one = async (id: string | null | undefined, why: string) => {
    if (id && (await db.user.count({ where: { id, ...activeUser } }))) return { ids: [id] };
    return { ids: [], missing: why };
  };
  switch (a.approverType) {
    case "USER":
      return one(a.userId, "the named approver is inactive");
    case "PROJECT_MANAGER":
      return one(ctx.project.managerId, "the project has no project manager");
    case "PROJECT_SPONSOR":
      return one(ctx.project.sponsorId, "the project has no sponsor");
    case "DEPARTMENT_MANAGER": {
      const deptId = a.departmentId ?? ctx.project.departmentId;
      if (!deptId) return { ids: [], missing: "the project has no department" };
      const dept = await db.department.findUnique({ where: { id: deptId }, select: { code: true, managerId: true } });
      return one(dept?.managerId, `department ${dept?.code ?? "?"} has no active manager`);
    }
    case "SUBMITTER_MANAGER": {
      const u = await db.user.findUnique({ where: { id: ctx.submitterId }, select: { managerId: true, department: { select: { managerId: true } } } });
      const id = u?.managerId ?? (u?.department?.managerId !== ctx.submitterId ? u?.department?.managerId : null);
      return one(id, "the submitter has no manager");
    }
    case "ROLE": {
      const users = await db.user.findMany({
        where: { ...activeUser, userRoles: { some: { roleId: a.roleId ?? undefined } }, ...(a.departmentId ? { departmentId: a.departmentId } : {}) },
        select: { id: true },
      });
      return users.length ? { ids: users.map((u) => u.id) } : { ids: [], missing: "nobody active holds the role" };
    }
    case "PROJECT_ROLE": {
      const members = await db.projectMember.findMany({
        where: { projectId: ctx.project.id, projectRole: a.projectRole ?? undefined, leftAt: null, user: activeUser },
        select: { userId: true },
      });
      return members.length ? { ids: members.map((m) => m.userId) } : { ids: [], missing: `no project member has the role ${a.projectRole}` };
    }
    default:
      return { ids: [], missing: `unknown approver type ${a.approverType}` };
  }
}

type LevelPlan = { kind: "SKIP"; reason: string } | { kind: "OPEN"; assignees: string[] };

async function planLevel(db: Db, level: Level, ctx: RunCtx): Promise<LevelPlan> {
  const condition = level.conditionJson as Condition | null;
  if (condition && !evaluateCondition(condition, ctx.fields)) {
    return { kind: "SKIP", reason: `Skipped: condition not met (${describeCondition(condition)})` };
  }
  const ids = new Set<string>();
  const missing: string[] = [];
  for (const a of level.approvers) {
    const r = await resolveApprover(db, a, ctx);
    r.ids.forEach((id) => ids.add(id));
    if (r.missing && a.isRequired) missing.push(r.missing);
  }
  if (missing.length) {
    throw invalidState(`Level ${level.sequence} "${level.name}" has no approver: ${missing.join("; ")}. Ask an administrator to fix the workflow or the master data.`);
  }
  if (!ctx.allowSelf) ids.delete(ctx.submitterId);
  if (!ids.size) return { kind: "SKIP", reason: "Skipped: the submitter is the only approver of this level" };
  return { kind: "OPEN", assignees: [...ids] };
}

const dueAt = (level: Level) => (level.slaHours ? new Date(Date.now() + level.slaHours * 3_600_000) : null);

/**
 * Opens the first applicable level at or after `fromSeq`. Skipped levels are
 * recorded as SKIPPED tasks (assigned to the submitter, reason in the comment)
 * so the timeline shows why. Returns false when no level is left.
 */
async function openFrom(tx: Tx, instanceId: string, levels: Level[], fromSeq: number, ctx: RunCtx) {
  for (const level of levels.filter((l) => l.sequence >= fromSeq)) {
    const plan = await planLevel(tx, level, ctx);
    if (plan.kind === "SKIP") {
      await tx.workflowTask.create({
        data: { instanceId, workflowStageId: level.id, sequence: level.sequence, assigneeId: ctx.submitterId, status: "SKIPPED", actedAt: new Date(), comment: plan.reason },
      });
      continue;
    }
    await tx.workflowTask.createMany({
      data: plan.assignees.map((assigneeId) => ({ instanceId, workflowStageId: level.id, sequence: level.sequence, assigneeId, status: "PENDING", dueAt: dueAt(level) })),
    });
    await tx.workflowInstance.update({ where: { id: instanceId }, data: { currentSequence: level.sequence } });
    return true;
  }
  return false;
}

async function finish(tx: Tx, instanceId: string, status: "APPROVED" | "REJECTED" | "REVISION" | "CANCELLED") {
  await tx.workflowTask.updateMany({
    where: { instanceId, status: "PENDING" },
    data: { status: "CANCELLED", actedAt: new Date(), comment: status === "CANCELLED" ? "Withdrawn" : "Closed: the workflow finished" },
  });
  await tx.workflowInstance.update({ where: { id: instanceId }, data: { status, completedAt: new Date() } });
}

const instanceInclude = {
  workflowDefinition: { select: { id: true, code: true, name: true, version: true, category: true, onReject: true, onRevision: true, restartFrom: true } },
  project: { select: { id: true, code: true, name: true } },
  startedBy: person,
  tasks: {
    orderBy: [{ sequence: "asc" }, { createdAt: "asc" }],
    include: { assignee: person, delegatedFrom: person, workflowStage: { select: { name: true, approvalMode: true } } },
  },
} satisfies Prisma.WorkflowInstanceInclude;
type InstanceRow = Prisma.WorkflowInstanceGetPayload<{ include: typeof instanceInclude }>;

async function subjectOrNull(entityType: string, entityId: string): Promise<Subject | null> {
  try {
    return await adapterFor(entityType).load(prisma, entityId);
  } catch {
    return null;
  }
}

function taskDto(t: InstanceRow["tasks"][number]) {
  return {
    id: t.id,
    sequence: t.sequence,
    levelName: t.workflowStage.name,
    approvalMode: t.workflowStage.approvalMode,
    status: t.status,
    assignee: t.assignee,
    delegatedFrom: t.delegatedFrom,
    dueAt: t.dueAt,
    overdue: t.status === "PENDING" && !!t.dueAt && t.dueAt < new Date(),
    actedAt: t.actedAt,
    comment: t.comment,
    escalationLevel: t.escalationLevel,
  };
}

async function instanceDto(i: InstanceRow, subject?: Subject | null) {
  const s = subject === undefined ? await subjectOrNull(i.entityType, i.entityId) : subject;
  return {
    id: i.id,
    status: i.status,
    entityType: i.entityType,
    entityId: i.entityId,
    entityLabel: ADAPTERS[i.entityType as EntityType]?.label ?? i.entityType,
    subject: s ? { title: s.title, subtitle: s.subtitle, link: s.link, status: s.status } : null,
    workflow: i.workflowDefinition,
    project: i.project,
    startedBy: i.startedBy,
    startedAt: i.startedAt,
    completedAt: i.completedAt,
    currentSequence: i.currentSequence,
    tasks: i.tasks.map(taskDto),
  };
}

async function loadInstance(db: Db, id: string) {
  const i = await db.workflowInstance.findUnique({ where: { id }, include: instanceInclude });
  if (!i) throw notFound("Workflow instance");
  return i;
}

/** The levels of the instance's definition version (not the live one). */
const levelsOf = (db: Db, definitionId: string) =>
  db.workflowStage.findMany({ where: { workflowDefinitionId: definitionId }, include: { approvers: true }, orderBy: { sequence: "asc" } });

export const workflowRuntime = {
  /** The open instance of a record, if any (used to block manual decisions while a workflow runs). */
  openInstance(db: Db, entityType: EntityType, entityId: string) {
    return db.workflowInstance.findFirst({ where: { entityType, entityId, status: OPEN }, select: { id: true, workflowDefinition: { select: { code: true } } } });
  },

  /** The ACTIVE definition that would govern a record, or null. */
  async governing(db: Db, entityType: EntityType, entityId: string) {
    const adapter = adapterFor(entityType);
    const s = await adapter.load(db, entityId);
    return resolveDefinition(db, adapter.category, { lifecycleStageId: s.lifecycleStageId, documentCategoryId: s.documentCategoryId });
  },

  /**
   * Submits a record. Returns null when no active workflow covers it and the
   * adapter allows the manual path (the caller then keeps its old behaviour).
   */
  async start(entityType: EntityType, entityId: string, comment: string | null | undefined, actor: AuthUser, meta: RequestMeta) {
    const adapter = adapterFor(entityType);
    const first = await adapter.load(prisma, entityId);
    await assertProjectAccess(prisma, actor, first.projectId);
    if (!hasPermission(actor, adapter.submitPermission, first.scope)) throw forbidden(`Missing permission ${adapter.submitPermission}`);

    return prisma.$transaction(async (tx) => {
      await lockRow(tx, adapter.table, entityId);
      const subject = await adapter.load(tx, entityId);
      const project = await tx.project.findUniqueOrThrow({ where: { id: subject.projectId }, select: { status: true } });
      if (project.status === "ARCHIVED") throw invalidState("The project is archived");
      const open = await this.openInstance(tx, entityType, entityId);
      if (open) throw invalidState("This record is already in an approval workflow");
      const blocker = await adapter.blocker(tx, subject);
      if (blocker) throw invalidState(blocker);

      const def = await resolveDefinition(tx, adapter.category, { lifecycleStageId: subject.lifecycleStageId, documentCategoryId: subject.documentCategoryId });
      if (!def) {
        if (adapter.workflowRequired) throw invalidState(`No active ${adapter.label.toLowerCase()} workflow covers this record; ask an administrator to activate one`);
        return null;
      }
      const ctx = await runContext(tx, subject, actor.id);
      // Fail at submit time, not halfway: every level that applies now must have approvers.
      for (const level of def.stages) await planLevel(tx, level, ctx);

      // restartFrom = SAME_LEVEL: a resubmission resumes at the level that returned it.
      let fromSeq = def.stages[0]?.sequence ?? 1;
      if (def.restartFrom === "SAME_LEVEL") {
        const prev = await tx.workflowInstance.findFirst({
          where: { entityType, entityId, workflowDefinitionId: def.id, status: { in: ["REVISION", "REJECTED"] } },
          orderBy: { startedAt: "desc" },
        });
        if (prev) fromSeq = prev.currentSequence;
      }

      const instance = await tx.workflowInstance.create({
        data: { workflowDefinitionId: def.id, projectId: subject.projectId, entityType, entityId, status: OPEN, currentSequence: fromSeq, startedById: actor.id },
      });
      if (fromSeq > (def.stages[0]?.sequence ?? 1)) {
        for (const level of def.stages.filter((l) => l.sequence < fromSeq)) {
          await tx.workflowTask.create({
            data: { instanceId: instance.id, workflowStageId: level.id, sequence: level.sequence, assigneeId: actor.id, status: "SKIPPED", actedAt: new Date(), comment: "Skipped: approved before the revision (restart from same level)" },
          });
        }
      }
      await adapter.onStart(tx, subject, actor.id);
      await adapter.record?.(tx, subject, { action: "SUBMIT", actorId: actor.id, comment });
      const opened = await openFrom(tx, instance.id, def.stages, fromSeq, ctx);
      if (!opened) {
        await finish(tx, instance.id, "APPROVED");
        await adapter.onApproved(tx, subject, actor.id);
      }
      await audit(
        { action: "SUBMIT", entityType: adapter.entityType, entityId, projectId: subject.projectId, before: { status: subject.status }, after: { workflow: `${def.code} v${def.version}`, instanceId: instance.id, comment } },
        meta,
        tx,
      );
      await notifyWorkflow(tx, instance.id, actor.id, comment);
      return instanceDto(await loadInstance(tx, instance.id), await adapter.load(tx, entityId));
    });
  },

  /** Approve, reject or request revision on one of the actor's open tasks. */
  async decide(taskId: string, decision: Decision, comment: string | null | undefined, actor: AuthUser, meta: RequestMeta) {
    assertPermission(actor, decision === "APPROVE" ? "approval:approve" : "approval:reject");
    if (decision !== "APPROVE" && !comment) throw badRequest("Say why, so the submitter knows what to change", { field: "comment" });
    const peek = await prisma.workflowTask.findUnique({ where: { id: taskId }, select: { instanceId: true } });
    if (!peek) throw notFound("Approval task");

    return prisma.$transaction(async (tx) => {
      await lockRow(tx, "WorkflowInstances", peek.instanceId);
      const task = await tx.workflowTask.findUniqueOrThrow({ where: { id: taskId } });
      const instance = await tx.workflowInstance.findUniqueOrThrow({ where: { id: task.instanceId }, include: { workflowDefinition: true } });
      if (task.assigneeId !== actor.id) throw forbidden("This approval task is assigned to someone else");
      if (task.status !== "PENDING" || instance.status !== OPEN) throw invalidState("This approval task has already been decided");
      if (task.sequence !== instance.currentSequence) throw invalidState("This level is no longer the current one");

      const adapter = adapterFor(instance.entityType);
      const subject = await adapter.load(tx, instance.entityId);
      const def = instance.workflowDefinition;
      const levels = await levelsOf(tx, def.id);
      const level = levels.find((l) => l.sequence === task.sequence)!;
      const status = decision === "APPROVE" ? "APPROVED" : decision === "REJECT" ? "REJECTED" : "REVISION";
      await tx.workflowTask.update({ where: { id: taskId }, data: { status, actedAt: new Date(), comment: comment ?? null } });
      await adapter.record?.(tx, subject, { action: decision, actorId: actor.id, levelNo: task.sequence, comment, workflowTaskId: taskId });

      const peers = await tx.workflowTask.findMany({ where: { instanceId: instance.id, sequence: task.sequence, status: { notIn: ["CANCELLED", "SKIPPED"] } } });
      const total = peers.length;
      const approved = peers.filter((p) => p.status === "APPROVED").length;
      const rejected = peers.filter((p) => p.status === "REJECTED").length;
      const pending = peers.filter((p) => p.status === "PENDING").length;

      let outcome: "WAIT" | "PASS" | "REJECT" | "REVISION";
      if (decision === "REVISION") outcome = "REVISION";
      else if (level.approvalMode === "ANY") outcome = decision === "APPROVE" ? "PASS" : "REJECT";
      else if (level.approvalMode === "MAJORITY") {
        if (approved * 2 > total) outcome = "PASS";
        else if ((approved + pending) * 2 <= total) outcome = "REJECT";
        else outcome = "WAIT";
      } else outcome = rejected ? "REJECT" : pending ? "WAIT" : "PASS";

      let result = "PENDING";
      if (outcome === "PASS") {
        await tx.workflowTask.updateMany({ where: { instanceId: instance.id, sequence: task.sequence, status: "PENDING" }, data: { status: "CANCELLED", actedAt: new Date(), comment: "Not needed: the level was completed" } });
        const ctx = await runContext(tx, subject, instance.startedById);
        const opened = await openFrom(tx, instance.id, levels, task.sequence + 1, ctx);
        if (!opened) {
          await finish(tx, instance.id, "APPROVED");
          await adapter.onApproved(tx, subject, actor.id);
          result = "APPROVED";
        } else result = "NEXT_LEVEL";
      } else if (outcome !== "WAIT") {
        const behaviour = outcome === "REVISION" ? def.onRevision : def.onReject;
        const previous =
          behaviour === "RETURN_TO_PREVIOUS"
            ? await tx.workflowTask.findFirst({ where: { instanceId: instance.id, sequence: { lt: task.sequence }, status: "APPROVED" }, orderBy: { sequence: "desc" } })
            : null;
        if (previous) {
          // Back one level: the previous approvers decide again.
          await tx.workflowTask.updateMany({ where: { instanceId: instance.id, sequence: task.sequence, status: "PENDING" }, data: { status: "CANCELLED", actedAt: new Date(), comment: "Returned to the previous level" } });
          const ctx = await runContext(tx, subject, instance.startedById);
          await openFrom(tx, instance.id, levels, previous.sequence, ctx);
          result = "RETURNED_TO_PREVIOUS";
        } else if (outcome === "REJECT" && behaviour === "TERMINATE") {
          await finish(tx, instance.id, "REJECTED");
          await adapter.onRejected(tx, subject, actor.id);
          result = "REJECTED";
        } else {
          await finish(tx, instance.id, outcome === "REVISION" ? "REVISION" : "REJECTED");
          await adapter.onReturned(tx, subject, actor.id);
          result = "RETURNED_TO_SUBMITTER";
        }
      }
      await audit(
        {
          action: decision === "APPROVE" ? "APPROVE" : decision === "REJECT" ? "REJECT" : "REVISION",
          entityType: adapter.entityType,
          entityId: instance.entityId,
          projectId: instance.projectId,
          after: { instanceId: instance.id, taskId, level: task.sequence, comment, result },
        },
        meta,
        tx,
      );
      await notifyWorkflow(tx, instance.id, actor.id, comment);
      return { result, instance: await instanceDto(await loadInstance(tx, instance.id), await adapter.load(tx, instance.entityId)) };
    });
  },

  /** Hands an open task to another user (who must be active and not already on the level). */
  async delegate(taskId: string, toUserId: string, comment: string | null | undefined, actor: AuthUser, meta: RequestMeta) {
    assertPermission(actor, "approval:approve");
    const peek = await prisma.workflowTask.findUnique({ where: { id: taskId }, select: { instanceId: true } });
    if (!peek) throw notFound("Approval task");
    return prisma.$transaction(async (tx) => {
      await lockRow(tx, "WorkflowInstances", peek.instanceId);
      const task = await tx.workflowTask.findUniqueOrThrow({ where: { id: taskId }, include: { instance: true } });
      const isAdmin = actor.roles.includes(SYSTEM_ADMIN_ROLE);
      if (task.assigneeId !== actor.id && !isAdmin) throw forbidden("Only the assignee can delegate this task");
      if (task.status !== "PENDING" || task.instance.status !== OPEN) throw invalidState("This approval task has already been decided");
      if (toUserId === task.assigneeId) throw badRequest("The task is already assigned to that user", { field: "userId" });
      if (!(await tx.user.count({ where: { id: toUserId, ...activeUser } }))) throw badRequest("That user does not exist or is inactive", { field: "userId" });
      if (toUserId === task.instance.startedById && !(await getConfigBool("WORKFLOW.ALLOW_SELF_APPROVAL", false))) {
        throw badRequest("The submitter cannot approve their own submission", { field: "userId" });
      }
      if (await tx.workflowTask.count({ where: { instanceId: task.instanceId, sequence: task.sequence, assigneeId: toUserId, status: "PENDING" } })) {
        throw badRequest("That user already has a task on this level", { field: "userId" });
      }
      await tx.workflowTask.update({ where: { id: taskId }, data: { assigneeId: toUserId, delegatedFromId: task.assigneeId, comment: comment ?? null } });
      const adapter = adapterFor(task.instance.entityType);
      const subject = await adapter.load(tx, task.instance.entityId);
      await adapter.record?.(tx, subject, { action: "DELEGATE", actorId: actor.id, levelNo: task.sequence, comment, workflowTaskId: taskId });
      await audit(
        { action: "UPDATE", entityType: "WorkflowTask", entityId: taskId, projectId: task.instance.projectId, before: { assigneeId: task.assigneeId }, after: { assigneeId: toUserId, comment } },
        meta,
        tx,
      );
      await notifyWorkflow(tx, task.instanceId, actor.id, comment);
      return instanceDto(await loadInstance(tx, task.instanceId), subject);
    });
  },

  /** The submitter (or someone with workflow:configure) withdraws a running workflow. */
  async cancel(instanceId: string, comment: string | null | undefined, actor: AuthUser, meta: RequestMeta) {
    return prisma.$transaction(async (tx) => {
      await lockRow(tx, "WorkflowInstances", instanceId);
      const i = await tx.workflowInstance.findUnique({ where: { id: instanceId } });
      if (!i) throw notFound("Workflow instance");
      if (i.startedById !== actor.id && !hasPermission(actor, "workflow:configure")) throw forbidden("Only the submitter can withdraw this submission");
      if (i.status !== OPEN) throw invalidState("This workflow has already finished");
      const adapter = adapterFor(i.entityType);
      const subject = await adapter.load(tx, i.entityId);
      await finish(tx, i.id, "CANCELLED");
      await adapter.onCancelled(tx, subject, actor.id);
      await adapter.record?.(tx, subject, { action: "WITHDRAW", actorId: actor.id, comment });
      await audit({ action: "UPDATE", entityType: adapter.entityType, entityId: i.entityId, projectId: i.projectId, before: { status: subject.status }, after: { instance: "CANCELLED", comment } }, meta, tx);
      await notifyWorkflow(tx, i.id, actor.id, comment);
      return instanceDto(await loadInstance(tx, i.id), await adapter.load(tx, i.entityId));
    });
  },

  /** Approval inbox: the actor's open tasks, oldest due first. */
  async pending(params: URLSearchParams, actor: AuthUser) {
    const q = parseListQuery(params, { sortable: ["dueAt", "createdAt"] as const, defaultSort: [{ dueAt: "asc" }, { createdAt: "asc" }] });
    const where: Prisma.WorkflowTaskWhereInput = { assigneeId: actor.id, status: "PENDING", instance: { status: OPEN } };
    const entityType = params.get("entityType");
    if (entityType) where.instance = { status: OPEN, entityType };
    if (params.get("overdue") === "true") where.dueAt = { lt: new Date() };
    const [rows, total] = await prisma.$transaction([
      prisma.workflowTask.findMany({
        where,
        include: {
          delegatedFrom: person,
          workflowStage: { select: { name: true, approvalMode: true } },
          instance: { include: { workflowDefinition: { select: { code: true, name: true, version: true } }, project: { select: { id: true, code: true, name: true } }, startedBy: person } },
        },
        orderBy: q.orderBy,
        skip: q.skip,
        take: q.take,
      }),
      prisma.workflowTask.count({ where }),
    ]);
    const data = await Promise.all(
      rows.map(async (t) => {
        const s = await subjectOrNull(t.instance.entityType, t.instance.entityId);
        return {
          id: t.id,
          sequence: t.sequence,
          levelName: t.workflowStage.name,
          approvalMode: t.workflowStage.approvalMode,
          dueAt: t.dueAt,
          overdue: !!t.dueAt && t.dueAt < new Date(),
          createdAt: t.createdAt,
          delegatedFrom: t.delegatedFrom,
          instanceId: t.instanceId,
          entityType: t.instance.entityType,
          entityLabel: ADAPTERS[t.instance.entityType as EntityType]?.label ?? t.instance.entityType,
          subject: s ? { title: s.title, subtitle: s.subtitle, link: s.link, status: s.status } : null,
          workflow: t.instance.workflowDefinition,
          project: t.instance.project,
          startedBy: t.instance.startedBy,
          startedAt: t.instance.startedAt,
        };
      }),
    );
    return { data, meta: pageMeta(q, total) };
  },

  pendingCount(actor: AuthUser) {
    return prisma.workflowTask.count({ where: { assigneeId: actor.id, status: "PENDING", instance: { status: OPEN } } });
  },

  /** Monitoring list (workflow:view): instances in projects the user can see. */
  async list(params: URLSearchParams, actor: AuthUser) {
    const q = parseListQuery(params, { sortable: ["startedAt", "completedAt", "status"] as const, defaultSort: { startedAt: "desc" } });
    const and: Prisma.WorkflowInstanceWhereInput[] = [{ project: projectAccessWhere(actor) }];
    for (const key of ["status", "projectId", "entityType", "entityId"] as const) {
      const v = params.get(key);
      if (v) and.push({ [key]: v });
    }
    if (params.get("overdue") === "true") and.push({ status: OPEN, tasks: { some: { status: "PENDING", dueAt: { lt: new Date() } } } });
    if (params.get("mine") === "true") and.push({ startedById: actor.id });
    const where = { AND: and };
    const [rows, total] = await prisma.$transaction([
      prisma.workflowInstance.findMany({ where, include: instanceInclude, orderBy: q.orderBy, skip: q.skip, take: q.take }),
      prisma.workflowInstance.count({ where }),
    ]);
    return { data: await Promise.all(rows.map((r) => instanceDto(r))), meta: pageMeta(q, total) };
  },

  /** One instance with its level timeline. Visible to workflow viewers, the submitter and the assignees. */
  async get(id: string, actor: AuthUser) {
    const i = await loadInstance(prisma, id);
    const involved = i.startedById === actor.id || i.tasks.some((t) => t.assigneeId === actor.id || t.delegatedFromId === actor.id);
    if (!involved) {
      assertPermission(actor, "workflow:view");
      await assertProjectAccess(prisma, actor, i.projectId);
    }
    const levels = await levelsOf(prisma, i.workflowDefinition.id);
    return {
      ...(await instanceDto(i)),
      levels: levels.map((l) => ({
        sequence: l.sequence,
        name: l.name,
        approvalMode: l.approvalMode,
        slaHours: l.slaHours,
        conditionText: l.conditionJson ? describeCondition(l.conditionJson as Condition) : null,
      })),
      can: {
        withdraw: i.status === OPEN && (i.startedById === actor.id || hasPermission(actor, "workflow:configure")),
      },
    };
  },

  /** Workflow history of one record, for its detail page (needs the record's view permission). */
  async forEntity(entityType: string, entityId: string, actor: AuthUser) {
    const adapter = adapterFor(entityType);
    const s = await adapter.load(prisma, entityId);
    await assertProjectAccess(prisma, actor, s.projectId);
    if (!hasPermission(actor, adapter.viewPermission, s.scope)) throw forbidden(`Missing permission ${adapter.viewPermission}`);
    const rows = await prisma.workflowInstance.findMany({ where: { entityType, entityId }, include: instanceInclude, orderBy: { startedAt: "desc" } });
    const def = await resolveDefinition(prisma, adapter.category, { lifecycleStageId: s.lifecycleStageId, documentCategoryId: s.documentCategoryId });
    return {
      governedBy: def ? { id: def.id, code: def.code, name: def.name, version: def.version, levels: def.stages.length } : null,
      canSubmit: hasPermission(actor, adapter.submitPermission, s.scope) && !(await adapter.blocker(prisma, s)) && !rows.some((r) => r.status === OPEN),
      blocker: await adapter.blocker(prisma, s),
      instances: await Promise.all(
        rows.map(async (r) => ({
          ...(await instanceDto(r, s)),
          can: { withdraw: r.status === OPEN && (r.startedById === actor.id || hasPermission(actor, "workflow:configure")) },
        })),
      ),
    };
  },
};
