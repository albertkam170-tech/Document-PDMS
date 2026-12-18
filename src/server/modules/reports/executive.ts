import "server-only";
import { Prisma } from "@prisma/client";
import type { AuthUser } from "@/server/auth/session";
import { prisma } from "@/server/db/prisma";
import { PROJECT_STATUSES } from "@/server/domain/constants";
import { getConfigString } from "@/server/modules/config/config.service";
import { loadPortfolio, parseFilters, percent, type PortfolioProject } from "./portfolio";

const MONTHS = 12;
const ZERO = new Prisma.Decimal(0);

/** First day (UTC) of the month `back` months before `day`'s month, as YYYY-MM-DD. */
function monthStart(day: string, back: number) {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return d.toISOString().slice(0, 10);
}

/** Currency holding the most budget; amounts in other currencies are reported apart, never summed. */
function mainCurrency(projects: PortfolioProject[]) {
  const by = new Map<string, Prisma.Decimal>();
  for (const p of projects) by.set(p.currency, (by.get(p.currency) ?? ZERO).add(p.budget).add(p.actual));
  let best = projects[0]?.currency ?? "IDR";
  for (const [c, v] of by) if (v.gt(by.get(best) ?? ZERO)) best = c;
  return { currency: best, others: [...by.keys()].filter((c) => c !== best) };
}

export async function executiveSummary(actor: AuthUser, params: URLSearchParams) {
  const filters = parseFilters(params);
  const { today, projects, stages } = await loadPortfolio(actor, filters);
  const ids = projects.map((p) => p.id);
  const tz = await getConfigString("GENERAL.TIMEZONE", "Asia/Jakarta");

  // ---- KPI cards -----------------------------------------------------------
  const { currency, others } = mainCurrency(projects);
  const inMain = projects.filter((p) => p.currency === currency);
  const budget = inMain.reduce((s, p) => s.add(p.budget), ZERO);
  const actual = inMain.reduce((s, p) => s.add(p.actual), ZERO);
  const docs = projects.reduce(
    (s, p) => ({ required: s.required + p.docs.required, approvedRequired: s.approvedRequired + p.docs.approvedRequired, approved: s.approved + p.docs.approved, overdue: s.overdue + p.docs.overdue }),
    { required: 0, approvedRequired: 0, approved: 0, overdue: 0 },
  );
  const kpis = {
    totalProjects: projects.length,
    activeProjects: projects.filter((p) => p.status === "ACTIVE").length,
    completedProjects: projects.filter((p) => p.status === "COMPLETED" || p.status === "ARCHIVED").length,
    delayedProjects: projects.filter((p) => p.delayed).length,
    currency,
    otherCurrencies: others,
    totalBudget: budget.toString(),
    actualCost: actual.toString(),
    budgetUsedPct: budget.gt(0) ? Number(actual.div(budget).mul(100).toFixed(1)) : null,
    documentsApproved: docs.approved,
    pendingApprovals: projects.reduce((s, p) => s + p.pendingApprovals, 0),
    overdueApprovals: projects.reduce((s, p) => s + p.overdueApprovals, 0),
    overdueDocuments: docs.overdue,
    overallCompletionPct: percent(docs.approvedRequired, docs.required),
    requiredDocuments: docs.required,
    approvedRequiredDocuments: docs.approvedRequired,
  };

  // ---- Project status distribution (fixed order, zeros kept) -----------------
  const statusDistribution = PROJECT_STATUSES.map((status) => ({ status, count: projects.filter((p) => p.status === status).length }));

  // ---- Completion trend: required documents approved by each month end -------
  const from = monthStart(today, MONTHS - 1);
  const trendRows = ids.length
    ? await prisma.$queryRaw<{ month: string; required: bigint; approved: bigint }[]>`
        SELECT to_char(m, 'YYYY-MM') AS month,
               count(d.id) FILTER (WHERE d."createdAt" < (m + interval '1 month') AT TIME ZONE ${tz}) AS required,
               count(d.id) FILTER (WHERE d."approvedAt" < (m + interval '1 month') AT TIME ZONE ${tz} AND d.status IN ('APPROVED', 'ARCHIVED')) AS approved
          FROM generate_series(${from}::date, ${monthStart(today, 0)}::date, interval '1 month') AS m
          LEFT JOIN "ProjectDocuments" d
            ON d."deletedAt" IS NULL AND d."isRequired" AND d."projectId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
         GROUP BY m ORDER BY m`
    : [];
  // Leading months before any document existed carry no information; keep at least 3.
  const firstUsed = trendRows.findIndex((r) => Number(r.required) > 0);
  const trimmed = trendRows.slice(firstUsed < 0 ? -3 : Math.min(firstUsed, Math.max(0, trendRows.length - 3)));
  const completionTrend = trimmed.map((r) => ({ month: r.month, required: Number(r.required), approved: Number(r.approved), pct: percent(Number(r.approved), Number(r.required)) }));

  // ---- Budget vs actual per project (main currency, largest first) ------------
  const budgetVsActual = inMain
    .filter((p) => p.budget.gt(0) || p.actual.gt(0))
    .sort((a, b) => b.budget.cmp(a.budget))
    .slice(0, 10)
    .map((p) => ({ projectId: p.id, code: p.code, name: p.name, budget: p.budget.toString(), actual: p.actual.toString(), usedPct: p.budget.gt(0) ? Number(p.actual.div(p.budget).mul(100).toFixed(1)) : null }));

  // ---- Documents by lifecycle stage -----------------------------------------
  const documentsByStage = stages.map((s) => ({
    stageId: s.lifecycleStageId,
    code: s.code,
    name: s.name,
    total: s.total,
    approved: s.approved,
    inReview: s.inReview,
    overdue: s.overdue,
    open: s.open + s.revision,
    revision: s.revision,
    required: s.required,
    completionPct: percent(s.approvedRequired, s.required),
    byStatus: s.byStatus,
  }));

  // ---- Approval performance (decided tasks, last 6 months) --------------------
  const perfFrom = monthStart(today, 5);
  const perf = ids.length
    ? await prisma.$queryRaw<{ month: string; decided: bigint; late: bigint; median_hours: number | null }[]>`
        SELECT to_char(t."actedAt" AT TIME ZONE ${tz}, 'YYYY-MM') AS month,
               count(*) AS decided,
               count(*) FILTER (WHERE t."dueAt" IS NOT NULL AND t."actedAt" > t."dueAt") AS late,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t."actedAt" - t."createdAt") / 3600) AS median_hours
          FROM "WorkflowTasks" t JOIN "WorkflowInstances" i ON i.id = t."instanceId"
         WHERE t.status IN ('APPROVED', 'REJECTED', 'REVISION') AND t."actedAt" IS NOT NULL
           AND t."actedAt" >= (${perfFrom}::date)::timestamp AT TIME ZONE ${tz}
           AND i."projectId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
         GROUP BY 1 ORDER BY 1`
    : [];
  const perfBy = new Map(perf.map((r) => [r.month, r]));
  const approvalPerformance = Array.from({ length: 6 }, (_, i) => monthStart(today, 5 - i).slice(0, 7)).map((month) => {
    const r = perfBy.get(month);
    const decided = Number(r?.decided ?? 0);
    const late = Number(r?.late ?? 0);
    return { month, decided, onTime: decided - late, late, medianHours: r?.median_hours == null ? null : Math.round(Number(r.median_hours) * 10) / 10 };
  });
  const decided = approvalPerformance.reduce((s, m) => s + m.decided, 0);
  const late = approvalPerformance.reduce((s, m) => s + m.late, 0);
  const overall = ids.length
    ? await prisma.$queryRaw<{ median_hours: number | null }[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t."actedAt" - t."createdAt") / 3600) AS median_hours
          FROM "WorkflowTasks" t JOIN "WorkflowInstances" i ON i.id = t."instanceId"
         WHERE t.status IN ('APPROVED', 'REJECTED', 'REVISION') AND t."actedAt" IS NOT NULL
           AND t."actedAt" >= (${perfFrom}::date)::timestamp AT TIME ZONE ${tz}
           AND i."projectId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`
    : [];
  const approvalTotals = {
    decided,
    late,
    onTimePct: decided ? percent(decided - late, decided) : null,
    medianHours: overall[0]?.median_hours == null ? null : Math.round(Number(overall[0].median_hours) * 10) / 10,
    pendingNow: kpis.pendingApprovals,
    overdueNow: kpis.overdueApprovals,
  };

  // ---- Risk distribution (open risks by level) + top risks -------------------
  const [riskLevels, topRisks] = ids.length
    ? await Promise.all([
        prisma.projectRisk.groupBy({ by: ["level"], where: { projectId: { in: ids }, deletedAt: null, status: { not: "CLOSED" } }, _count: { _all: true } }),
        prisma.projectRisk.findMany({
          where: { projectId: { in: ids }, deletedAt: null, status: { not: "CLOSED" } },
          orderBy: [{ score: "desc" }, { identifiedAt: "asc" }],
          take: 5,
          select: { id: true, code: true, title: true, level: true, score: true, status: true, project: { select: { id: true, code: true } }, owner: { select: { fullName: true } } },
        }),
      ])
    : [[], []];
  const riskDistribution = ["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((level) => ({ level, count: riskLevels.find((r) => r.level === level)?._count._all ?? 0 }));

  // ---- Timeline --------------------------------------------------------------
  const timeline = projects
    .filter((p) => p.plannedStart && p.plannedEnd)
    .sort((a, b) => (a.plannedStart! < b.plannedStart! ? -1 : 1))
    .map((p) => ({
      projectId: p.id,
      code: p.code,
      name: p.name,
      status: p.status,
      health: p.health,
      plannedStart: p.plannedStart,
      plannedEnd: p.plannedEnd,
      actualStart: p.actualStart,
      actualEnd: p.actualEnd,
      completionPct: p.completionPct,
      delayed: p.delayed,
      delayReasons: p.delayReasons,
    }));

  // ---- Attention list: delayed or overdue projects ----------------------------
  const attention = projects
    .filter((p) => p.delayed || p.docs.overdue || p.overdueApprovals || p.health === "RED")
    .sort((a, b) => b.docs.overdue + b.overdueApprovals * 2 + (b.delayed ? 5 : 0) - (a.docs.overdue + a.overdueApprovals * 2 + (a.delayed ? 5 : 0)))
    .slice(0, 8)
    .map((p) => ({ projectId: p.id, code: p.code, name: p.name, health: p.health, status: p.status, delayReasons: p.delayReasons, overdueDocuments: p.docs.overdue, overdueApprovals: p.overdueApprovals, completionPct: p.completionPct }));

  return {
    today,
    timeZone: tz,
    filters,
    kpis,
    statusDistribution,
    completionTrend,
    budgetVsActual,
    documentsByStage,
    approvalPerformance,
    approvalTotals,
    riskDistribution,
    topRisks: topRisks.map((r) => ({ id: r.id, code: r.code, title: r.title, level: r.level, score: r.score, status: r.status, projectId: r.project.id, projectCode: r.project.code, owner: r.owner?.fullName ?? null })),
    timeline,
    attention,
  };
}
