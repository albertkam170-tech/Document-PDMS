"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, CheckCircle2, CircleAlert, Loader2, Send, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";
import { ErrorMessage, errorText, Spinner } from "./common";
import { RegisterTable } from "./register-table";
import { ApprovalPanel } from "./workflow";
import { CHANGE_REQUESTS, DECISIONS, ISSUES, LESSONS, REQUIREMENTS, RISKS, Status, STATUS_REPORTS, TASKS } from "./registers";

// ----------------------------------------------------------------- scope

export function ScopeView({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  return (
    <div className="grid gap-6">
      <RegisterTable config={TASKS} projectId={projectId} readOnly={readOnly} />
      <RegisterTable config={REQUIREMENTS} projectId={projectId} readOnly={readOnly} />
    </div>
  );
}

// ------------------------------------------------------------------ risk

type Matrix = {
  total: number;
  open: number;
  closed: number;
  cells: { probability: number; impact: number; score: number; level: string; count: number; risks: { id: string; code: string; title: string }[] }[];
  byLevel: { key: string; count: number }[];
  byCategory: { key: string; count: number }[];
  top: { id: string; code: string; title: string; score: number; level: string; owner: { fullName: string } | null }[];
};

/** Status palette tints per risk level; every cell also carries its level in text for screen readers and the legend. */
const LEVEL_CELL: Record<string, string> = {
  LOW: "bg-green-100 dark:bg-green-800/45",
  MEDIUM: "bg-yellow-100 dark:bg-yellow-700/45",
  HIGH: "bg-orange-200 dark:bg-orange-700/60",
  CRITICAL: "bg-red-200 dark:bg-red-700/70",
};

function RiskMatrix({ projectId }: { projectId: string }) {
  const q = useQuery({ queryKey: ["project-view", projectId, "risk-matrix"], queryFn: async () => (await api.get<Matrix>(`/projects/${projectId}/risk-matrix`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <ErrorMessage error={q.error} />;
  const m = q.data;
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Risk matrix</CardTitle>
          <p className="text-sm text-muted-foreground">
            {m.open} open · {m.closed} closed. Each cell counts open risks; hover to see them.
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-1">
            <div className="row-span-5 flex items-center justify-center">
              <span className="-rotate-90 whitespace-nowrap text-xs text-muted-foreground">Probability →</span>
            </div>
            {m.cells.map((c) => (
              <div
                key={`${c.probability}-${c.impact}`}
                role="img"
                aria-label={`Probability ${c.probability}, impact ${c.impact}, ${humanize(c.level)}: ${c.count} open risk${c.count === 1 ? "" : "s"}${c.risks.length ? ` (${c.risks.map((r) => r.code).join(", ")})` : ""}`}
                title={c.risks.map((r) => `${r.code} ${r.title}`).join("\n") || `${humanize(c.level)} · score ${c.score}`}
                className={cn("flex aspect-square flex-col items-center justify-center rounded text-center", LEVEL_CELL[c.level], c.count === 0 && "opacity-50", c.count > 0 && "ring-2 ring-foreground/70")}
              >
                <span className={cn("text-lg font-semibold tabular-nums", c.count === 0 && "text-muted-foreground")}>{c.count || ""}</span>
                <span className="text-[10px] text-muted-foreground">{c.score}</span>
              </div>
            ))}
            <div />
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="text-center text-xs text-muted-foreground">{i}</span>
            ))}
          </div>
          <p className="mt-1 text-center text-xs text-muted-foreground">Impact →</p>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Levels">
            {m.byLevel.map((l) => (
              <li key={l.key} className="flex items-center gap-1.5">
                <span className={cn("size-3 rounded-sm", LEVEL_CELL[l.key])} aria-hidden />
                {humanize(l.key)} <span className="font-semibold tabular-nums">{l.count}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Top open risks</CardTitle>
        </CardHeader>
        <CardContent>
          {m.top.length ? (
            <ol className="divide-y divide-border">
              {m.top.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-mono text-muted-foreground">{r.code}</span> {r.title}
                    <span className="block text-muted-foreground">{r.owner?.fullName ?? "No owner"}</span>
                  </span>
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span className="tabular-nums">{r.score}</span>
                    <Status value={r.level} />
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No open risks.</p>
          )}
          {m.byCategory.length ? (
            <p className="mt-3 text-sm text-muted-foreground">By category: {m.byCategory.map((c) => `${humanize(c.key)} ${c.count}`).join(" · ")}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

export function RiskView({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  return (
    <div className="grid gap-6">
      <RiskMatrix projectId={projectId} />
      <RegisterTable config={RISKS} projectId={projectId} readOnly={readOnly} />
    </div>
  );
}

// -------------------------------------------------------------- tracking

export function TrackingView({ projectId, readOnly }: { projectId: string; readOnly?: boolean }) {
  return (
    <div className="grid gap-8">
      <RegisterTable config={STATUS_REPORTS} projectId={projectId} readOnly={readOnly} />
      <RegisterTable config={ISSUES} projectId={projectId} readOnly={readOnly} />
      <RegisterTable config={CHANGE_REQUESTS} projectId={projectId} readOnly={readOnly} />
      <RegisterTable config={DECISIONS} projectId={projectId} readOnly={readOnly} />
    </div>
  );
}

// --------------------------------------------------------------- closure

type Closure = {
  projectStatus: string;
  workflow: { code: string; inReview: boolean } | null;
  closure: {
    id: string | null;
    finalReview: string | null;
    deliverablesVerified: boolean;
    uatSignedOffAt: string | null;
    uatSignedOffBy: { fullName: string } | null;
    handoverNotes: string | null;
    closureSummary: string | null;
    status: string;
    approvedAt: string | null;
    archivedAt: string | null;
  };
  checks: { key: string; label: string; detail: string; ok: boolean }[];
};

function ClosureForm({ projectId, c, editable }: { projectId: string; c: Closure["closure"]; editable: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    finalReview: c.finalReview ?? "",
    handoverNotes: c.handoverNotes ?? "",
    closureSummary: c.closureSummary ?? "",
    deliverablesVerified: c.deliverablesVerified,
    uatSignedOff: !!c.uatSignedOffAt,
  });
  const save = useMutation({
    mutationFn: () =>
      api.put(`/projects/${projectId}/closure`, {
        finalReview: v.finalReview || null,
        handoverNotes: v.handoverNotes || null,
        closureSummary: v.closureSummary || null,
        deliverablesVerified: v.deliverablesVerified,
        uatSignedOff: v.uatSignedOff,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["project-view", projectId, "closure"] }),
  });
  const area = "rounded-md border border-input bg-card p-3 text-base sm:text-sm disabled:opacity-60";
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Final project review" htmlFor="cl-review">
        <textarea id="cl-review" rows={4} className={area} disabled={!editable} value={v.finalReview} onChange={(e) => setV({ ...v, finalReview: e.target.value })} />
      </Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" disabled={!editable} checked={v.deliverablesVerified} onChange={(e) => setV({ ...v, deliverablesVerified: e.target.checked })} />
          <span>
            <span className="font-semibold">Final deliverables verified</span>
            <span className="block text-muted-foreground">Every deliverable checked against its acceptance criteria.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" disabled={!editable} checked={v.uatSignedOff} onChange={(e) => setV({ ...v, uatSignedOff: e.target.checked })} />
          <span>
            <span className="font-semibold">User acceptance signed off</span>
            <span className="block text-muted-foreground">
              {c.uatSignedOffAt ? `Recorded by ${c.uatSignedOffBy?.fullName ?? "—"} on ${formatDateTime(c.uatSignedOffAt)}` : "Saving records you as the signatory."}
            </span>
          </span>
        </label>
      </div>
      <Field label="Handover notes" htmlFor="cl-handover">
        <textarea id="cl-handover" rows={3} className={area} disabled={!editable} value={v.handoverNotes} onChange={(e) => setV({ ...v, handoverNotes: e.target.value })} />
      </Field>
      <Field label="Closure summary" htmlFor="cl-summary">
        <textarea id="cl-summary" rows={3} className={area} disabled={!editable} value={v.closureSummary} onChange={(e) => setV({ ...v, closureSummary: e.target.value })} />
      </Field>
      {save.isError ? <p className="text-sm text-destructive" role="alert">{errorText(save.error)}</p> : null}
      {save.isSuccess ? <p className="text-sm text-green-700 dark:text-green-400" role="status">Saved.</p> : null}
      {editable ? (
        <Button type="submit" className="w-fit" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : null} Save closure
        </Button>
      ) : null}
    </form>
  );
}

export function ClosureView({ projectId }: { projectId: string }) {
  const { can } = useCurrentUser();
  const qc = useQueryClient();
  const [comment, setComment] = useState("");
  const q = useQuery({ queryKey: ["project-view", projectId, "closure"], queryFn: async () => (await api.get<Closure>(`/projects/${projectId}/closure`)).data });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["project-view", projectId] });
    qc.invalidateQueries({ queryKey: ["project", projectId] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["document-map", projectId] });
  };
  const act = useMutation({
    mutationFn: (a: { path: string; body?: unknown }) => api.post(`/projects/${projectId}/${a.path}`, a.body),
    onSuccess: () => {
      setComment("");
      refresh();
    },
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <ErrorMessage error={q.error} />;
  const { closure: c, checks, projectStatus, workflow } = q.data;
  const archived = projectStatus === "ARCHIVED";

  return (
    <div className="grid gap-6">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Project closure</CardTitle>
            <Status value={c.status} />
          </CardHeader>
          <CardContent>
            <ClosureForm key={`${c.status}-${c.id}`} projectId={projectId} c={c} editable={c.status === "DRAFT" && !archived && can("closure:edit")} />
          </CardContent>
        </Card>
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Readiness</CardTitle>
              <p className="text-sm text-muted-foreground">Advisory checks; review them before submitting.</p>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2">
                {checks.map((ch) => (
                  <li key={ch.key} className="flex items-start gap-2 text-sm">
                    {ch.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-700 dark:text-green-400" aria-label="Done" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-orange-600" aria-label="Open" />}
                    <span>
                      {ch.label}
                      <span className="block text-muted-foreground">{ch.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Sign-off</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {workflow && c.status !== "APPROVED" && !archived ? (
                <p className="text-muted-foreground">Sign-off runs through workflow {workflow.code}; see Approval below.</p>
              ) : null}
              {c.status === "DRAFT" && !archived && !workflow ? (
                can("closure:submit") ? (
                  <Button className="w-fit" disabled={act.isPending} onClick={() => act.mutate({ path: "closure/submit" })}>
                    <Send /> Submit for closure approval
                  </Button>
                ) : (
                  <p className="text-muted-foreground">The project manager submits the closure for approval.</p>
                )
              ) : null}
              {c.status === "SUBMITTED" && !workflow ? (
                can("closure:approve") ? (
                  <>
                    <Field label="Comment (required to return)" htmlFor="cl-comment">
                      <Input id="cl-comment" value={comment} onChange={(e) => setComment(e.target.value)} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={act.isPending} onClick={() => act.mutate({ path: "closure/decision", body: { decision: "APPROVE", comment: comment || undefined } })}>
                        <CheckCircle2 /> Approve closure
                      </Button>
                      <Button variant="outline" disabled={act.isPending} onClick={() => act.mutate({ path: "closure/decision", body: { decision: "RETURN", comment } })}>
                        <Undo2 /> Return
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-muted-foreground">Waiting for the sponsor or an executive to approve.</p>
                )
              ) : null}
              {c.status === "APPROVED" ? (
                <>
                  <p>Approved {formatDateTime(c.approvedAt)}.</p>
                  {can("closure:approve") ? (
                    <Button
                      className="w-fit"
                      disabled={act.isPending}
                      onClick={() => {
                        if (window.confirm("Archive the project? It becomes read-only and its approved documents are archived.")) act.mutate({ path: "archive" });
                      }}
                    >
                      <Archive /> Archive project
                    </Button>
                  ) : null}
                </>
              ) : null}
              {archived ? <p>Archived {formatDateTime(c.archivedAt)}. Change the project status in Details to reopen it.</p> : null}
              {act.isError ? <p className="text-destructive" role="alert">{errorText(act.error)}</p> : null}
            </CardContent>
          </Card>
          {workflow && c.id ? (
            <ApprovalPanel entityType="CLOSURE" entityId={c.id} submitPath={`/projects/${projectId}/closure/submit`} readOnly={archived} onChanged={refresh} title="Closure approval" />
          ) : null}
        </div>
      </div>
      <RegisterTable config={LESSONS} projectId={projectId} readOnly={archived} />
    </div>
  );
}
