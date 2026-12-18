import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, invalidState, notFound } from "@/server/http/errors";
import { assertPermission, assertProjectAccess } from "@/server/rbac/authorize";
import type { PermissionCode } from "@/server/rbac/permissions";
import { DEPENDENCY_TYPES, RISK_CATEGORIES, riskLevel } from "@/server/domain/constants";
import { daysBetween, dayOf } from "@/server/domain/dates";
import { statusContext } from "@/server/modules/documents/document-stats";
import { toDto } from "./register.engine";
import { REGISTERS } from "./register.definitions";
import { workflowRuntime } from "@/server/modules/workflows/workflow-runtime.service";
import { submitSchema } from "@/server/modules/workflows/workflow.schema";
import { scheduleProgress } from "./schedule-math";

/**
 * Register views and actions that are more than CRUD: task dependencies
 * (network diagram), Gantt data with baseline variance, schedule baselines,
 * cost summary, risk matrix, issue escalation and change-request submission.
 */

const Decimal = Prisma.Decimal;
type Dec = Prisma.Decimal;
const ZERO = new Decimal(0);

async function guard(projectId: string, actor: AuthUser, code: PermissionCode, write = false) {
  assertPermission(actor, code);
  await assertProjectAccess(prisma, actor, projectId);
  if (write) {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { status: true } });
    if (p.status === "ARCHIVED") throw invalidState("The project is archived; its registers are read-only");
  }
}

const day = (d: Date | null) => (d ? dayOf(d) : null);

export const dependencySchema = z.object({
  predecessorId: z.string().uuid(),
  type: z.enum(DEPENDENCY_TYPES).default("FS"),
  lagDays: z.coerce.number().int().min(-365).max(365).default(0),
});

export const baselineSchema = z.object({ name: z.string().trim().min(2).max(150).optional() });

export const controls = {
  // -------------------------------------------------------------- dependencies

  async dependencies(projectId: string, taskId: string, actor: AuthUser) {
    await guard(projectId, actor, "schedule:view");
    const task = await prisma.projectTask.findFirst({ where: { id: taskId, projectId, deletedAt: null } });
    if (!task) throw notFound("WBS task");
    const brief = { select: { id: true, wbsCode: true, name: true } } as const;
    const [predecessors, successors] = await Promise.all([
      prisma.taskDependency.findMany({ where: { successorId: taskId }, include: { predecessor: brief } }),
      prisma.taskDependency.findMany({ where: { predecessorId: taskId }, include: { successor: brief } }),
    ]);
    return { predecessors, successors };
  },

  /**
   * Adds "predecessor → this task". Rejected when it would close a loop, i.e.
   * when the predecessor is already reachable from this task.
   */
  async addDependency(projectId: string, taskId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "schedule:edit", true);
    const input = dependencySchema.parse(body);
    if (input.predecessorId === taskId) throw badRequest("A task cannot depend on itself");
    return prisma.$transaction(async (tx) => {
      const found = await tx.projectTask.count({ where: { id: { in: [taskId, input.predecessorId] }, projectId, deletedAt: null } });
      if (found !== 2) throw badRequest("Both tasks must exist in this project");

      const edges = await tx.taskDependency.findMany({
        where: { successor: { projectId } },
        select: { predecessorId: true, successorId: true },
      });
      const next = new Map<string, string[]>();
      for (const e of edges) next.set(e.predecessorId, [...(next.get(e.predecessorId) ?? []), e.successorId]);
      const seen = new Set<string>();
      const stack = [taskId];
      while (stack.length) {
        const n = stack.pop()!;
        if (n === input.predecessorId) throw badRequest("This dependency would create a loop in the network diagram");
        if (seen.has(n)) continue;
        seen.add(n);
        stack.push(...(next.get(n) ?? []));
      }

      const dep = await tx.taskDependency.create({
        data: { predecessorId: input.predecessorId, successorId: taskId, type: input.type, lagDays: input.lagDays, createdById: actor.id },
      });
      await audit({ action: "CREATE", entityType: "TaskDependency", entityId: dep.id, projectId, after: dep }, meta, tx);
      return dep;
    });
  },

  async removeDependency(projectId: string, depId: string, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "schedule:edit", true);
    await prisma.$transaction(async (tx) => {
      const dep = await tx.taskDependency.findFirst({ where: { id: depId, successor: { projectId } } });
      if (!dep) throw notFound("Dependency");
      await tx.taskDependency.delete({ where: { id: depId } });
      await audit({ action: "DELETE", entityType: "TaskDependency", entityId: depId, projectId, before: dep }, meta, tx);
    });
  },

  // ---------------------------------------------------------------- schedule

  /** Everything the Gantt chart needs, with variance against the baseline in days (+ = late). */
  async gantt(projectId: string, actor: AuthUser) {
    await guard(projectId, actor, "schedule:view");
    const { today } = await statusContext();
    const [taskRows, deps, milestoneRows, baseline, project] = await Promise.all([
      prisma.projectTask.findMany({ where: { projectId, deletedAt: null }, include: { owner: { select: { id: true, fullName: true } } } }),
      prisma.taskDependency.findMany({ where: { successor: { projectId, deletedAt: null }, predecessor: { deletedAt: null } } }),
      prisma.projectMilestone.findMany({ where: { projectId, deletedAt: null }, orderBy: { plannedDate: "asc" } }),
      prisma.scheduleBaseline.findFirst({
        where: { projectId },
        orderBy: { versionNo: "desc" },
        select: { id: true, versionNo: true, name: true, approvedAt: true, approvedBy: { select: { fullName: true } } },
      }),
      prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { plannedStart: true, plannedEnd: true } }),
    ]);

    const taskDef = REGISTERS.tasks!;
    const arranged = taskDef.arrange!(taskRows as never);
    const variance = (planned: Date | null, base: Date | null) => (planned && base ? daysBetween(dayOf(base), dayOf(planned)) : null);
    const tasks = arranged.map((r) => {
      const t = r as unknown as (typeof taskRows)[number] & { depth: number };
      return {
        ...toDto(taskDef, r),
        startVarianceDays: variance(t.plannedStart, t.baselineStart),
        endVarianceDays: variance(t.plannedEnd, t.baselineEnd),
        // Not finished and planned end already passed.
        late: t.status !== "COMPLETED" && t.status !== "CANCELLED" && !!t.plannedEnd && dayOf(t.plannedEnd) < today,
      };
    });
    const milestones = milestoneRows.map((m) => ({
      id: m.id,
      name: m.name,
      status: m.status,
      plannedDate: day(m.plannedDate),
      baselineDate: day(m.baselineDate),
      actualDate: day(m.actualDate),
      varianceDays: variance(m.plannedDate, m.baselineDate),
      late: m.status === "PLANNED" && dayOf(m.plannedDate) < today,
    }));

    const dates = [
      ...taskRows.flatMap((t) => [t.plannedStart, t.plannedEnd, t.baselineStart, t.baselineEnd, t.actualStart, t.actualEnd]),
      ...milestoneRows.flatMap((m) => [m.plannedDate, m.baselineDate, m.actualDate]),
      project.plannedStart,
      project.plannedEnd,
    ]
      .filter((x): x is Date => !!x)
      .map(dayOf)
      .sort();

    return {
      asOf: today,
      range: { start: dates[0] ?? null, end: dates[dates.length - 1] ?? null },
      summary: {
        ...scheduleProgress(taskRows, today),
        lateTasks: tasks.filter((t) => t.late).length,
        lateMilestones: milestones.filter((m) => m.late).length,
        slippedTasks: tasks.filter((t) => (t.endVarianceDays ?? 0) > 0).length,
      },
      baseline,
      tasks,
      dependencies: deps.map((x) => ({ id: x.id, predecessorId: x.predecessorId, successorId: x.successorId, type: x.type, lagDays: x.lagDays })),
      milestones,
    };
  },

  async baselines(projectId: string, actor: AuthUser) {
    await guard(projectId, actor, "schedule:view");
    const rows = await prisma.scheduleBaseline.findMany({
      where: { projectId },
      orderBy: { versionNo: "desc" },
      include: { approvedBy: { select: { id: true, fullName: true } } },
    });
    return rows.map(({ snapshotJson, ...b }) => {
      const s = snapshotJson as { tasks?: unknown[]; milestones?: unknown[] };
      return { ...b, taskCount: s.tasks?.length ?? 0, milestoneCount: s.milestones?.length ?? 0 };
    });
  },

  /**
   * Freezes the current plan: stores a JSON snapshot and copies planned dates
   * into the baseline columns of every task and milestone, so variance is
   * measured against it from now on.
   */
  async createBaseline(projectId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "schedule:submit", true);
    const input = baselineSchema.parse(body ?? {});
    return prisma.$transaction(async (tx) => {
      const [taskRows, milestoneRows, last] = await Promise.all([
        tx.projectTask.findMany({ where: { projectId, deletedAt: null } }),
        tx.projectMilestone.findMany({ where: { projectId, deletedAt: null } }),
        tx.scheduleBaseline.findFirst({ where: { projectId }, orderBy: { versionNo: "desc" }, select: { versionNo: true } }),
      ]);
      if (!taskRows.length && !milestoneRows.length) throw invalidState("Add WBS tasks or milestones before setting a baseline");
      const unplanned = taskRows.filter((t) => !t.plannedStart || !t.plannedEnd).length;
      const versionNo = (last?.versionNo ?? 0) + 1;
      const snapshot = {
        tasks: taskRows.map((t) => ({ id: t.id, wbsCode: t.wbsCode, name: t.name, plannedStart: day(t.plannedStart), plannedEnd: day(t.plannedEnd), weight: Number(t.weight) })),
        milestones: milestoneRows.map((m) => ({ id: m.id, name: m.name, plannedDate: day(m.plannedDate) })),
      };
      const baseline = await tx.scheduleBaseline.create({
        data: {
          projectId,
          versionNo,
          name: input.name ?? `Baseline v${versionNo}`,
          snapshotJson: snapshot,
          approvedById: actor.id,
          approvedAt: new Date(),
          createdById: actor.id,
        },
      });
      for (const t of taskRows) {
        await tx.projectTask.update({ where: { id: t.id }, data: { baselineStart: t.plannedStart, baselineEnd: t.plannedEnd } });
      }
      for (const m of milestoneRows) {
        await tx.projectMilestone.update({ where: { id: m.id }, data: { baselineDate: m.plannedDate } });
      }
      await audit(
        { action: "CREATE", entityType: "ScheduleBaseline", entityId: baseline.id, projectId, after: { versionNo, name: baseline.name, tasks: taskRows.length, milestones: milestoneRows.length } },
        meta,
        tx,
      );
      return { id: baseline.id, versionNo, name: baseline.name, taskCount: taskRows.length, milestoneCount: milestoneRows.length, unplannedTasks: unplanned };
    });
  },

  // -------------------------------------------------------------------- cost

  /**
   * Budget vs actual. Per line: estimate, budget, actual (non-void costs),
   * remaining = budget − actual, forecast at completion = forecast if set,
   * else the larger of budget and actual; variance = budget − forecast
   * (negative = expected overrun). Amounts are decimal strings.
   */
  async costSummary(projectId: string, actor: AuthUser) {
    await guard(projectId, actor, "budget:view");
    const [project, lines, costRows] = await Promise.all([
      prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { budgetAmount: true, currency: true } }),
      prisma.projectBudget.findMany({ where: { projectId, deletedAt: null }, orderBy: [{ costCategory: "asc" }, { lineItem: "asc" }] }),
      prisma.projectCost.findMany({ where: { projectId, deletedAt: null, status: { not: "VOID" } }, select: { budgetId: true, amount: true, costDate: true } }),
    ]);

    const actualByLine = new Map<string | null, Dec>();
    const byMonth = new Map<string, Dec>();
    for (const c of costRows) {
      actualByLine.set(c.budgetId, (actualByLine.get(c.budgetId) ?? ZERO).add(c.amount));
      const m = dayOf(c.costDate).slice(0, 7);
      byMonth.set(m, (byMonth.get(m) ?? ZERO).add(c.amount));
    }

    const t = { estimate: ZERO, budget: ZERO, approvedBudget: ZERO, actual: ZERO, forecast: ZERO };
    const byCategory = new Map<string, { budget: Dec; actual: Dec; forecast: Dec }>();
    const rows = lines.map((l) => {
      const actual = actualByLine.get(l.id) ?? ZERO;
      const forecast = l.forecastAmount.gt(0) ? l.forecastAmount : Decimal.max(l.budgetAmount, actual);
      t.estimate = t.estimate.add(l.estimateAmount);
      t.budget = t.budget.add(l.budgetAmount);
      if (l.status === "APPROVED") t.approvedBudget = t.approvedBudget.add(l.budgetAmount);
      t.actual = t.actual.add(actual);
      t.forecast = t.forecast.add(forecast);
      const c = byCategory.get(l.costCategory) ?? { budget: ZERO, actual: ZERO, forecast: ZERO };
      byCategory.set(l.costCategory, { budget: c.budget.add(l.budgetAmount), actual: c.actual.add(actual), forecast: c.forecast.add(forecast) });
      return {
        id: l.id,
        costCategory: l.costCategory,
        lineItem: l.lineItem,
        status: l.status,
        estimate: l.estimateAmount.toString(),
        budget: l.budgetAmount.toString(),
        actual: actual.toString(),
        remaining: l.budgetAmount.sub(actual).toString(),
        forecast: forecast.toString(),
        variance: l.budgetAmount.sub(forecast).toString(),
        usedPct: l.budgetAmount.gt(0) ? Number(actual.div(l.budgetAmount).mul(100).toFixed(1)) : null,
      };
    });
    const unallocated = actualByLine.get(null) ?? ZERO;
    t.actual = t.actual.add(unallocated);
    t.forecast = t.forecast.add(unallocated);

    let running = ZERO;
    const monthly = [...byMonth.keys()].sort().map((month) => {
      const amount = byMonth.get(month)!;
      running = running.add(amount);
      return { month, actual: amount.toString(), cumulative: running.toString() };
    });

    return {
      currency: project.currency,
      envelope: project.budgetAmount.toString(),
      totals: {
        estimate: t.estimate.toString(),
        budget: t.budget.toString(),
        approvedBudget: t.approvedBudget.toString(),
        actual: t.actual.toString(),
        unallocatedActual: unallocated.toString(),
        remaining: t.budget.sub(t.actual).toString(),
        forecast: t.forecast.toString(),
        variance: t.budget.sub(t.forecast).toString(),
        unallocatedEnvelope: project.budgetAmount.sub(t.budget).toString(),
        usedPct: t.budget.gt(0) ? Number(t.actual.div(t.budget).mul(100).toFixed(1)) : null,
      },
      lines: rows,
      byCategory: [...byCategory].map(([category, v]) => ({ category, budget: v.budget.toString(), actual: v.actual.toString(), forecast: v.forecast.toString() })),
      monthly,
    };
  },

  // -------------------------------------------------------------------- risk

  /** 5×5 probability × impact grid of risks that are not closed. */
  async riskMatrix(projectId: string, actor: AuthUser) {
    await guard(projectId, actor, "risk:view");
    const rows = await prisma.projectRisk.findMany({
      where: { projectId, deletedAt: null },
      select: { id: true, code: true, title: true, probability: true, impact: true, score: true, level: true, status: true, category: true, owner: { select: { fullName: true } } },
      orderBy: { score: "desc" },
    });
    const open = rows.filter((r) => r.status !== "CLOSED");
    const cells = [];
    for (let p = 5; p >= 1; p--) {
      for (let i = 1; i <= 5; i++) {
        const here = open.filter((r) => r.probability === p && r.impact === i);
        cells.push({ probability: p, impact: i, score: p * i, level: riskLevel(p * i), count: here.length, risks: here.map((r) => ({ id: r.id, code: r.code, title: r.title })) });
      }
    }
    const count = <K extends string>(keys: readonly K[], pick: (r: (typeof open)[number]) => string) =>
      keys.map((k) => ({ key: k, count: open.filter((r) => pick(r) === k).length }));
    return {
      total: rows.length,
      open: open.length,
      closed: rows.length - open.length,
      cells,
      byLevel: count(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const, (r) => r.level),
      byCategory: count(RISK_CATEGORIES, (r) => r.category).filter((c) => c.count > 0),
      top: open.slice(0, 5),
    };
  },

  // ---------------------------------------------------------------- tracking

  /**
   * Raises an issue one escalation level. Notifying the owner's manager and
   * the sponsor is added by the notification engine (phase 4).
   */
  async escalateIssue(projectId: string, issueId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "tracking:edit", true);
    const { comment } = z.object({ comment: z.string().trim().max(2000).optional() }).parse(body ?? {});
    return prisma.$transaction(async (tx) => {
      const before = await tx.projectIssue.findFirst({ where: { id: issueId, projectId, deletedAt: null } });
      if (!before) throw notFound("Issue");
      if (before.status === "RESOLVED" || before.status === "CLOSED") throw invalidState("Resolved or closed issues cannot be escalated");
      const after = await tx.projectIssue.update({
        where: { id: issueId },
        data: { status: "ESCALATED", escalationLevel: { increment: 1 }, escalatedAt: new Date(), updatedById: actor.id },
        include: { owner: { select: { id: true, fullName: true } }, raisedBy: { select: { id: true, fullName: true } } },
      });
      await audit({ action: "UPDATE", entityType: "ProjectIssue", entityId: issueId, projectId, before, after: { ...after, escalationComment: comment } }, meta, tx);
      return toDto(REGISTERS.issues!, after as never);
    });
  },

  /** Starts the CHANGE_REQUEST workflow when one is active; otherwise DRAFT → SUBMITTED for a manual decision. */
  async submitChangeRequest(projectId: string, crId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "tracking:submit", true);
    const { comment } = submitSchema.parse(body ?? {});
    if (!(await prisma.changeRequest.count({ where: { id: crId, projectId, deletedAt: null } }))) throw notFound("Change request");
    const started = await workflowRuntime.start("CHANGE_REQUEST", crId, comment, actor, meta);
    if (started) {
      return prisma.changeRequest.findUniqueOrThrow({
        where: { id: crId },
        include: { requestedBy: { select: { id: true, fullName: true } }, decidedBy: { select: { id: true, fullName: true } } },
      });
    }
    return prisma.$transaction(async (tx) => {
      const before = await tx.changeRequest.findFirst({ where: { id: crId, projectId, deletedAt: null } });
      if (!before) throw notFound("Change request");
      if (before.status !== "DRAFT") throw invalidState("Only a draft change request can be submitted");
      const after = await tx.changeRequest.update({
        where: { id: crId },
        data: { status: "SUBMITTED", updatedById: actor.id },
        include: { requestedBy: { select: { id: true, fullName: true } }, decidedBy: { select: { id: true, fullName: true } } },
      });
      await audit({ action: "SUBMIT", entityType: "ChangeRequest", entityId: crId, projectId, before, after }, meta, tx);
      return after;
    });
  },

  /** Starts the BUDGET workflow when one is active; otherwise DRAFT/REJECTED → SUBMITTED for a manual decision. */
  async submitBudget(projectId: string, budgetId: string, body: unknown, actor: AuthUser, meta: RequestMeta) {
    await guard(projectId, actor, "budget:submit", true);
    const { comment } = submitSchema.parse(body ?? {});
    const before = await prisma.projectBudget.findFirst({ where: { id: budgetId, projectId, deletedAt: null } });
    if (!before) throw notFound("Budget line");
    const started = await workflowRuntime.start("BUDGET", budgetId, comment, actor, meta);
    if (!started) {
      if (before.status !== "DRAFT" && before.status !== "REJECTED") throw invalidState("Only a draft or rejected budget line can be submitted");
      await prisma.$transaction(async (tx) => {
        await tx.projectBudget.update({ where: { id: budgetId }, data: { status: "SUBMITTED", updatedById: actor.id } });
        await audit({ action: "SUBMIT", entityType: "ProjectBudget", entityId: budgetId, projectId, before: { status: before.status }, after: { status: "SUBMITTED", comment } }, meta, tx);
      });
    }
    return prisma.projectBudget.findUniqueOrThrow({ where: { id: budgetId }, include: { approvedBy: { select: { id: true, fullName: true } } } });
  },
};
