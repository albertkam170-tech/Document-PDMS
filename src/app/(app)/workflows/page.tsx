"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Undo2, X } from "lucide-react";
import { useState } from "react";
import { ErrorMessage, errorText, Pager, Spinner } from "@/components/pdms/common";
import { InstanceStatus, SubjectLink, WorkflowTimeline, type WfInstance } from "@/components/pdms/workflow";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { api, qs, type PageMeta } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils";

const STATUSES = [
  ["", "All statuses"],
  ["IN_PROGRESS", "In review"],
  ["APPROVED", "Approved"],
  ["REJECTED", "Rejected"],
  ["REVISION", "Revision requested"],
  ["CANCELLED", "Withdrawn"],
] as const;
const TYPES = [
  ["", "All types"],
  ["DOCUMENT", "Documents"],
  ["CHANGE_REQUEST", "Change requests"],
  ["BUDGET", "Budget lines"],
  ["PROJECT_STAGE", "Stage gates"],
  ["CLOSURE", "Project closure"],
] as const;

/** Where a running instance is: the current level and who it waits for. */
function waitingFor(i: WfInstance) {
  if (i.status !== "IN_PROGRESS") return null;
  const open = i.tasks.filter((t) => t.status === "PENDING");
  if (!open.length) return null;
  return { level: `${open[0]!.sequence}. ${open[0]!.levelName}`, who: open.map((t) => t.assignee.fullName).join(", "), overdue: open.some((t) => t.overdue) };
}

function InstanceDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const inst = useQuery({ queryKey: ["workflow-instance", id], queryFn: async () => (await api.get<WfInstance>(`/workflow-instances/${id}`)).data });
  const withdraw = useMutation({
    mutationFn: () => api.post(`/workflow-instances/${id}/cancel`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["workflow-instance", id] });
      qc.invalidateQueries({ queryKey: ["workflow-instances"] });
    },
  });
  const i = inst.data;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div className="grid gap-1">
          <CardTitle>{i ? <SubjectLink instance={i} /> : "Workflow"}</CardTitle>
          {i ? (
            <p className="text-sm text-muted-foreground">
              {i.entityLabel} · {i.project.code} · {i.workflow.code} v{i.workflow.version} · submitted by {i.startedBy.fullName}
            </p>
          ) : null}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4">
        {inst.isLoading ? <Spinner /> : null}
        {inst.isError ? <ErrorMessage error={inst.error} /> : null}
        {i ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <InstanceStatus status={i.status} />
              <span className="text-sm text-muted-foreground">
                {formatDateTime(i.startedAt)}
                {i.completedAt ? ` → ${formatDateTime(i.completedAt)}` : ""}
              </span>
            </div>
            <WorkflowTimeline instance={i} />
            {i.can?.withdraw ? (
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                disabled={withdraw.isPending}
                onClick={() => {
                  if (window.confirm("Withdraw this submission? Open approval tasks are cancelled and the record returns to draft.")) withdraw.mutate();
                }}
              >
                <Undo2 /> Withdraw
              </Button>
            ) : null}
            {withdraw.isError ? <p className="text-sm text-destructive" role="alert">{errorText(withdraw.error)}</p> : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default function WorkflowMonitorPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("IN_PROGRESS");
  const [entityType, setEntityType] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["workflow-instances", page, status, entityType, overdue],
    queryFn: () => api.get<WfInstance[]>(`/workflow-instances${qs({ page, pageSize: 20, status: status || undefined, entityType: entityType || undefined, overdue: overdue || undefined })}`),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];

  return (
    <div className="mx-auto grid max-w-[1400px] gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Workflow monitor</h1>
        <p className="text-muted-foreground">Every approval workflow in the projects you can see: where it is, who it waits for, and what is overdue.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Status" className="w-52" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          {STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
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
      <div className={selected ? "grid gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]" : "grid gap-5"}>
        <Card>
          <CardContent className="overflow-x-auto p-0">
            {list.isLoading ? <Spinner /> : null}
            {list.isError ? (
              <div className="p-4">
                <ErrorMessage error={list.error} />
              </div>
            ) : null}
            {list.data ? (
              <table className="w-full text-sm">
                <thead className="border-b border-border text-left text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Record</th>
                    <th className="px-4 py-3 font-semibold">Project</th>
                    <th className="px-4 py-3 font-semibold">Workflow</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Waiting for</th>
                    <th className="px-4 py-3 font-semibold">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        No workflows match these filters.
                      </td>
                    </tr>
                  ) : null}
                  {rows.map((i) => {
                    const w = waitingFor(i);
                    return (
                      <tr key={i.id} className="cursor-pointer border-b border-border last:border-0 hover:bg-muted" onClick={() => setSelected(i.id)} aria-selected={selected === i.id}>
                        <td className="px-4 py-3">
                          <button className="text-left font-semibold hover:underline" onClick={(e) => (e.stopPropagation(), setSelected(i.id))}>
                            {i.subject?.title ?? "Record removed"}
                          </button>
                          <p className="text-xs text-muted-foreground">{i.entityLabel}</p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{i.project.code}</td>
                        <td className="px-4 py-3">
                          {i.workflow.code} <span className="text-muted-foreground">v{i.workflow.version}</span>
                        </td>
                        <td className="px-4 py-3">
                          <InstanceStatus status={i.status} />
                        </td>
                        <td className="px-4 py-3">
                          {w ? (
                            <>
                              <p>{w.who}</p>
                              <p className="text-xs text-muted-foreground">
                                {w.level} {w.overdue ? <Badge tone="red">Overdue</Badge> : null}
                              </p>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatDateTime(i.startedAt)}
                          <p className="text-xs text-muted-foreground">{i.startedBy.fullName}</p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : null}
          </CardContent>
        </Card>
        {selected ? <InstanceDetail id={selected} onClose={() => setSelected(null)} /> : null}
      </div>
      {list.data?.meta ? <Pager meta={list.data.meta as PageMeta} page={page} setPage={setPage} busy={list.isFetching} noun="workflow" /> : null}
    </div>
  );
}
