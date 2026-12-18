"use client";

import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api-client";
import { cn, formatMoney, humanize } from "@/lib/utils";
import { ErrorMessage, Spinner } from "./common";
import { RegisterTable } from "./register-table";
import { BUDGETS, COSTS, Status } from "./registers";

type Summary = {
  currency: string;
  envelope: string;
  totals: Record<"estimate" | "budget" | "approvedBudget" | "actual" | "unallocatedActual" | "remaining" | "forecast" | "variance" | "unallocatedEnvelope", string> & { usedPct: number | null };
  lines: { id: string; costCategory: string; lineItem: string; status: string; budget: string; actual: string; remaining: string; forecast: string; variance: string; usedPct: number | null }[];
  byCategory: { category: string; budget: string; actual: string; forecast: string }[];
  monthly: { month: string; actual: string; cumulative: string }[];
};

/** Compact axis labels: 1.2 bn, 350 m, 12 k. */
const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)} bn`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(0)} m`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)} k`;
  return String(n);
};

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-semibold tabular-nums", tone === "bad" && "text-red-700 dark:text-red-400")}>{value}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

const axis = { fontSize: 12, fill: "var(--muted-foreground)" };

function TooltipBox({ active, payload, label, currency, names }: { active?: boolean; payload?: { dataKey: string; value: number; color: string }[]; label?: string; currency: string; names: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-card p-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span className="text-muted-foreground">{names[p.dataKey] ?? p.dataKey}</span>
          <span className="ml-auto font-semibold tabular-nums">{formatMoney(p.value, currency)}</span>
        </p>
      ))}
    </div>
  );
}

export function CostView({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  const q = useQuery({ queryKey: ["project-view", projectId, "cost"], queryFn: async () => (await api.get<Summary>(`/projects/${projectId}/cost-summary`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <ErrorMessage error={q.error} fallback="Could not load the cost summary." />;
  const s = q.data;
  const t = s.totals;
  const m = (v: string) => formatMoney(v, s.currency);
  const variance = Number(t.variance);
  const cats = s.byCategory.map((c) => ({ name: humanize(c.category), budget: Number(c.budget), actual: Number(c.actual) }));
  const monthly = s.monthly.map((x) => ({ month: x.month, cumulative: Number(x.cumulative) }));

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="Budget (all lines)" value={m(t.budget)} note={`${m(t.approvedBudget)} approved · envelope ${m(s.envelope)}`} />
        <Tile label="Actual cost" value={m(t.actual)} note={t.usedPct === null ? undefined : `${t.usedPct}% of budget used`} />
        <Tile label="Remaining" value={m(t.remaining)} tone={Number(t.remaining) < 0 ? "bad" : undefined} />
        <Tile label="Forecast at completion" value={m(t.forecast)} />
        <Tile label="Variance" value={m(t.variance)} tone={variance < 0 ? "bad" : undefined} note={variance < 0 ? "Expected overrun" : "Within budget"} />
      </div>
      {Number(t.unallocatedActual) > 0 ? (
        <p className="text-sm text-muted-foreground">{m(t.unallocatedActual)} of actual cost is not assigned to a budget line.</p>
      ) : null}

      {cats.length ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Budget vs actual by category</CardTitle>
              <ul className="flex gap-4 text-xs text-muted-foreground" aria-label="Legend">
                <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-(--chart-1)" /> Budget</li>
                <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-(--chart-2)" /> Actual</li>
              </ul>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cats} barGap={2} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} />
                  <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={56} />
                  <Tooltip cursor={{ fill: "var(--muted)" }} content={<TooltipBox currency={s.currency} names={{ budget: "Budget", actual: "Actual" }} />} />
                  <Bar dataKey="budget" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="actual" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Cumulative actual cost</CardTitle>
              <p className="text-xs text-muted-foreground">Dashed line: total budget</p>
            </CardHeader>
            <CardContent className="h-72">
              {monthly.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthly} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                    <XAxis dataKey="month" tick={axis} tickLine={false} axisLine={false} />
                    <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={56} domain={[0, (max: number) => Math.max(max, Number(t.budget))]} />
                    <Tooltip content={<TooltipBox currency={s.currency} names={{ cumulative: "Cumulative actual" }} />} />
                    <ReferenceLine y={Number(t.budget)} stroke="var(--muted-foreground)" strokeDasharray="4 4" label={{ value: "Budget", position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 12 }} />
                    <Line dataKey="cumulative" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 4, fill: "var(--chart-2)", stroke: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-sm text-muted-foreground">No costs recorded yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {s.lines.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Budget vs actual by line</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-border text-left text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Line</th>
                  <th className="py-2 pr-3 text-right font-semibold">Budget</th>
                  <th className="py-2 pr-3 text-right font-semibold">Actual</th>
                  <th className="py-2 pr-3 text-right font-semibold">Remaining</th>
                  <th className="py-2 pr-3 text-right font-semibold">Forecast</th>
                  <th className="py-2 pr-3 text-right font-semibold">Variance</th>
                  <th className="w-40 py-2 pr-3 font-semibold">Used</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border last:border-0">
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold">{l.lineItem}</p>
                      <p className="text-muted-foreground">{humanize(l.costCategory)}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{m(l.budget)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{m(l.actual)}</td>
                    <td className={cn("py-2.5 pr-3 text-right tabular-nums", Number(l.remaining) < 0 && "text-red-700 dark:text-red-400")}>{m(l.remaining)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{m(l.forecast)}</td>
                    <td className={cn("py-2.5 pr-3 text-right tabular-nums", Number(l.variance) < 0 && "text-red-700 dark:text-red-400")}>{m(l.variance)}</td>
                    <td className="py-2.5 pr-3">
                      {l.usedPct === null ? (
                        "—"
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={l.usedPct} aria-valuemin={0} aria-valuemax={100}>
                            <div className={cn("h-full rounded-full", l.usedPct > 100 ? "bg-red-600" : "bg-(--chart-2)")} style={{ width: `${Math.min(100, l.usedPct)}%` }} />
                          </div>
                          <span className="w-12 text-right tabular-nums">{l.usedPct}%</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5"><Status value={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      <RegisterTable config={BUDGETS} projectId={projectId} readOnly={readOnly} />
      <RegisterTable config={COSTS} projectId={projectId} readOnly={readOnly} />
    </div>
  );
}
