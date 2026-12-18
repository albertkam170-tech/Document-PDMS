import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AuthUser } from "@/server/auth/session";
import { prisma } from "@/server/db/prisma";
import { PROJECT_STATUSES } from "@/server/domain/constants";
import { dayOf, daysBetween } from "@/server/domain/dates";
import { badRequest } from "@/server/http/errors";
import { csvParam } from "@/server/http/pagination";
import { statusContext } from "@/server/modules/documents/document-stats";
import { projectAccessWhere } from "@/server/rbac/authorize";

/**
 * Portfolio facts shared by the executive dashboard and the reports. Every
 * figure is computed from live rows of the projects the user may see
 * (projectAccessWhere), narrowed by the report filters.
 */

const OPEN_PROJECT = ["PLANNING", "ACTIVE", "ON_HOLD"];
const DONE_DOC = ["APPROVED", "ARCHIVED"];
const IN_REVIEW_DOC = ["SUBMITTED", "UNDER_REVIEW"];
const OPEN_ISSUE = ["OPEN", "IN_PROGRESS", "ESCALATED"];

const uuid = z.string().uuid();

export type ReportFilters = {
  departmentId?: string;
  categoryId?: string;
  managerId?: string;
  projectId?: string;
  statuses?: string[];
};

/** Reads `departmentId, categoryId, managerId, projectId, status` from the query string. */
export function parseFilters(params: URLSearchParams): ReportFilters {
  const f: ReportFilters = {};
  for (const key of ["departmentId", "categoryId", "managerId", "projectId"] as const) {
    const v = params.get(key);
    if (!v) continue;
    if (!uuid.safeParse(v).success) throw badRequest(`Query parameter "${key}" must be a UUID`);
    f[key] = v;
  }
  const statuses = csvParam(params, "status");
  if (statuses) {
    const bad = statuses.filter((s) => !(PROJECT_STATUSES as readonly string[]).includes(s));
    if (bad.length) throw badRequest(`Unknown project status: ${bad.join(", ")}`);
    f.statuses = statuses;
  }
  return f;
}

export function projectWhere(actor: AuthUser, f: ReportFilters): Prisma.ProjectWhereInput {
  const and: Prisma.ProjectWhereInput[] = [projectAccessWhere(actor)];
  if (f.departmentId) and.push({ departmentId: f.departmentId });
  if (f.categoryId) and.push({ categoryId: f.categoryId });
  if (f.managerId) and.push({ managerId: f.managerId });
  if (f.projectId) and.push({ id: f.projectId });
  if (f.statuses) and.push({ status: { in: f.statuses } });
  return { AND: and };
}

export type DocCounts = {
  total: number;
  required: number;
  approved: number;
  /** Approved required documents: the completion numerator. */
  approvedRequired: number;
  inReview: number;
  overdue: number;
  revision: number;
  open: number;
};

const emptyDocs = (): DocCounts => ({ total: 0, required: 0, approved: 0, approvedRequired: 0, inReview: 0, overdue: 0, revision: 0, open: 0 });

export type PortfolioProject = {
  id: string;
  code: string;
  name: string;
  status: string;
  health: string;
  priority: string;
  department: string | null;
  category: string | null;
  manager: string | null;
  managerId: string | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  currency: string;
  budget: Prisma.Decimal;
  actual: Prisma.Decimal;
  docs: DocCounts;
  completionPct: number;
  overdueMilestones: number;
  overdueTasks: number;
  delayed: boolean;
  delayReasons: string[];
  openRisks: number;
  highRisks: number;
  openIssues: number;
  pendingApprovals: number;
  overdueApprovals: number;
};

export type StageDocs = { lifecycleStageId: string; code: string; name: string; sequence: number; byStatus: Record<string, number> } & DocCounts;

const pct = (done: number, total: number) => (total === 0 ? 0 : Math.round((done / total) * 1000) / 10);
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/** Adds one group of documents to the counters. */
function addDocs(c: DocCounts, g: { status: string; isRequired: boolean; overdue: boolean; count: number }) {
  c.total += g.count;
  if (g.isRequired) c.required += g.count;
  if (DONE_DOC.includes(g.status)) {
    c.approved += g.count;
    if (g.isRequired) c.approvedRequired += g.count;
  } else if (IN_REVIEW_DOC.includes(g.status)) c.inReview += g.count;
  else if (g.overdue) c.overdue += g.count;
  else if (g.status === "REVISION_REQUIRED" || g.status === "REJECTED") c.revision += g.count;
  else c.open += g.count;
}

/** The status a user sees: OVERDUE overrides open statuses past their due date. */
export const shownStatus = (status: string, overdue: boolean) => (overdue && !DONE_DOC.includes(status) && !IN_REVIEW_DOC.includes(status) ? "OVERDUE" : status);

export async function loadPortfolio(actor: AuthUser, filters: ReportFilters) {
  const { today } = await statusContext();
  const now = new Date();
  const rows = await prisma.project.findMany({
    where: projectWhere(actor, filters),
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      health: true,
      priority: true,
      plannedStart: true,
      plannedEnd: true,
      actualStart: true,
      actualEnd: true,
      currency: true,
      budgetAmount: true,
      managerId: true,
      department: { select: { name: true } },
      category: { select: { name: true } },
      manager: { select: { fullName: true } },
    },
  });
  const ids = rows.map((r) => r.id);
  const stages = await prisma.lifecycleStage.findMany({ where: { isActive: true }, orderBy: { sequence: "asc" }, select: { id: true, code: true, name: true, sequence: true } });
  if (!ids.length) return { today, projects: [] as PortfolioProject[], stages: stages.map((s) => ({ lifecycleStageId: s.id, ...s, byStatus: {}, ...emptyDocs() })) as StageDocs[] };

  const idList = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
  const [docGroups, lineSums, costSums, milestones, tasks, risks, issues, approvals] = await Promise.all([
    prisma.$queryRaw<{ projectId: string; lifecycleStageId: string; status: string; isRequired: boolean; overdue: boolean; count: bigint }[]>`
      SELECT d."projectId", ps."lifecycleStageId", d.status, d."isRequired",
             (d."dueDate" IS NOT NULL AND d."dueDate" < ${today}::date) AS overdue, count(*) AS count
        FROM "ProjectDocuments" d
        JOIN "ProjectStages" ps ON ps.id = d."projectStageId"
       WHERE d."deletedAt" IS NULL AND d."projectId" IN (${idList})
       GROUP BY 1, 2, 3, 4, 5`,
    prisma.projectBudget.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, deletedAt: null }, _sum: { budgetAmount: true } }),
    prisma.projectCost.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, deletedAt: null, status: { not: "VOID" } }, _sum: { amount: true } }),
    prisma.projectMilestone.groupBy({
      by: ["projectId"],
      where: { projectId: { in: ids }, deletedAt: null, plannedDate: { lt: new Date(`${today}T00:00:00Z`) }, status: { notIn: ["ACHIEVED", "CANCELLED"] } },
      _count: { _all: true },
    }),
    prisma.projectTask.groupBy({
      by: ["projectId"],
      where: { projectId: { in: ids }, deletedAt: null, plannedEnd: { lt: new Date(`${today}T00:00:00Z`) }, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      _count: { _all: true },
    }),
    prisma.projectRisk.groupBy({ by: ["projectId", "level"], where: { projectId: { in: ids }, deletedAt: null, status: { not: "CLOSED" } }, _count: { _all: true } }),
    prisma.projectIssue.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, deletedAt: null, status: { in: OPEN_ISSUE } }, _count: { _all: true } }),
    prisma.$queryRaw<{ projectId: string; pending: bigint; overdue: bigint }[]>`
      SELECT i."projectId", count(*) AS pending, count(*) FILTER (WHERE t."dueAt" < ${now}) AS overdue
        FROM "WorkflowTasks" t JOIN "WorkflowInstances" i ON i.id = t."instanceId"
       WHERE t.status = 'PENDING' AND i."projectId" IN (${idList})
       GROUP BY 1`,
  ]);

  const docsBy = new Map<string, DocCounts>();
  const stageMap = new Map<string, StageDocs>(stages.map((s) => [s.id, { lifecycleStageId: s.id, ...s, byStatus: {}, ...emptyDocs() }]));
  for (const g of docGroups) {
    const row = { status: g.status, isRequired: g.isRequired, overdue: g.overdue, count: n(g.count) };
    const c = docsBy.get(g.projectId) ?? emptyDocs();
    addDocs(c, row);
    docsBy.set(g.projectId, c);
    const s = stageMap.get(g.lifecycleStageId);
    if (s) {
      addDocs(s, row);
      const shown = shownStatus(g.status, g.overdue);
      s.byStatus[shown] = (s.byStatus[shown] ?? 0) + row.count;
    }
  }
  const lineBy = new Map(lineSums.map((l) => [l.projectId, l._sum.budgetAmount ?? new Prisma.Decimal(0)]));
  const costBy = new Map(costSums.map((c) => [c.projectId, c._sum.amount ?? new Prisma.Decimal(0)]));
  const msBy = new Map(milestones.map((m) => [m.projectId, m._count._all]));
  const taskBy = new Map(tasks.map((t) => [t.projectId, t._count._all]));
  const issueBy = new Map(issues.map((i) => [i.projectId, i._count._all]));
  const apprBy = new Map(approvals.map((a) => [a.projectId, { pending: n(a.pending), overdue: n(a.overdue) }]));
  const riskBy = new Map<string, { open: number; high: number }>();
  for (const r of risks) {
    const v = riskBy.get(r.projectId) ?? { open: 0, high: 0 };
    v.open += r._count._all;
    if (r.level === "HIGH" || r.level === "CRITICAL") v.high += r._count._all;
    riskBy.set(r.projectId, v);
  }

  const projects: PortfolioProject[] = rows.map((p) => {
    const docs = docsBy.get(p.id) ?? emptyDocs();
    const open = OPEN_PROJECT.includes(p.status);
    const plannedEnd = p.plannedEnd ? dayOf(p.plannedEnd) : null;
    const overdueMilestones = open ? (msBy.get(p.id) ?? 0) : 0;
    const overdueTasks = open ? (taskBy.get(p.id) ?? 0) : 0;
    const delayReasons: string[] = [];
    if (open && plannedEnd && plannedEnd < today) delayReasons.push(`Planned end ${plannedEnd} passed ${daysBetween(plannedEnd, today)} day(s) ago`);
    if (overdueMilestones) delayReasons.push(`${overdueMilestones} milestone(s) past their date`);
    if (overdueTasks) delayReasons.push(`${overdueTasks} WBS task(s) past their planned end`);
    // Envelope on the project, else the sum of its budget lines.
    const budget = p.budgetAmount.gt(0) ? p.budgetAmount : (lineBy.get(p.id) ?? new Prisma.Decimal(0));
    const risk = riskBy.get(p.id) ?? { open: 0, high: 0 };
    const appr = apprBy.get(p.id) ?? { pending: 0, overdue: 0 };
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      status: p.status,
      health: p.health,
      priority: p.priority,
      department: p.department?.name ?? null,
      category: p.category?.name ?? null,
      manager: p.manager?.fullName ?? null,
      managerId: p.managerId,
      plannedStart: p.plannedStart ? dayOf(p.plannedStart) : null,
      plannedEnd,
      actualStart: p.actualStart ? dayOf(p.actualStart) : null,
      actualEnd: p.actualEnd ? dayOf(p.actualEnd) : null,
      currency: p.currency,
      budget,
      actual: costBy.get(p.id) ?? new Prisma.Decimal(0),
      docs,
      completionPct: pct(docs.approvedRequired, docs.required),
      overdueMilestones,
      overdueTasks,
      delayed: delayReasons.length > 0,
      delayReasons,
      openRisks: risk.open,
      highRisks: risk.high,
      openIssues: issueBy.get(p.id) ?? 0,
      pendingApprovals: appr.pending,
      overdueApprovals: appr.overdue,
    };
  });

  const stageDocs = [...stageMap.values()];
  return { today, projects, stages: stageDocs };
}

export { pct as percent };
