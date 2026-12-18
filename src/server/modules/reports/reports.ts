import "server-only";
import { Prisma } from "@prisma/client";
import type { AuthUser } from "@/server/auth/session";
import { prisma } from "@/server/db/prisma";
import { DOCUMENT_STATUSES } from "@/server/domain/constants";
import { dayOf, daysBetween } from "@/server/domain/dates";
import { badRequest, notFound } from "@/server/http/errors";
import { csvParam } from "@/server/http/pagination";
import { getConfigString } from "@/server/modules/config/config.service";
import { statusContext } from "@/server/modules/documents/document-stats";
import { loadPortfolio, parseFilters, percent, projectWhere, shownStatus, type ReportFilters } from "./portfolio";

/**
 * Tabular reports. Every report returns the same shape, so the page, the CSV
 * and the Excel export share one code path.
 */

export type ColumnType = "text" | "number" | "money" | "percent" | "date" | "datetime" | "bool";
export type ReportColumn = { key: string; label: string; type: ColumnType };
export type ReportRow = Record<string, string | number | boolean | null> & { _projectId?: string | null; _link?: string | null };
export type Report = {
  name: string;
  title: string;
  description: string;
  generatedAt: string;
  filters: Record<string, unknown>;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** True when more rows matched than MAX_ROWS. */
  truncated: boolean;
  summary?: Record<string, number | string | null>;
};

export const MAX_ROWS = 10_000;

const col = (key: string, label: string, type: ColumnType = "text"): ReportColumn => ({ key, label, type });
const ids = (list: string[]) => Prisma.join(list.map((id) => Prisma.sql`${id}::uuid`));

type Ctx = { actor: AuthUser; params: URLSearchParams; filters: ReportFilters };
type Built = Omit<Report, "name" | "title" | "description" | "generatedAt" | "filters">;

function dateRange(params: URLSearchParams, defaultDays: number, today: string) {
  const check = (k: string) => {
    const v = params.get(k);
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`Query parameter "${k}" must be YYYY-MM-DD`, { field: k });
    return v || null;
  };
  const to = check("to") ?? today;
  const from = check("from") ?? dayOf(new Date(Date.parse(`${to}T00:00:00Z`) - defaultDays * 86_400_000));
  if (from > to) throw badRequest('"from" must not be after "to"', { field: "from" });
  return { from, to };
}

// ---------------------------------------------------------------- project summary

async function projectSummary({ actor, filters }: Ctx): Promise<Built> {
  const { projects } = await loadPortfolio(actor, filters);
  const rows: ReportRow[] = projects.map((p) => ({
    _projectId: p.id,
    _link: `/projects/${p.id}`,
    code: p.code,
    name: p.name,
    department: p.department,
    category: p.category,
    manager: p.manager,
    status: p.status,
    health: p.health,
    priority: p.priority,
    plannedStart: p.plannedStart,
    plannedEnd: p.plannedEnd,
    completionPct: p.completionPct,
    requiredDocs: p.docs.required,
    approvedDocs: p.docs.approvedRequired,
    overdueDocs: p.docs.overdue,
    pendingApprovals: p.pendingApprovals,
    currency: p.currency,
    budget: p.budget.toString(),
    actual: p.actual.toString(),
    usedPct: p.budget.gt(0) ? Number(p.actual.div(p.budget).mul(100).toFixed(1)) : null,
    highRisks: p.highRisks,
    openIssues: p.openIssues,
    delayed: p.delayed,
    delayReasons: p.delayReasons.join("; ") || null,
  }));
  return {
    columns: [
      col("code", "Code"),
      col("name", "Project"),
      col("department", "Department"),
      col("category", "Category"),
      col("manager", "Project manager"),
      col("status", "Status"),
      col("health", "Health"),
      col("priority", "Priority"),
      col("plannedStart", "Planned start", "date"),
      col("plannedEnd", "Planned end", "date"),
      col("completionPct", "Document completion", "percent"),
      col("requiredDocs", "Required docs", "number"),
      col("approvedDocs", "Approved", "number"),
      col("overdueDocs", "Overdue", "number"),
      col("pendingApprovals", "Pending approvals", "number"),
      col("currency", "Currency"),
      col("budget", "Budget", "money"),
      col("actual", "Actual cost", "money"),
      col("usedPct", "Budget used", "percent"),
      col("highRisks", "High/critical risks", "number"),
      col("openIssues", "Open issues", "number"),
      col("delayed", "Delayed", "bool"),
      col("delayReasons", "Why delayed"),
    ],
    rows,
    truncated: false,
    summary: {
      projects: rows.length,
      delayed: projects.filter((p) => p.delayed).length,
      overdueDocs: projects.reduce((s, p) => s + p.docs.overdue, 0),
    },
  };
}

// --------------------------------------------------------------- document status

async function documentStatus({ actor, params, filters }: Ctx): Promise<Built> {
  const { today } = await statusContext();
  const statuses = csvParam(params, "docStatus");
  if (statuses?.some((s) => !(DOCUMENT_STATUSES as readonly string[]).includes(s))) throw badRequest("Unknown document status", { field: "docStatus" });
  const stageCode = params.get("stage");
  const categoryId = params.get("documentCategoryId");
  if (categoryId && !/^[0-9a-f-]{36}$/i.test(categoryId)) throw badRequest('"documentCategoryId" must be a UUID');

  const where: Prisma.ProjectDocumentWhereInput = { deletedAt: null, project: projectWhere(actor, filters) };
  const and: Prisma.ProjectDocumentWhereInput[] = [];
  if (stageCode) and.push({ projectStage: { lifecycleStage: { code: stageCode } } });
  if (categoryId) and.push({ documentCategoryId: categoryId });
  if (statuses) {
    // OVERDUE is derived from the due date, so it is filtered on the date too.
    const todayDate = new Date(`${today}T00:00:00Z`);
    const or: Prisma.ProjectDocumentWhereInput[] = [];
    const stored = statuses.filter((s) => s !== "OVERDUE");
    const openish = ["APPROVED", "ARCHIVED", "SUBMITTED", "UNDER_REVIEW"];
    for (const s of stored) {
      if (openish.includes(s)) or.push({ status: s });
      else or.push({ status: s, OR: [{ dueDate: null }, { dueDate: { gte: todayDate } }] });
    }
    if (statuses.includes("OVERDUE")) or.push({ status: { notIn: openish }, dueDate: { lt: todayDate } });
    and.push({ OR: or });
  }
  if (and.length) where.AND = and;

  const [total, docs] = await Promise.all([
    prisma.projectDocument.count({ where }),
    prisma.projectDocument.findMany({
      where,
      take: MAX_ROWS,
      orderBy: [{ project: { code: "asc" } }, { projectStage: { lifecycleStage: { sequence: "asc" } } }, { documentNumber: "asc" }],
      // Scalars only: with up to MAX_ROWS rows, Prisma's nested relation selects
      // cost ~4× the SQL itself. The names come from small lookups below.
      select: {
        id: true,
        documentNumber: true,
        name: true,
        status: true,
        isRequired: true,
        dueDate: true,
        currentVersionNo: true,
        submittedAt: true,
        approvedAt: true,
        projectId: true,
        projectStageId: true,
        documentCategoryId: true,
        ownerId: true,
        departmentId: true,
        approvedById: true,
      },
    }),
  ]);
  const ids = <K extends keyof (typeof docs)[number]>(k: K) => [...new Set(docs.map((d) => d[k]).filter((v): v is NonNullable<typeof v> => v != null))] as string[];
  const [projects, stages, categories, users, departments] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: ids("projectId") } }, select: { id: true, code: true } }),
    prisma.projectStage.findMany({ where: { id: { in: ids("projectStageId") } }, select: { id: true, lifecycleStage: { select: { name: true } } } }),
    prisma.documentCategory.findMany({ where: { id: { in: ids("documentCategoryId") } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: [...new Set([...ids("ownerId"), ...ids("approvedById")])] } }, select: { id: true, fullName: true } }),
    prisma.department.findMany({ where: { id: { in: ids("departmentId") } }, select: { id: true, name: true } }),
  ]);
  const projectCode = new Map(projects.map((p) => [p.id, p.code]));
  const stageName = new Map(stages.map((st) => [st.id, st.lifecycleStage.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const userName = new Map(users.map((u) => [u.id, u.fullName]));
  const departmentName = new Map(departments.map((dp) => [dp.id, dp.name]));
  const nameOf = (m: Map<string, string>, id: string | null) => (id ? (m.get(id) ?? null) : null);
  const counts: Record<string, number> = {};
  const rows: ReportRow[] = docs.map((d) => {
    const due = d.dueDate ? dayOf(d.dueDate) : null;
    const status = shownStatus(d.status, !!due && due < today);
    counts[status] = (counts[status] ?? 0) + 1;
    return {
      _projectId: d.projectId,
      _link: `/documents/${d.id}`,
      project: projectCode.get(d.projectId) ?? "",
      stage: stageName.get(d.projectStageId) ?? "",
      category: categoryName.get(d.documentCategoryId) ?? "",
      number: d.documentNumber,
      name: d.name,
      required: d.isRequired,
      owner: nameOf(userName, d.ownerId),
      department: nameOf(departmentName, d.departmentId),
      status,
      dueDate: due,
      daysOverdue: status === "OVERDUE" && due ? daysBetween(due, today) : null,
      version: d.currentVersionNo,
      submittedAt: d.submittedAt?.toISOString() ?? null,
      approvedAt: d.approvedAt?.toISOString() ?? null,
      approvedBy: nameOf(userName, d.approvedById),
    };
  });
  return {
    columns: [
      col("project", "Project"),
      col("stage", "Stage"),
      col("category", "Category"),
      col("number", "Number"),
      col("name", "Document"),
      col("required", "Required", "bool"),
      col("owner", "Owner"),
      col("department", "Department"),
      col("status", "Status"),
      col("dueDate", "Due date", "date"),
      col("daysOverdue", "Days overdue", "number"),
      col("version", "Version", "number"),
      col("submittedAt", "Submitted", "datetime"),
      col("approvedAt", "Approved", "datetime"),
      col("approvedBy", "Approved by"),
    ],
    rows,
    truncated: total > rows.length,
    summary: { documents: total, ...counts },
  };
}

// ---------------------------------------------------------- workflow performance

async function workflowPerformance({ actor, params, filters }: Ctx): Promise<Built> {
  const tz = await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta");
  const { today } = await statusContext();
  const { from, to } = dateRange(params, 90, today);
  const projectIds = (await prisma.project.findMany({ where: projectWhere(actor, filters), select: { id: true } })).map((p) => p.id);
  if (!projectIds.length) return { columns: wfColumns, rows: [], truncated: false, summary: { from, to, decided: 0 } };
  const now = new Date();
  const rows = await prisma.$queryRaw<
    {
      workflow: string;
      workflow_code: string;
      sequence: number;
      level: string;
      sla_hours: number | null;
      decided: bigint;
      approved: bigint;
      rejected: bigint;
      revision: bigint;
      late: bigint;
      avg_hours: number | null;
      median_hours: number | null;
      max_hours: number | null;
      escalated: bigint;
      pending: bigint;
      overdue: bigint;
    }[]
  >`
    SELECT d.name AS workflow, d.code AS workflow_code, s.sequence, s.name AS level, s."slaHours" AS sla_hours,
           count(*) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi) AS decided,
           count(*) FILTER (WHERE t.status = 'APPROVED' AND t."actedAt" >= lo AND t."actedAt" < hi) AS approved,
           count(*) FILTER (WHERE t.status = 'REJECTED' AND t."actedAt" >= lo AND t."actedAt" < hi) AS rejected,
           count(*) FILTER (WHERE t.status = 'REVISION' AND t."actedAt" >= lo AND t."actedAt" < hi) AS revision,
           count(*) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi AND t."dueAt" IS NOT NULL AND t."actedAt" > t."dueAt") AS late,
           avg(extract(epoch FROM t."actedAt" - t."createdAt") / 3600) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi) AS avg_hours,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t."actedAt" - t."createdAt") / 3600) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi) AS median_hours,
           max(extract(epoch FROM t."actedAt" - t."createdAt") / 3600) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi) AS max_hours,
           count(*) FILTER (WHERE t."escalatedAt" >= lo AND t."escalatedAt" < hi) AS escalated,
           count(*) FILTER (WHERE t.status = 'PENDING') AS pending,
           count(*) FILTER (WHERE t.status = 'PENDING' AND t."dueAt" < ${now}) AS overdue
      FROM "WorkflowTasks" t
      JOIN "WorkflowInstances" i ON i.id = t."instanceId"
      JOIN "WorkflowStages" s ON s.id = t."workflowStageId"
      JOIN "WorkflowDefinitions" d ON d.id = s."workflowDefinitionId"
      CROSS JOIN LATERAL (SELECT (${from}::date)::timestamp AT TIME ZONE ${tz} AS lo, ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz} AS hi) r
     WHERE i."projectId" IN (${ids(projectIds)})
     GROUP BY d.name, d.code, s.sequence, s.name, s."slaHours"
    HAVING count(*) FILTER (WHERE t.status IN ('APPROVED','REJECTED','REVISION') AND t."actedAt" >= lo AND t."actedAt" < hi) > 0
        OR count(*) FILTER (WHERE t.status = 'PENDING') > 0
     ORDER BY d.code, s.sequence`;
  const r1 = (v: number | null) => (v == null ? null : Math.round(Number(v) * 10) / 10);
  const out: ReportRow[] = rows.map((r) => {
    const decided = Number(r.decided);
    const late = Number(r.late);
    return {
      workflow: r.workflow,
      code: r.workflow_code,
      level: `${r.sequence}. ${r.level}`,
      slaHours: r.sla_hours,
      decided,
      approved: Number(r.approved),
      rejected: Number(r.rejected),
      revision: Number(r.revision),
      onTimePct: decided ? percent(decided - late, decided) : null,
      late,
      medianHours: r1(r.median_hours),
      avgHours: r1(r.avg_hours),
      maxHours: r1(r.max_hours),
      escalated: Number(r.escalated),
      pending: Number(r.pending),
      overdue: Number(r.overdue),
    };
  });
  return {
    columns: wfColumns,
    rows: out,
    truncated: false,
    summary: { from, to, decided: out.reduce((s, r) => s + (r.decided as number), 0), late: out.reduce((s, r) => s + (r.late as number), 0), pending: out.reduce((s, r) => s + (r.pending as number), 0) },
  };
}

const wfColumns = [
  col("workflow", "Workflow"),
  col("code", "Code"),
  col("level", "Level"),
  col("slaHours", "SLA (hours)", "number"),
  col("decided", "Decided", "number"),
  col("approved", "Approved", "number"),
  col("rejected", "Rejected", "number"),
  col("revision", "Revision", "number"),
  col("onTimePct", "Within SLA", "percent"),
  col("late", "Late", "number"),
  col("medianHours", "Median hours", "number"),
  col("avgHours", "Average hours", "number"),
  col("maxHours", "Longest (hours)", "number"),
  col("escalated", "Escalated", "number"),
  col("pending", "Open now", "number"),
  col("overdue", "Overdue now", "number"),
];

// ------------------------------------------------------------------ overdue items

async function projectOverdue({ actor, filters }: Ctx): Promise<Built> {
  const { today } = await statusContext();
  const todayDate = new Date(`${today}T00:00:00Z`);
  const now = new Date();
  const project = projectWhere(actor, filters);
  const openProject: Prisma.ProjectWhereInput = { AND: [project, { status: { in: ["PLANNING", "ACTIVE", "ON_HOLD"] } }] };
  const [docs, tasks, milestones, wbs, issues] = await Promise.all([
    prisma.projectDocument.findMany({
      where: { deletedAt: null, project: openProject, dueDate: { lt: todayDate }, status: { notIn: ["APPROVED", "ARCHIVED", "SUBMITTED", "UNDER_REVIEW"] } },
      select: { id: true, documentNumber: true, name: true, dueDate: true, status: true, projectId: true, ownerId: true },
      take: MAX_ROWS,
    }),
    prisma.workflowTask.findMany({
      where: { status: "PENDING", dueAt: { lt: now }, instance: { project: openProject } },
      select: {
        id: true,
        dueAt: true,
        escalationLevel: true,
        assignee: { select: { fullName: true } },
        workflowStage: { select: { name: true } },
        instance: { select: { entityType: true, entityId: true, projectId: true } },
      },
      take: MAX_ROWS,
    }),
    prisma.projectMilestone.findMany({
      where: { deletedAt: null, project: openProject, plannedDate: { lt: todayDate }, status: { notIn: ["ACHIEVED", "CANCELLED"] } },
      select: { id: true, name: true, plannedDate: true, status: true, projectId: true, ownerId: true },
      take: MAX_ROWS,
    }),
    prisma.projectTask.findMany({
      where: { deletedAt: null, project: openProject, plannedEnd: { lt: todayDate }, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      select: { id: true, wbsCode: true, name: true, plannedEnd: true, status: true, progressPct: true, projectId: true, ownerId: true },
      take: MAX_ROWS,
    }),
    prisma.projectIssue.findMany({
      where: { deletedAt: null, project: openProject, dueDate: { lt: todayDate }, status: { in: ["OPEN", "IN_PROGRESS", "ESCALATED"] } },
      select: { id: true, code: true, title: true, dueDate: true, status: true, severity: true, projectId: true, ownerId: true },
      take: MAX_ROWS,
    }),
  ]);
  // Names via two small lookups: nested relation selects on thousands of rows
  // cost far more in Prisma than the SQL does.
  const projectIds = new Set<string>();
  const ownerIds = new Set<string>();
  for (const r of [...docs, ...milestones, ...wbs, ...issues]) {
    projectIds.add(r.projectId);
    if (r.ownerId) ownerIds.add(r.ownerId);
  }
  for (const t of tasks) if (t.instance.projectId) projectIds.add(t.instance.projectId);
  const [projectRows, ownerRows] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: [...projectIds] } }, select: { id: true, code: true } }),
    prisma.user.findMany({ where: { id: { in: [...ownerIds] } }, select: { id: true, fullName: true } }),
  ]);
  const codeOf = new Map(projectRows.map((p) => [p.id, p.code]));
  const ownerOf = new Map(ownerRows.map((u) => [u.id, u.fullName]));
  const code = (id: string | null) => (id ? (codeOf.get(id) ?? "") : "");
  const owner = (id: string | null) => (id ? (ownerOf.get(id) ?? null) : null);
  const days = (d: Date) => daysBetween(dayOf(d), today);
  const rows: ReportRow[] = [
    ...docs.map((d) => ({ _projectId: d.projectId, _link: `/documents/${d.id}`, type: "Document", project: code(d.projectId), item: `${d.documentNumber} · ${d.name}`, owner: owner(d.ownerId), status: d.status, due: dayOf(d.dueDate!), daysOverdue: days(d.dueDate!) })),
    ...tasks.map((t) => {
      const due = t.dueAt!;
      const overdueDays = Math.max(0, Math.floor((now.getTime() - due.getTime()) / 86_400_000));
      return {
        _projectId: t.instance.projectId,
        _link: "/workflows",
        type: "Approval",
        project: code(t.instance.projectId),
        item: `${t.workflowStage.name} · ${t.instance.entityType.toLowerCase().replace("_", " ")}`,
        owner: t.assignee.fullName,
        status: t.escalationLevel > 0 ? "ESCALATED" : "PENDING",
        due: due.toISOString(),
        daysOverdue: overdueDays,
      };
    }),
    ...milestones.map((m) => ({ _projectId: m.projectId, _link: `/projects/${m.projectId}?tab=schedule`, type: "Milestone", project: code(m.projectId), item: m.name, owner: owner(m.ownerId), status: m.status, due: dayOf(m.plannedDate), daysOverdue: days(m.plannedDate) })),
    ...wbs.map((t) => ({ _projectId: t.projectId, _link: `/projects/${t.projectId}?tab=scope`, type: "WBS task", project: code(t.projectId), item: `${t.wbsCode} ${t.name} (${Number(t.progressPct)}%)`, owner: owner(t.ownerId), status: t.status, due: dayOf(t.plannedEnd!), daysOverdue: days(t.plannedEnd!) })),
    ...issues.map((i) => ({ _projectId: i.projectId, _link: `/projects/${i.projectId}?tab=tracking`, type: "Issue", project: code(i.projectId), item: `${i.code} ${i.title} (${i.severity.toLowerCase()})`, owner: owner(i.ownerId), status: i.status, due: dayOf(i.dueDate!), daysOverdue: days(i.dueDate!) })),
  ].sort((a, b) => b.daysOverdue - a.daysOverdue || a.project.localeCompare(b.project));
  const byType: Record<string, number> = {};
  for (const r of rows) { const t = String(r.type); byType[t] = (byType[t] ?? 0) + 1; }
  return {
    columns: [col("type", "Type"), col("project", "Project"), col("item", "Item"), col("owner", "Owner / assignee"), col("status", "Status"), col("due", "Due", "date"), col("daysOverdue", "Days overdue", "number")],
    rows: rows.slice(0, MAX_ROWS),
    truncated: rows.length > MAX_ROWS,
    summary: { items: rows.length, ...byType },
  };
}

// ------------------------------------------------------------------------ registry

export const REPORTS = {
  "project-summary": { title: "Project summary", description: "One row per project: status, document completion, approvals, budget, risks, issues and delay.", build: projectSummary },
  "document-status": { title: "Document status", description: "Every document with its stage, owner, status (overdue derived from the due date), due date and approval.", build: documentStatus },
  "workflow-performance": { title: "Workflow performance", description: "Per workflow level: decisions, turnaround, SLA compliance and escalations in the period, plus open tasks now.", build: workflowPerformance },
  "project-overdue": { title: "Overdue items", description: "Overdue documents, approvals, milestones, WBS tasks and issues in open projects, longest overdue first.", build: projectOverdue },
} as const;

export type ReportName = keyof typeof REPORTS;

export const reportList = () => Object.entries(REPORTS).map(([name, r]) => ({ name, title: r.title, description: r.description }));

export async function runReport(name: string, actor: AuthUser, params: URLSearchParams): Promise<Report> {
  const def = (REPORTS as Record<string, (typeof REPORTS)[ReportName]>)[name];
  if (!def) throw notFound("Report");
  const filters = parseFilters(params);
  const built = await def.build({ actor, params, filters });
  const extra: Record<string, unknown> = {};
  for (const k of ["docStatus", "stage", "documentCategoryId", "from", "to"]) if (params.get(k)) extra[k] = params.get(k);
  return { name, title: def.title, description: def.description, generatedAt: new Date().toISOString(), filters: { ...filters, ...extra }, ...built };
}
