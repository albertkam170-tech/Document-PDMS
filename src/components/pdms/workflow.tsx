"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, CircleSlash, Clock, Loader2, RotateCcw, Send, Undo2, UserRoundCog, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/label";
import { api } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";
import { errorText, Spinner } from "./common";
import { UserPicker } from "./pickers";
import type { Tone } from "./types";

type Person = { id: string; fullName: string; email?: string };

export type WfTask = {
  id: string;
  sequence: number;
  levelName: string;
  approvalMode: string;
  status: string;
  assignee: Person;
  delegatedFrom: Person | null;
  dueAt: string | null;
  overdue: boolean;
  actedAt: string | null;
  comment: string | null;
};

export type WfInstance = {
  id: string;
  status: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  subject: { title: string; subtitle: string | null; link: string; status: string } | null;
  workflow: { id: string; code: string; name: string; version: number };
  project: { id: string; code: string; name: string };
  startedBy: Person;
  startedAt: string;
  completedAt: string | null;
  currentSequence: number;
  tasks: WfTask[];
  levels?: { sequence: number; name: string; approvalMode: string; slaHours: number | null; conditionText: string | null }[];
  can?: { withdraw: boolean };
};

const INSTANCE_TONE: Record<string, Tone> = { IN_PROGRESS: "blue", APPROVED: "green", REJECTED: "red", REVISION: "orange", CANCELLED: "gray" };
export const InstanceStatus = ({ status }: { status: string }) => (
  <Badge tone={INSTANCE_TONE[status] ?? "gray"}>{status === "IN_PROGRESS" ? "In review" : status === "REVISION" ? "Revision requested" : humanize(status)}</Badge>
);

const TASK_ICON: Record<string, { icon: typeof Circle; cls: string; label: string }> = {
  PENDING: { icon: Clock, cls: "text-blue-600 dark:text-blue-400", label: "Waiting" },
  APPROVED: { icon: CheckCircle2, cls: "text-green-600 dark:text-green-400", label: "Approved" },
  REJECTED: { icon: XCircle, cls: "text-red-600 dark:text-red-400", label: "Rejected" },
  REVISION: { icon: RotateCcw, cls: "text-orange-600 dark:text-orange-400", label: "Revision requested" },
  SKIPPED: { icon: CircleSlash, cls: "text-muted-foreground", label: "Skipped" },
  CANCELLED: { icon: Circle, cls: "text-muted-foreground", label: "Not needed" },
};

/**
 * Level-by-level timeline of one instance. Tasks are grouped by level; a
 * level that was reopened (return to previous) shows each round in order.
 */
export function WorkflowTimeline({ instance }: { instance: WfInstance }) {
  const bySeq = new Map<number, WfTask[]>();
  for (const t of instance.tasks) bySeq.set(t.sequence, [...(bySeq.get(t.sequence) ?? []), t]);
  const levels =
    instance.levels ??
    [...bySeq.keys()].sort((a, b) => a - b).map((sequence) => ({ sequence, name: bySeq.get(sequence)![0]!.levelName, approvalMode: bySeq.get(sequence)![0]!.approvalMode, slaHours: null, conditionText: null }));

  return (
    <ol className="grid gap-3">
      {levels.map((l) => {
        const tasks = bySeq.get(l.sequence) ?? [];
        const current = instance.status === "IN_PROGRESS" && l.sequence === instance.currentSequence;
        return (
          <li key={l.sequence} className={cn("rounded-md border border-border p-3", current && "border-primary ring-1 ring-primary")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">
                {l.sequence}. {l.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {l.approvalMode === "ANY" ? "Any one approver" : l.approvalMode === "MAJORITY" ? "Majority" : "All approvers"}
                {l.slaHours ? ` · SLA ${l.slaHours} h` : ""}
              </p>
            </div>
            {l.conditionText ? <p className="text-xs text-muted-foreground">Only when {l.conditionText}</p> : null}
            {tasks.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">Not reached</p>
            ) : (
              <ul className="mt-2 grid gap-2">
                {tasks.map((t) => {
                  const s = TASK_ICON[t.status] ?? TASK_ICON.PENDING!;
                  const Icon = s.icon;
                  return (
                    <li key={t.id} className="flex gap-2 text-sm">
                      <Icon className={cn("mt-0.5 size-4 shrink-0", s.cls)} aria-hidden />
                      <div className="min-w-0">
                        <p>
                          <span className="font-semibold">{t.status === "SKIPPED" ? s.label : t.assignee.fullName}</span>
                          {t.status !== "SKIPPED" ? <span className="text-muted-foreground"> · {s.label}</span> : null}
                          {t.delegatedFrom ? <span className="text-muted-foreground"> · delegated by {t.delegatedFrom.fullName}</span> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t.actedAt && t.status !== "SKIPPED" ? formatDateTime(t.actedAt) : null}
                          {t.status === "PENDING" && t.dueAt ? (
                            <span className={cn(t.overdue && "font-semibold text-destructive")}>
                              {t.overdue ? "Overdue since " : "Due "}
                              {formatDateTime(t.dueAt)}
                            </span>
                          ) : null}
                        </p>
                        {t.comment ? <p className="whitespace-pre-wrap text-sm">{t.comment}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Comment + Approve / Request revision / Reject / Delegate for one open task. */
export function DecisionForm({ task, onDone }: { task: { id: string }; onDone: (result: string) => void }) {
  const [comment, setComment] = useState("");
  const [delegateTo, setDelegateTo] = useState("");
  const [mode, setMode] = useState<"decide" | "delegate">("decide");
  const [missing, setMissing] = useState(false);
  const act = useMutation({
    mutationFn: async (decision: "approve" | "reject" | "revision" | "delegate") => {
      const body = decision === "delegate" ? { userId: delegateTo, comment: comment || null } : { comment: comment || null };
      const r = await api.post<{ result?: string }>(`/approvals/${task.id}/${decision}`, body);
      return r.data.result ?? (decision === "delegate" ? "DELEGATED" : "DONE");
    },
    onSuccess: (result) => {
      setComment("");
      onDone(result);
    },
  });
  const needComment = (d: "reject" | "revision") => {
    if (comment.trim().length < 3) {
      setMissing(true);
      return;
    }
    setMissing(false);
    act.mutate(d);
  };
  const area = "rounded-md border border-input bg-card p-3 text-base sm:text-sm aria-[invalid=true]:border-destructive";

  return (
    <div className="grid gap-3">
      <Field label="Comment" htmlFor="wf-comment" hint={mode === "decide" ? "Required when you reject or request a revision" : "Optional note for the new approver"}>
        <textarea id="wf-comment" rows={3} className={area} aria-invalid={missing} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={5000} />
      </Field>
      {missing ? <p className="text-sm text-destructive" role="alert">Say what needs to change, so the submitter knows what to do.</p> : null}
      {mode === "delegate" ? (
        <Field label="Delegate to" htmlFor="wf-delegate">
          <UserPicker id="wf-delegate" value={delegateTo} onChange={setDelegateTo} allowEmpty={false} />
        </Field>
      ) : null}
      {act.isError ? <p className="text-sm text-destructive" role="alert">{errorText(act.error)}</p> : null}
      {mode === "decide" ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={act.isPending} onClick={() => act.mutate("approve")}>
            {act.isPending && act.variables === "approve" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Approve
          </Button>
          <Button variant="outline" disabled={act.isPending} onClick={() => needComment("revision")}>
            <RotateCcw /> Request revision
          </Button>
          <Button variant="destructive" disabled={act.isPending} onClick={() => needComment("reject")}>
            <XCircle /> Reject
          </Button>
          <Button variant="ghost" disabled={act.isPending} onClick={() => setMode("delegate")}>
            <UserRoundCog /> Delegate
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button disabled={act.isPending || !delegateTo} onClick={() => act.mutate("delegate")}>
            {act.isPending ? <Loader2 className="animate-spin" /> : <UserRoundCog />} Delegate
          </Button>
          <Button variant="outline" onClick={() => setMode("decide")}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

type EntityHistory = {
  governedBy: { id: string; code: string; name: string; version: number; levels: number } | null;
  canSubmit: boolean;
  blocker: string | null;
  instances: WfInstance[];
};

/**
 * Approval panel for a record's detail page: which workflow applies, a
 * Submit button, the running instance's timeline with Withdraw, and earlier
 * rounds. `submitPath` is the record's submit endpoint.
 */
export function ApprovalPanel({
  entityType,
  entityId,
  submitPath,
  onChanged,
  title = "Approval",
  readOnly,
}: {
  entityType: string;
  entityId: string;
  submitPath: string;
  onChanged?: () => void;
  title?: string;
  readOnly?: boolean;
}) {
  const qc = useQueryClient();
  const key = ["wf-entity", entityType, entityId];
  const hist = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<EntityHistory>(`/workflow-instances/entity?entityType=${entityType}&entityId=${entityId}`)).data,
  });
  const [comment, setComment] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["approvals"] });
    onChanged?.();
  };
  const submit = useMutation({ mutationFn: () => api.post(submitPath, { comment: comment || null }), onSuccess: () => (setComment(""), refresh()) });
  const withdraw = useMutation({ mutationFn: (id: string) => api.post(`/workflow-instances/${id}/cancel`, {}), onSuccess: refresh });

  const h = hist.data;
  const open = h?.instances.find((i) => i.status === "IN_PROGRESS");
  const past = h?.instances.filter((i) => i !== open) ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {h ? (
          <p className="text-sm text-muted-foreground">
            {h.governedBy ? `Workflow ${h.governedBy.name} (${h.governedBy.code} v${h.governedBy.version}, ${h.governedBy.levels} levels)` : "No active workflow covers this record."}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-4">
        {hist.isLoading ? <Spinner /> : null}
        {hist.isError ? <p className="text-sm text-destructive" role="alert">{errorText(hist.error)}</p> : null}
        {open ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <InstanceStatus status={open.status} />
              <span className="text-xs text-muted-foreground">
                Submitted {formatDateTime(open.startedAt)} by {open.startedBy.fullName}
              </span>
            </div>
            <WorkflowTimeline instance={open} />
            {open.can?.withdraw && !readOnly ? (
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                disabled={withdraw.isPending}
                onClick={() => {
                  if (window.confirm("Withdraw this submission? Open approval tasks are cancelled.")) withdraw.mutate(open.id);
                }}
              >
                <Undo2 /> Withdraw
              </Button>
            ) : null}
            {withdraw.isError ? <p className="text-sm text-destructive" role="alert">{errorText(withdraw.error)}</p> : null}
          </div>
        ) : h && !readOnly ? (
          h.canSubmit ? (
            <div className="grid gap-2">
              <Field label="Note for the approvers" htmlFor={`sub-${entityId}`}>
                <textarea id={`sub-${entityId}`} rows={2} className="rounded-md border border-input bg-card p-3 text-base sm:text-sm" value={comment} onChange={(e) => setComment(e.target.value)} />
              </Field>
              {submit.isError ? <p className="text-sm text-destructive" role="alert">{errorText(submit.error)}</p> : null}
              <Button className="w-fit" disabled={submit.isPending} onClick={() => submit.mutate()}>
                {submit.isPending ? <Loader2 className="animate-spin" /> : <Send />} Submit for approval
              </Button>
            </div>
          ) : h.blocker ? (
            <p className="text-sm text-muted-foreground">{h.blocker}</p>
          ) : null
        ) : null}
        {past.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Earlier rounds ({past.length})</summary>
            <div className="mt-3 grid gap-4">
              {past.map((i) => (
                <div key={i.id} className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <InstanceStatus status={i.status} />
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(i.startedAt)} → {formatDateTime(i.completedAt)} · {i.workflow.code} v{i.workflow.version}
                    </span>
                  </div>
                  <WorkflowTimeline instance={i} />
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function SubjectLink({ instance }: { instance: Pick<WfInstance, "subject" | "entityLabel" | "project"> }) {
  return instance.subject ? (
    <Link href={instance.subject.link} className="font-semibold text-primary hover:underline">
      {instance.subject.title}
    </Link>
  ) : (
    <span className="text-muted-foreground">{instance.entityLabel} (removed)</span>
  );
}
