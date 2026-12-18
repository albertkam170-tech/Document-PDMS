"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Inbox } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorMessage, Pager, Spinner } from "@/components/pdms/common";
import { DecisionForm, WorkflowTimeline, type WfInstance } from "@/components/pdms/workflow";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { api, qs, type PageMeta } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";

type PendingTask = {
  id: string;
  sequence: number;
  levelName: string;
  dueAt: string | null;
  overdue: boolean;
  createdAt: string;
  delegatedFrom: { fullName: string } | null;
  instanceId: string;
  entityType: string;
  entityLabel: string;
  subject: { title: string; subtitle: string | null; link: string; status: string } | null;
  workflow: { code: string; name: string; version: number };
  project: { id: string; code: string; name: string };
  startedBy: { fullName: string };
  startedAt: string;
};

const TYPES = [
  ["", "All types"],
  ["DOCUMENT", "Documents"],
  ["CHANGE_REQUEST", "Change requests"],
  ["BUDGET", "Budget lines"],
  ["PROJECT_STAGE", "Stage gates"],
  ["CLOSURE", "Project closure"],
] as const;

function Detail({ task, onDone }: { task: PendingTask; onDone: (msg: string) => void }) {
  const inst = useQuery({ queryKey: ["approvals", "instance", task.instanceId], queryFn: async () => (await api.get<WfInstance>(`/workflow-instances/${task.instanceId}`)).data });
  return (
    <Card>
      <CardHeader>
        <p className="text-sm font-semibold text-muted-foreground">
          {task.entityLabel} · {task.project.code}
        </p>
        <CardTitle className="text-xl">{task.subject?.title ?? "Record removed"}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {task.subject?.subtitle ? `${task.subject.subtitle} · ` : ""}Submitted by {task.startedBy.fullName} on {formatDateTime(task.startedAt)}
        </p>
        {task.subject ? (
          <Link href={task.subject.link} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary hover:underline">
            Open the {task.entityLabel.toLowerCase()} <ExternalLink className="size-3.5" />
          </Link>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="rounded-md bg-muted p-3 text-sm">
          <p className="font-semibold">
            Your level: {task.sequence}. {task.levelName}
          </p>
          <p className="text-muted-foreground">
            {task.workflow.name} ({task.workflow.code} v{task.workflow.version})
            {task.dueAt ? ` · ${task.overdue ? "overdue since" : "due"} ${formatDateTime(task.dueAt)}` : ""}
          </p>
        </div>
        <DecisionForm
          task={task}
          onDone={(r) =>
            onDone(
              r === "APPROVED"
                ? "Approved. The workflow is complete."
                : r === "NEXT_LEVEL"
                  ? "Approved. It is now with the next level."
                  : r === "PENDING"
                    ? "Approved. Waiting for the other approvers of this level."
                    : r === "DELEGATED"
                      ? "Delegated."
                      : r === "REJECTED"
                        ? "Rejected."
                        : "Returned for changes.",
            )
          }
        />
        <div className="grid gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Progress</h3>
          {inst.isLoading ? <Spinner /> : inst.data ? <WorkflowTimeline instance={inst.data} /> : <ErrorMessage error={inst.error} />}
        </div>
      </CardContent>
    </Card>
  );
}

export default function ApprovalInboxPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["approvals", "pending", page, entityType, overdue],
    queryFn: async () => api.get<PendingTask[]>(`/approvals/pending${qs({ page, pageSize: 20, entityType: entityType || undefined, overdue: overdue || undefined })}`),
    placeholderData: keepPreviousData,
  });
  const tasks = list.data?.data ?? [];
  const current = tasks.find((t) => t.id === selected) ?? null;

  return (
    <div className="mx-auto grid max-w-[1400px] gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Approval inbox</h1>
        <p className="text-muted-foreground">Submissions waiting for your decision, oldest due first.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Type" className="w-52" value={entityType} onChange={(e) => (setEntityType(e.target.value), setPage(1))}>
          {TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={overdue} onChange={(e) => (setOverdue(e.target.checked), setPage(1))} /> Overdue only
        </label>
      </div>
      {notice ? (
        <p role="status" className="rounded-md border border-green-600/40 bg-green-50 p-3 text-sm text-green-800 dark:bg-green-950/40 dark:text-green-300">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          {list.isLoading ? <Spinner /> : null}
          {list.isError ? <ErrorMessage error={list.error} /> : null}
          {list.data && tasks.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
                <Inbox className="size-8" aria-hidden />
                <p>Nothing is waiting for you.</p>
              </CardContent>
            </Card>
          ) : null}
          <ul className="grid gap-2">
            {tasks.map((t) => (
              <li key={t.id}>
                <button
                  className={cn(
                    "grid w-full gap-1 rounded-md border border-border bg-card p-3 text-left hover:bg-muted",
                    t.id === current?.id && "border-primary ring-1 ring-primary",
                  )}
                  onClick={() => (setSelected(t.id), setNotice(null))}
                  aria-pressed={t.id === current?.id}
                >
                  <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                    {t.entityLabel} · {t.project.code}
                    {t.overdue ? <Badge tone="red">Overdue</Badge> : null}
                    {t.delegatedFrom ? <Badge tone="gray">From {t.delegatedFrom.fullName}</Badge> : null}
                  </span>
                  <span className="font-semibold">{t.subject?.title ?? "Record removed"}</span>
                  <span className="text-sm text-muted-foreground">
                    Level {t.sequence} · {t.levelName} · {t.dueAt ? `due ${formatDateTime(t.dueAt)}` : `since ${formatDateTime(t.createdAt)}`}
                  </span>
                  {t.subject ? <span className="text-xs text-muted-foreground">Status: {humanize(t.subject.status)}</span> : null}
                </button>
              </li>
            ))}
          </ul>
          {list.data?.meta && (list.data.meta as PageMeta).totalPages > 1 ? (
            <Pager meta={list.data.meta as PageMeta} page={page} setPage={setPage} busy={list.isFetching} noun="task" />
          ) : null}
        </div>
        <div>
          {current ? (
            <Detail
              key={current.id}
              task={current}
              onDone={(msg) => {
                setNotice(msg);
                setSelected(null);
                qc.invalidateQueries({ queryKey: ["approvals"] });
                qc.invalidateQueries({ queryKey: ["wf-entity"] });
              }}
            />
          ) : tasks.length ? (
            <Card>
              <CardContent className="py-10 text-center text-muted-foreground">Choose a task to review it.</CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
