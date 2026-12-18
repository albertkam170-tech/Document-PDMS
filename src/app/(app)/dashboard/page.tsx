"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, FileWarning } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarList, ChartCard, compact, DataTable, fmtNumber, StackedRows, StatTile, TipLine, type Series } from "@/components/pdms/charts";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { PortfolioFilters, PORTFOLIO_KEYS, useUrlFilters } from "@/components/pdms/portfolio-filters";
import { Health, ProjectStatus } from "@/components/pdms/status";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api, qs } from "@/lib/api-client";
import { cn, formatDate, formatMoney, humanize } from "@/lib/utils";

type Summary = {
  today: string;
  timeZone: string;
  kpis: {
    totalProjects: number;
    activeProjects: number;
    completedProjects: number;
    delayedProjects: number;
    currency: string;
    otherCurrencies: string[];
    totalBudget: string;
    actualCost: string;
    budgetUsedPct: number | null;
    documentsApproved: number;
    pendingApprovals: number;
    overdueApprovals: number;
    overdueDocuments: number;
    overallCompletionPct: number;
    requiredDocuments: number;
    approvedRequiredDocuments: number;
  };
  statusDistribution: { status: string; count: number }[];
  completionTrend: { month: string; required: number; approved: number; pct: number }[];
  budgetVsActual: { projectId: string; code: string; name: string; budget: string; actual: string; usedPct: number | null }[];
  documentsByStage: { stageId: string; code: string; name: string; total: number; approved: number; inReview: number; overdue: number; open: number; revision: number; required: number; completionPct: number; byStatus: Record<string, number> }[];
  approvalPerformance: { month: string; decided: number; onTime: number; late: number; medianHours: number | null }[];
  approvalTotals: { decided: number; late: number; onTimePct: number | null; medianHours: number | null; pendingNow: number; overdueNow: number };
  riskDistribution: { level: string; count: number }[];
  topRisks: { id: string; code: string; title: string; level: string; score: number; status: string; projectId: string; projectCode: string; owner: string | null }[];
  timeline: { projectId: string; code: string; name: string; status: string; health: string; plannedStart: string; plannedEnd: string; actualStart: string | null; actualEnd: string | null; completionPct: number; delayed: boolean; delayReasons: string[] }[];
  attention: { projectId: string; code: string; name: string; health: string; status: string; delayReasons: string[]; overdueDocuments: number; overdueApprovals: number; completionPct: number }[];
};

const DOC_SERIES: Series[] = [
  { key: "approved", label: "Approved", color: "var(--doc-approved)" },
  { key: "inReview", label: "In review", color: "var(--doc-review)" },
  { key: "overdue", label: "Overdue", color: "var(--doc-overdue)" },
  { key: "open", label: "Open (not started, draft, revision)", color: "var(--doc-open)" },
];
const BUDGET_SERIES: Series[] = [
  { key: "budget", label: "Budget", color: "var(--chart-1)" },
  { key: "actual", label: "Actual cost", color: "var(--chart-2)" },
];
const APPROVAL_SERIES: Series[] = [
  { key: "onTime", label: "Within SLA", color: "var(--chart-1)" },
  { key: "late", label: "Late", color: "var(--chart-2)" },
];

const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const monthLabel = (m: string) => new Intl.DateTimeFormat(undefined, { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const pctText = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(v % 1 ? 1 : 0)}%`);

export default function DashboardPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Dashboard />
    </Suspense>
  );
}

function Dashboard() {
  const { me, can, isLoading } = useCurrentUser();
  const filters = useUrlFilters(PORTFOLIO_KEYS);
  const allowed = can("dashboard:view");
  const q = useQuery({
    queryKey: ["executive-summary", filters.values],
    queryFn: async () => (await api.get<Summary>(`/reports/executive-summary${qs(filters.values)}`)).data,
    placeholderData: keepPreviousData,
    enabled: allowed,
  });

  if (isLoading) return <Spinner />;
  if (!allowed) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-semibold">Welcome, {me?.user.fullName}</h1>
        <p className="text-muted-foreground">Your roles do not include the dashboard. Use the menu to open your projects, documents and approvals.</p>
      </div>
    );
  }
  const d = q.data;

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Portfolio dashboard</h1>
          <p className="text-muted-foreground">
            Live figures for the projects you can see{d ? ` · as of ${formatDate(d.today)} (${d.timeZone})` : ""}. Select a figure, bar or row to open what is behind it.
          </p>
        </div>
        {can("report:view") ? (
          <Link href={`/reports${qs(filters.values)}`} className="text-sm text-primary hover:underline">
            Open reports
          </Link>
        ) : null}
      </div>
      <PortfolioFilters {...filters} />

      {q.isError ? <ErrorMessage error={q.error} fallback="Could not load the dashboard." /> : null}
      {!d ? (
        q.isLoading ? <Spinner /> : null
      ) : d.kpis.totalProjects === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            {filters.active ? "No projects match these filters." : "No projects yet. Create one under Projects; the dashboard fills in from its documents, budget, risks and approvals."}
          </CardContent>
        </Card>
      ) : (
        <div className={cn("grid gap-5 transition-opacity", q.isFetching && "opacity-60")} aria-busy={q.isFetching}>
          <Kpis d={d} />
          <div className="grid gap-5 lg:grid-cols-2">
            <StageChart d={d} />
            <StatusChart d={d} />
            <TrendChart d={d} />
            <BudgetChart d={d} />
            <ApprovalChart d={d} />
            <RiskChart d={d} />
          </div>
          <TimelineChart d={d} />
          <Attention d={d} />
        </div>
      )}
    </div>
  );
}

// ---- KPI row ---------------------------------------------------------------------

function Kpis({ d }: { d: Summary }) {
  const k = d.kpis;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,3fr)]">
      <Card>
        <CardContent className="grid h-full content-center gap-1 pt-5">
          <p className="text-sm text-muted-foreground">Overall document completion</p>
          <p className="text-5xl font-semibold leading-tight">{pctText(k.overallCompletionPct)}</p>
          <p className="text-sm text-muted-foreground">
            {fmtNumber(k.approvedRequiredDocuments)} of {fmtNumber(k.requiredDocuments)} required documents approved
          </p>
          <div className="mt-2 h-2 rounded-full bg-[var(--chart-1-tint)]" role="meter" aria-label="Overall document completion" aria-valuenow={k.overallCompletionPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.min(100, k.overallCompletionPct)}%` }} />
          </div>
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatTile label="Total projects" value={fmtNumber(k.totalProjects)} href="/projects" />
        <StatTile label="Active" value={fmtNumber(k.activeProjects)} href="/projects?status=ACTIVE" />
        <StatTile label="Completed" value={fmtNumber(k.completedProjects)} href="/projects?status=COMPLETED" note="Completed or archived" />
        <StatTile
          label="Delayed"
          value={fmtNumber(k.delayedProjects)}
          href="/reports?report=project-overdue"
          icon={k.delayedProjects ? <Clock className="size-4 text-red-700 dark:text-red-400" aria-hidden /> : undefined}
          alert={k.delayedProjects > 0}
          note="Past end date, milestone or WBS task"
        />
        <StatTile label="Documents approved" value={fmtNumber(k.documentsApproved)} href="/documents?status=APPROVED" />
        <StatTile
          label={`Total budget (${k.currency})`}
          value={compact(Number(k.totalBudget))}
          href="/budget"
          note={k.otherCurrencies.length ? `Projects in ${k.otherCurrencies.join(", ")} not included` : formatMoney(k.totalBudget, k.currency)}
        />
        <StatTile label={`Actual cost (${k.currency})`} value={compact(Number(k.actualCost))} href="/budget" note={k.budgetUsedPct == null ? "No budget set" : `${pctText(k.budgetUsedPct)} of budget used`} />
        <StatTile
          label="Pending approvals"
          value={fmtNumber(k.pendingApprovals)}
          href="/workflows"
          note={k.overdueApprovals ? `${k.overdueApprovals} past SLA` : "None past SLA"}
          icon={k.overdueApprovals ? <AlertTriangle className="size-4 text-red-700 dark:text-red-400" aria-hidden /> : undefined}
        />
        <StatTile
          label="Overdue documents"
          value={fmtNumber(k.overdueDocuments)}
          href="/documents?status=OVERDUE"
          alert={k.overdueDocuments > 0}
          icon={k.overdueDocuments ? <FileWarning className="size-4 text-red-700 dark:text-red-400" aria-hidden /> : <CheckCircle2 className="size-4 text-green-700 dark:text-green-400" aria-hidden />}
          note={k.overdueDocuments ? "Past due, not submitted" : "Nothing overdue"}
        />
      </div>
    </div>
  );
}

// ---- charts ------------------------------------------------------------------------

function StageChart({ d }: { d: Summary }) {
  const rows = d.documentsByStage;
  return (
    <ChartCard
      title="Documents by lifecycle stage"
      subtitle="Completion = approved required documents ÷ required documents"
      legend={DOC_SERIES}
      table={
        <DataTable
          head={["Stage", "Approved", "In review", "Overdue", "Open", "Total", "Completion"]}
          align={["left", "right", "right", "right", "right", "right", "right"]}
          rows={rows.map((s) => [s.name, s.approved, s.inReview, s.overdue, s.open, s.total, pctText(s.completionPct)])}
        />
      }
    >
      <StackedRows
        endTitle="Completion"
        series={DOC_SERIES}
        rows={rows.map((s) => ({ key: s.stageId, label: s.name, href: `/documents?stage=${s.code}`, values: { approved: s.approved, inReview: s.inReview, overdue: s.overdue, open: s.open }, end: pctText(s.completionPct), endLabel: "complete" }))}
      />
    </ChartCard>
  );
}

function StatusChart({ d }: { d: Summary }) {
  return (
    <ChartCard
      title="Projects by status"
      subtitle={`${fmtNumber(d.kpis.totalProjects)} projects`}
      table={<DataTable head={["Status", "Projects"]} align={["left", "right"]} rows={d.statusDistribution.map((s) => [humanize(s.status), s.count])} />}
    >
      <BarList rows={d.statusDistribution.map((s) => ({ key: s.status, label: humanize(s.status), value: s.count, href: `/projects?status=${s.status}` }))} unit="projects" />
    </ChartCard>
  );
}

function TrendChart({ d }: { d: Summary }) {
  const data = d.completionTrend;
  const last = data[data.length - 1];
  return (
    <ChartCard
      title="Document completion trend"
      subtitle="Share of required documents approved at each month end"
      table={<DataTable head={["Month", "Required", "Approved", "Completion"]} align={["left", "right", "right", "right"]} rows={data.map((m) => [monthLabel(m.month), m.required, m.approved, pctText(m.pct)])} />}
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 16, right: 48, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-baseline)" }} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tick={axis} tickLine={false} axisLine={false} width={44} />
            <Tooltip
              cursor={{ stroke: "var(--chart-ref)", strokeWidth: 1 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg">
                    <p className="mb-0.5 font-semibold">{monthLabel(String(label))}</p>
                    <TipLine color="var(--chart-1)" value={pctText(payload[0]!.payload.pct)} label={`${payload[0]!.payload.approved} of ${payload[0]!.payload.required} approved`} />
                  </div>
                ) : null
              }
            />
            <Line dataKey="pct" stroke="var(--chart-1)" strokeWidth={2} isAnimationActive={false} dot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}>
              <LabelList
                dataKey="pct"
                content={(p) =>
                  p.index === data.length - 1 && last ? (
                    <text x={Number(p.x) + 10} y={Number(p.y) + 4} fontSize={12} fontWeight={600} fill="var(--foreground)">
                      {pctText(last.pct)}
                    </text>
                  ) : null
                }
              />
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function MoneyTip({ active, payload, label, currency, names }: { active?: boolean; payload?: { dataKey: string; value: number; color: string; payload: { name: string } }[]; label?: string; currency: string; names: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg">
      <p className="mb-0.5 font-semibold">
        {label} · {payload[0]!.payload.name}
      </p>
      {payload.map((p) => (
        <TipLine key={p.dataKey} color={p.color} value={formatMoney(p.value, currency)} label={names[p.dataKey] ?? p.dataKey} />
      ))}
    </div>
  );
}

function BudgetChart({ d }: { d: Summary }) {
  const router = useRouter();
  const cur = d.kpis.currency;
  const data = d.budgetVsActual.map((p) => ({ ...p, budget: Number(p.budget), actual: Number(p.actual) }));
  const open = (e: unknown) => {
    const id = (e as { payload?: { projectId?: string } })?.payload?.projectId;
    if (id) router.push(`/projects/${id}?tab=cost`);
  };
  return (
    <ChartCard
      title="Budget vs actual"
      subtitle={`Largest ${data.length} project budgets, ${cur}${d.kpis.otherCurrencies.length ? " (other currencies are not mixed in)" : ""}`}
      legend={BUDGET_SERIES}
      table={
        <DataTable
          head={["Project", "Budget", "Actual", "Used"]}
          align={["left", "right", "right", "right"]}
          rows={d.budgetVsActual.map((p) => [
            <Link key={p.projectId} href={`/projects/${p.projectId}?tab=cost`} className="text-primary hover:underline">
              {p.code}
            </Link>,
            formatMoney(p.budget, cur),
            formatMoney(p.actual, cur),
            pctText(p.usedPct),
          ])}
        />
      }
    >
      {data.length ? (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="code" tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-baseline)" }} />
              <YAxis tickFormatter={compact} tick={axis} tickLine={false} axisLine={false} width={56} />
              <Tooltip cursor={{ fill: "var(--muted)" }} content={<MoneyTip currency={cur} names={{ budget: "Budget", actual: "Actual cost" }} />} />
              <Bar dataKey="budget" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} cursor="pointer" onClick={open} />
              <Bar dataKey="actual" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} cursor="pointer" onClick={open} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">No budget or costs recorded yet.</p>
      )}
    </ChartCard>
  );
}

/** Bottom segment of a stack: rounded only when nothing sits on top of it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Recharts passes the rectangle geometry plus the row
const OnTimeShape = (props: any) => <Rectangle {...props} radius={props.payload?.late ? 0 : [4, 4, 0, 0]} />;

function ApprovalChart({ d }: { d: Summary }) {
  const t = d.approvalTotals;
  return (
    <ChartCard
      title="Approval performance"
      subtitle={
        <>
          Last 6 months: {fmtNumber(t.decided)} decisions, {pctText(t.onTimePct)} within SLA, median turnaround {t.medianHours == null ? "—" : `${t.medianHours} h`} · open now{" "}
          <Link href="/workflows" className="text-primary hover:underline">
            {t.pendingNow}
          </Link>
          {t.overdueNow ? ` (${t.overdueNow} past SLA)` : ""}
        </>
      }
      legend={APPROVAL_SERIES}
      action={
        <Link href="/reports?report=workflow-performance" className="text-xs text-primary hover:underline">
          By level
        </Link>
      }
      table={
        <DataTable
          head={["Month", "Decided", "Within SLA", "Late", "Median hours"]}
          align={["left", "right", "right", "right", "right"]}
          rows={d.approvalPerformance.map((m) => [monthLabel(m.month), m.decided, m.onTime, m.late, m.medianHours ?? "—"])}
        />
      }
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={d.approvalPerformance} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-baseline)" }} />
            <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={32} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-lg">
                    <p className="mb-0.5 font-semibold">{monthLabel(String(label))}</p>
                    <TipLine color="var(--chart-1)" value={payload[0]!.payload.onTime} label="within SLA" />
                    <TipLine color="var(--chart-2)" value={payload[0]!.payload.late} label="late" />
                    <p className="text-muted-foreground">median {payload[0]!.payload.medianHours ?? "—"} h</p>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="onTime" stackId="a" fill="var(--chart-1)" maxBarSize={24} isAnimationActive={false} shape={OnTimeShape} />
            <Bar dataKey="late" stackId="a" fill="var(--chart-2)" maxBarSize={24} isAnimationActive={false} radius={[4, 4, 0, 0]} stroke="var(--card)" strokeWidth={2} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function RiskChart({ d }: { d: Summary }) {
  const total = d.riskDistribution.reduce((s, r) => s + r.count, 0);
  return (
    <ChartCard
      title="Open risks by level"
      subtitle={`${fmtNumber(total)} open (not closed)`}
      action={
        <Link href="/risks" className="text-xs text-primary hover:underline">
          Risk dashboard
        </Link>
      }
      table={<DataTable head={["Level", "Open risks"]} align={["left", "right"]} rows={d.riskDistribution.map((r) => [humanize(r.level), r.count])} />}
    >
      <BarList rows={d.riskDistribution.map((r) => ({ key: r.level, label: humanize(r.level), value: r.count }))} unit="open risks" labelWidth="6rem" />
      {d.topRisks.length ? (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Highest scores</p>
          <ul className="grid gap-1 text-sm">
            {d.topRisks.map((r) => (
              <li key={r.id} className="flex items-baseline gap-2">
                <span className="w-8 text-right font-semibold tabular-nums">{r.score}</span>
                <Link href={`/projects/${r.projectId}?tab=risk`} className="truncate text-primary hover:underline">
                  {r.projectCode} · {r.title}
                </Link>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{humanize(r.level)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </ChartCard>
  );
}

// ---- timeline -----------------------------------------------------------------------

const ms = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);

function TimelineChart({ d }: { d: Summary }) {
  const rows = d.timeline;
  if (!rows.length) return null;
  const start = Math.min(...rows.map((r) => ms(r.plannedStart)), ms(d.today));
  const end = Math.max(...rows.map((r) => ms(r.plannedEnd)), ms(d.today));
  const span = Math.max(1, end - start);
  const x = (day: string) => ((ms(day) - start) / span) * 100;
  // Month ticks, thinned to at most ~8 labels.
  const ticks: string[] = [];
  const s = new Date(start);
  for (let t = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 1)); t.getTime() <= end; t.setUTCMonth(t.getUTCMonth() + 1)) ticks.push(t.toISOString().slice(0, 10));
  const step = Math.max(1, Math.ceil(ticks.length / 8));
  const shown = ticks.filter((_, i) => i % step === 0);
  const todayX = x(d.today);

  return (
    <ChartCard
      title="Project timeline"
      subtitle="Planned start to planned end; the darker part is document completion"
      legend={[
        { key: "plan", label: "Planned duration", color: "var(--chart-1-tint)" },
        { key: "done", label: "Completion", color: "var(--chart-1)" },
      ]}
      table={
        <DataTable
          head={["Project", "Planned start", "Planned end", "Completion", "Status", "Delay"]}
          rows={rows.map((r) => [
            <Link key={r.projectId} href={`/projects/${r.projectId}?tab=schedule`} className="text-primary hover:underline">
              {r.code}
            </Link>,
            formatDate(r.plannedStart),
            formatDate(r.plannedEnd),
            pctText(r.completionPct),
            humanize(r.status),
            r.delayReasons.join("; ") || "—",
          ])}
        />
      }
    >
      <div className="grid gap-1">
        <div className="relative ml-40 h-5 text-xs text-muted-foreground" aria-hidden>
          {shown.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(t)}%` }}>
              {monthLabel(t.slice(0, 7))}
            </span>
          ))}
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 left-40 right-0" aria-hidden>
            {shown.map((t) => (
              <span key={t} className="absolute inset-y-0 border-l border-[var(--chart-grid)]" style={{ left: `${x(t)}%` }} />
            ))}
            <span className="absolute inset-y-0 border-l-[1.5px] border-dashed border-[var(--chart-ref)]" style={{ left: `${todayX}%` }} />
          </div>
          <ul className="grid gap-1.5">
            {rows.map((r) => {
              const left = x(r.plannedStart);
              const width = Math.max(0.8, x(r.plannedEnd) - left);
              const label = `${r.code}: ${formatDate(r.plannedStart)} to ${formatDate(r.plannedEnd)}, ${pctText(r.completionPct)} complete${r.delayed ? `, delayed: ${r.delayReasons.join("; ")}` : ""}`;
              return (
                <li key={r.projectId}>
                  <Link href={`/projects/${r.projectId}?tab=schedule`} aria-label={label} title={label} className="flex items-center rounded hover:bg-muted/60">
                    <span className="flex w-40 shrink-0 items-center gap-1.5 truncate pr-2 text-sm">
                      {r.delayed ? <Clock className="size-3.5 shrink-0 text-red-700 dark:text-red-400" aria-hidden /> : null}
                      <span className="truncate font-medium">{r.code}</span>
                    </span>
                    <span className="relative h-7 flex-1">
                      <span className="absolute top-2 h-3 overflow-hidden rounded bg-[var(--chart-1-tint)]" style={{ left: `${left}%`, width: `${width}%` }}>
                        <span className="block h-full bg-[var(--chart-1)]" style={{ width: `${Math.min(100, r.completionPct)}%` }} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="ml-40 text-xs text-muted-foreground">
          <span className="mr-1 inline-block h-3 border-l-[1.5px] border-dashed border-[var(--chart-ref)] align-middle" aria-hidden /> Today, {formatDate(d.today)}
          {rows.some((r) => r.delayed) ? (
            <>
              {" "}
              · <Clock className="inline size-3.5 text-red-700 dark:text-red-400" aria-hidden /> delayed
            </>
          ) : null}
        </p>
      </div>
    </ChartCard>
  );
}

// ---- attention list ---------------------------------------------------------------

function Attention({ d }: { d: Summary }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
        <p className="text-sm text-muted-foreground">Projects that are delayed, red, or have overdue documents or approvals.</p>
      </CardHeader>
      <CardContent>
        {d.attention.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-3 font-semibold">Project</th>
                  <th className="py-1.5 pr-3 font-semibold">Status</th>
                  <th className="py-1.5 pr-3 font-semibold">Health</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Overdue documents</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Approvals past SLA</th>
                  <th className="py-1.5 pr-3 text-right font-semibold">Completion</th>
                  <th className="py-1.5 font-semibold">Delay</th>
                </tr>
              </thead>
              <tbody>
                {d.attention.map((p) => (
                  <tr key={p.projectId} className="border-t border-border">
                    <td className="py-1.5 pr-3">
                      <Link href={`/projects/${p.projectId}`} className="font-medium text-primary hover:underline">
                        {p.code}
                      </Link>
                      <span className="ml-2 text-muted-foreground">{p.name}</span>
                    </td>
                    <td className="py-1.5 pr-3">
                      <ProjectStatus status={p.status} />
                    </td>
                    <td className="py-1.5 pr-3">
                      <Health value={p.health} />
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {p.overdueDocuments ? (
                        <Link href={`/documents?projectId=${p.projectId}&status=OVERDUE`} className="text-primary hover:underline">
                          {p.overdueDocuments}
                        </Link>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{p.overdueApprovals}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{pctText(p.completionPct)}</td>
                    <td className="py-1.5 text-muted-foreground">{p.delayReasons.length ? p.delayReasons.join("; ") : <Badge>On schedule</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing needs attention: no delays, overdue documents or late approvals.</p>
        )}
      </CardContent>
    </Card>
  );
}
