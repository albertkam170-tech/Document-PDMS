"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, Link2, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn, formatDate, formatDateTime, humanize } from "@/lib/utils";
import { ErrorMessage, errorText, Spinner } from "./common";
import { RegisterTable } from "./register-table";
import { MILESTONES } from "./registers";

type GTask = {
  id: string;
  parentId: string | null;
  wbsCode: string;
  name: string;
  depth: number;
  status: string;
  owner: { fullName: string } | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  baselineStart: string | null;
  baselineEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  progressPct: string;
  startVarianceDays: number | null;
  endVarianceDays: number | null;
  late: boolean;
};
type GMilestone = { id: string; name: string; status: string; plannedDate: string; baselineDate: string | null; actualDate: string | null; varianceDays: number | null; late: boolean };
type Gantt = {
  asOf: string;
  range: { start: string | null; end: string | null };
  summary: { taskCount: number; actualPct: number; plannedPct: number; spi: number | null; lateTasks: number; lateMilestones: number; slippedTasks: number };
  baseline: { versionNo: number; name: string; approvedAt: string | null; approvedBy: { fullName: string } | null } | null;
  tasks: GTask[];
  dependencies: { id: string; predecessorId: string; successorId: string; type: string; lagDays: number }[];
  milestones: GMilestone[];
};

const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(t(d) + n * DAY).toISOString().slice(0, 10);

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

type Tip = { x: number; y: number; lines: string[] } | null;

/**
 * Gantt: planned bar (tint) with progress fill (solid), the baseline as a thin
 * grey bar beneath, milestones as diamonds, and a "today" rule. Hovering a
 * bar shows its dates and variance; the WBS table below is the table view.
 */
function GanttChart({ data }: { data: Gantt }) {
  const [tip, setTip] = useState<Tip>(null);
  const start = data.range.start ? addDays(data.range.start, -3) : null;
  const end = data.range.end ? addDays(data.range.end, 3) : null;
  if (!start || !end) {
    return <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">Add planned dates to WBS tasks or milestones to draw the Gantt chart.</p>;
  }
  const days = (t(end) - t(start)) / DAY + 1;
  const pxPerDay = Math.max(3, Math.min(22, 1000 / days));
  const width = Math.round(days * pxPerDay);
  const x = (d: string) => ((t(d) - t(start)) / DAY) * pxPerDay;
  const w = (a: string, b: string) => Math.max(pxPerDay, ((t(b) - t(a)) / DAY + 1) * pxPerDay);

  const months: { label: string; left: number }[] = [];
  const cursor = new Date(t(start));
  cursor.setUTCDate(1);
  while (cursor.getTime() <= t(end)) {
    const iso = cursor.toISOString().slice(0, 10);
    months.push({ label: new Intl.DateTimeFormat(undefined, { month: "short", year: "2-digit", timeZone: "UTC" }).format(cursor), left: Math.max(0, x(iso)) });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const todayX = data.asOf >= start && data.asOf <= end ? x(data.asOf) : null;
  const preds = new Map<string, string[]>();
  const byId = new Map(data.tasks.map((tk) => [tk.id, tk]));
  for (const d of data.dependencies) preds.set(d.successorId, [...(preds.get(d.successorId) ?? []), `${byId.get(d.predecessorId)?.wbsCode ?? "?"} (${d.type}${d.lagDays ? ` ${d.lagDays > 0 ? "+" : ""}${d.lagDays}d` : ""})`]);

  const show = (e: React.MouseEvent, lines: string[]) => {
    const box = (e.currentTarget.closest("[data-gantt]") as HTMLElement).getBoundingClientRect();
    setTip({ x: e.clientX - box.left + 12, y: e.clientY - box.top + 12, lines });
  };
  const ROW = "h-9";
  const parents = new Set(data.tasks.map((tk) => tk.parentId).filter(Boolean));

  return (
    <div data-gantt className="relative overflow-hidden rounded-md border border-border" onMouseLeave={() => setTip(null)}>
      <div className="flex">
        <div className="w-72 shrink-0 border-r border-border bg-card">
          <div className="flex h-8 items-center border-b border-border px-3 text-xs font-semibold text-muted-foreground">Task</div>
          {data.tasks.map((tk) => (
            <div key={tk.id} className={cn(ROW, "flex items-center gap-2 border-b border-border px-3 text-sm last:border-0")}>
              <span className="font-mono text-xs text-muted-foreground" style={{ paddingLeft: `${tk.depth * 0.75}rem` }}>
                {tk.wbsCode}
              </span>
              <span className={cn("truncate", parents.has(tk.id) && "font-semibold")} title={tk.name}>
                {tk.name}
              </span>
              {tk.late ? <Badge tone="red" className="ml-auto shrink-0">Late</Badge> : null}
            </div>
          ))}
          {data.milestones.map((m) => (
            <div key={m.id} className={cn(ROW, "flex items-center gap-2 border-b border-border px-3 text-sm")}>
              <Flag className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate" title={m.name}>{m.name}</span>
              {m.late ? <Badge tone="red" className="ml-auto shrink-0">Late</Badge> : null}
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <div className="relative" style={{ width }}>
            <div className="relative h-8 border-b border-border">
              {months.map((m) => (
                <span key={m.label + m.left} className="absolute top-0 flex h-8 items-center border-l border-border pl-1 text-xs text-muted-foreground" style={{ left: m.left }}>
                  {m.label}
                </span>
              ))}
            </div>
            {months.map((m) => (
              <div key={`g${m.left}`} className="pointer-events-none absolute bottom-0 top-8 border-l border-(--chart-grid)" style={{ left: m.left }} aria-hidden />
            ))}
            {todayX !== null ? (
              <div className="pointer-events-none absolute bottom-0 top-0 z-10 border-l-2 border-dashed border-foreground/60" style={{ left: todayX }} aria-hidden>
                <span className="absolute left-1 top-9 rounded bg-foreground px-1 text-[10px] font-semibold text-background">Today</span>
              </div>
            ) : null}
            {data.tasks.map((tk) => {
              const lines = [
                `${tk.wbsCode} ${tk.name}`,
                `Planned ${formatDate(tk.plannedStart)} – ${formatDate(tk.plannedEnd)}`,
                tk.baselineEnd ? `Baseline ${formatDate(tk.baselineStart)} – ${formatDate(tk.baselineEnd)}` : "No baseline",
                tk.actualStart ? `Actual ${formatDate(tk.actualStart)} – ${formatDate(tk.actualEnd)}` : "Not started",
                `Progress ${Number(tk.progressPct).toFixed(0)}% · ${humanize(tk.status)}`,
                ...(tk.endVarianceDays ? [`Finish ${tk.endVarianceDays > 0 ? `${tk.endVarianceDays} days late` : `${-tk.endVarianceDays} days early`} vs baseline`] : []),
                ...(preds.get(tk.id) ? [`After ${preds.get(tk.id)!.join(", ")}`] : []),
              ];
              return (
                <div key={tk.id} className={cn(ROW, "relative border-b border-border last:border-0")}>
                  {tk.baselineStart && tk.baselineEnd ? (
                    <div className="absolute bottom-1 h-1 rounded-full bg-(--chart-baseline)" style={{ left: x(tk.baselineStart), width: w(tk.baselineStart, tk.baselineEnd) }} aria-hidden />
                  ) : null}
                  {tk.plannedStart && tk.plannedEnd ? (
                    <div
                      role="img"
                      aria-label={lines.join(". ")}
                      className="absolute top-1.5 h-5 cursor-default overflow-hidden rounded bg-(--chart-1-tint)"
                      style={{ left: x(tk.plannedStart), width: w(tk.plannedStart, tk.plannedEnd) }}
                      onMouseMove={(e) => show(e, lines)}
                    >
                      <div className="h-full rounded bg-(--chart-1)" style={{ width: `${Math.min(100, Number(tk.progressPct))}%` }} />
                    </div>
                  ) : null}
                </div>
              );
            })}
            {data.milestones.map((m) => {
              const lines = [
                m.name,
                `Planned ${formatDate(m.plannedDate)}`,
                m.baselineDate ? `Baseline ${formatDate(m.baselineDate)}` : "No baseline",
                m.actualDate ? `Achieved ${formatDate(m.actualDate)}` : humanize(m.status),
                ...(m.varianceDays ? [`${m.varianceDays > 0 ? `${m.varianceDays} days late` : `${-m.varianceDays} days early`} vs baseline`] : []),
              ];
              return (
                <div key={m.id} className={cn(ROW, "relative border-b border-border")}>
                  <div
                    role="img"
                    aria-label={lines.join(". ")}
                    className={cn(
                      "absolute top-2.5 size-3.5 rotate-45 border-2 border-foreground",
                      m.status === "ACHIEVED" ? "bg-foreground" : "bg-card",
                    )}
                    style={{ left: x(m.plannedDate) - 7 + pxPerDay / 2 }}
                    onMouseMove={(e) => show(e, lines)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {tip ? (
        <div className="pointer-events-none absolute z-20 max-w-xs rounded-md border border-border bg-card p-2 text-xs shadow-lg" style={{ left: tip.x, top: tip.y }}>
          {tip.lines.map((l, i) => (
            <p key={i} className={i === 0 ? "font-semibold" : "text-muted-foreground"}>
              {l}
            </p>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-6 rounded bg-(--chart-1-tint)" /> Planned</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-6 rounded bg-(--chart-1)" /> Progress</span>
        <span className="flex items-center gap-1.5"><span className="h-1 w-6 rounded-full bg-(--chart-baseline)" /> Baseline</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rotate-45 border-2 border-foreground" /> Milestone (filled = achieved)</span>
      </div>
    </div>
  );
}

function Dependencies({ projectId, tasks, canEdit }: { projectId: string; tasks: GTask[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [taskId, setTaskId] = useState("");
  const [pred, setPred] = useState("");
  const [type, setType] = useState("FS");
  const [lag, setLag] = useState("0");
  const deps = useQuery({
    queryKey: ["register", projectId, "deps", taskId],
    enabled: !!taskId,
    queryFn: async () =>
      (await api.get<{ predecessors: { id: string; type: string; lagDays: number; predecessor: { wbsCode: string; name: string } }[] }>(`/projects/${projectId}/tasks/${taskId}/dependencies`)).data,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["register", projectId] });
    qc.invalidateQueries({ queryKey: ["project-view", projectId] });
  };
  const add = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/tasks/${taskId}/dependencies`, { predecessorId: pred, type, lagDays: Number(lag || 0) }),
    onSuccess: () => {
      setPred("");
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/projects/${projectId}/dependencies/${id}`), onSuccess: refresh });
  const label = (tk: GTask) => `${tk.wbsCode} ${tk.name}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Link2 className="size-4" /> Task dependencies</CardTitle>
        <p className="text-sm text-muted-foreground">Network diagram links. FS = finish-to-start, SS = start-to-start, FF = finish-to-finish, SF = start-to-finish. Loops are rejected.</p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Field label="Task" htmlFor="dep-task">
          <Select id="dep-task" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">Choose a task…</option>
            {tasks.map((tk) => (
              <option key={tk.id} value={tk.id}>{label(tk)}</option>
            ))}
          </Select>
        </Field>
        {taskId ? (
          deps.isLoading ? (
            <Spinner />
          ) : (
            <>
              <div>
                <p className="mb-1 text-sm font-semibold">Comes after</p>
                {deps.data?.predecessors.length ? (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {deps.data.predecessors.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span>
                          {d.predecessor.wbsCode} {d.predecessor.name} · {d.type}
                          {d.lagDays ? ` ${d.lagDays > 0 ? "+" : ""}${d.lagDays} days` : ""}
                        </span>
                        {canEdit ? (
                          <Button variant="ghost" size="icon" aria-label="Remove dependency" onClick={() => remove.mutate(d.id)}>
                            <Trash2 />
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No predecessors.</p>
                )}
              </div>
              {canEdit ? (
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_6rem_auto] sm:items-end">
                  <Field label="Add predecessor" htmlFor="dep-pred">
                    <Select id="dep-pred" value={pred} onChange={(e) => setPred(e.target.value)}>
                      <option value="">Choose…</option>
                      {tasks.filter((tk) => tk.id !== taskId).map((tk) => (
                        <option key={tk.id} value={tk.id}>{label(tk)}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Type" htmlFor="dep-type">
                    <Select id="dep-type" value={type} onChange={(e) => setType(e.target.value)}>
                      {["FS", "SS", "FF", "SF"].map((v) => <option key={v}>{v}</option>)}
                    </Select>
                  </Field>
                  <Field label="Lag (days)" htmlFor="dep-lag">
                    <Input id="dep-lag" inputMode="numeric" value={lag} onChange={(e) => setLag(e.target.value)} />
                  </Field>
                  <Button disabled={!pred || add.isPending} onClick={() => add.mutate()}>
                    {add.isPending ? <Loader2 className="animate-spin" /> : null} Add
                  </Button>
                </div>
              ) : null}
              {add.isError || remove.isError ? <p className="text-sm text-destructive" role="alert">{errorText(add.error ?? remove.error)}</p> : null}
            </>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}

function Baselines({ projectId, canSet, readOnly }: { projectId: string; canSet: boolean; readOnly?: boolean }) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["register", projectId, "baselines"],
    queryFn: async () =>
      (await api.get<{ id: string; versionNo: number; name: string; approvedAt: string; approvedBy: { fullName: string } | null; taskCount: number; milestoneCount: number }[]>(`/projects/${projectId}/baselines`)).data,
  });
  const set = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/baselines`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["register", projectId] });
      qc.invalidateQueries({ queryKey: ["project-view", projectId] });
    },
  });
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>Schedule baselines</CardTitle>
          <p className="text-sm text-muted-foreground">Setting a baseline freezes today&apos;s planned dates; variance is measured against the latest one.</p>
        </div>
        {canSet && !readOnly ? (
          <Button
            size="sm"
            variant="outline"
            disabled={set.isPending}
            onClick={() => {
              if (window.confirm("Set a new baseline from the current planned dates?")) set.mutate();
            }}
          >
            {set.isPending ? <Loader2 className="animate-spin" /> : null} Set baseline
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {set.isError ? <p className="mb-2 text-sm text-destructive" role="alert">{errorText(set.error)}</p> : null}
        {list.isLoading ? (
          <Spinner />
        ) : !list.data?.length ? (
          <p className="text-sm text-muted-foreground">No baseline yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((b) => (
              <li key={b.id} className="py-2 text-sm">
                <p className="font-semibold">{b.name}</p>
                <p className="text-muted-foreground">
                  {b.taskCount} tasks · {b.milestoneCount} milestones · {b.approvedBy?.fullName ?? "—"} · {formatDateTime(b.approvedAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function ScheduleView({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  const { can } = useCurrentUser();
  const gantt = useQuery({ queryKey: ["project-view", projectId, "gantt"], queryFn: async () => (await api.get<Gantt>(`/projects/${projectId}/gantt`)).data });
  if (gantt.isLoading) return <Spinner />;
  if (gantt.isError || !gantt.data) return <ErrorMessage error={gantt.error} fallback="Could not load the schedule." />;
  const g = gantt.data;
  const s = g.summary;

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Actual progress" value={`${s.actualPct}%`} note={`${s.taskCount} work items, weighted`} />
        <Tile label="Planned by today" value={`${s.plannedPct}%`} note={s.spi === null ? "Nothing planned yet" : `SPI ${s.spi.toFixed(2)} (${s.spi >= 1 ? "on or ahead of plan" : "behind plan"})`} />
        <Tile label="Late" value={String(s.lateTasks + s.lateMilestones)} note={`${s.lateTasks} tasks · ${s.lateMilestones} milestones past planned date`} />
        <Tile label="Slipped vs baseline" value={String(s.slippedTasks)} note={g.baseline ? `${g.baseline.name}` : "No baseline set"} />
      </div>
      <GanttChart data={g} />
      <p className="text-sm text-muted-foreground">WBS tasks are maintained in the Scope area; their planned dates drive this chart.</p>
      <div className="grid gap-5 xl:grid-cols-2">
        <Dependencies projectId={projectId} tasks={g.tasks} canEdit={can("schedule:edit") && !readOnly} />
        <Baselines projectId={projectId} canSet={can("schedule:submit")} readOnly={readOnly} />
      </div>
      <RegisterTable config={MILESTONES} projectId={projectId} readOnly={readOnly} />
    </div>
  );
}
