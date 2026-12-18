"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Send } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { formatDate, humanize } from "@/lib/utils";
import { ErrorMessage, errorText, Spinner } from "./common";
import { Progress, StageStatus, STAGE_STATUSES } from "./status";
import type { MapStage } from "./types";

type Stage = Omit<MapStage, "documents">;
type Draft = { status: string; plannedStart: string; plannedEnd: string; actualStart: string; actualEnd: string; remarks: string };

const toDraft = (s: Stage): Draft => ({
  status: s.status,
  plannedStart: s.plannedStart ?? "",
  plannedEnd: s.plannedEnd ?? "",
  actualStart: s.actualStart ?? "",
  actualEnd: s.actualEnd ?? "",
  remarks: s.remarks ?? "",
});

function StageRow({ stage, projectId, canEdit, canApprove, canSubmit }: { stage: Stage; projectId: string; canEdit: boolean; canApprove: boolean; canSubmit: boolean }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const gate = useMutation({
    mutationFn: () => api.post(`/stages/${stage.id}/submit`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stages", projectId] });
      qc.invalidateQueries({ queryKey: ["project", projectId] });
      qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => window.alert(errorText(e)),
  });
  const save = useMutation({
    mutationFn: (d: Draft) =>
      api.put(`/stages/${stage.id}`, {
        status: d.status,
        plannedStart: d.plannedStart || null,
        plannedEnd: d.plannedEnd || null,
        actualStart: d.actualStart || null,
        actualEnd: d.actualEnd || null,
        remarks: d.remarks || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stages", projectId] });
      qc.invalidateQueries({ queryKey: ["document-map", projectId] });
      qc.invalidateQueries({ queryKey: ["project", projectId] });
      setDraft(null);
    },
  });
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft((d) => (d ? { ...d, [k]: e.target.value } : d));
  const name = stage.lifecycleStage.name;

  if (draft) {
    return (
      <tr className="border-b border-border bg-muted/40 align-top">
        <td className="py-3 pr-3 font-semibold">{name}</td>
        <td className="py-3 pr-3">
          <Select aria-label={`${name} status`} value={draft.status} onChange={set("status")}>
            {STAGE_STATUSES.filter((s) => s !== "APPROVED" || canApprove || stage.status === "APPROVED").map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </td>
        <td className="py-3 pr-3">
          <div className="grid gap-1">
            <Input type="date" aria-label={`${name} planned start`} value={draft.plannedStart} onChange={set("plannedStart")} />
            <Input type="date" aria-label={`${name} planned end`} value={draft.plannedEnd} onChange={set("plannedEnd")} />
          </div>
        </td>
        <td className="py-3 pr-3">
          <div className="grid gap-1">
            <Input type="date" aria-label={`${name} actual start`} value={draft.actualStart} onChange={set("actualStart")} />
            <Input type="date" aria-label={`${name} actual end`} value={draft.actualEnd} onChange={set("actualEnd")} />
          </div>
        </td>
        <td className="py-3 pr-3" colSpan={2}>
          <Input aria-label={`${name} remarks`} placeholder="Remarks" value={draft.remarks} onChange={set("remarks")} />
          {save.isError ? <p className="mt-1 text-sm text-destructive" role="alert">{errorText(save.error)}</p> : null}
          <div className="mt-2 flex gap-2">
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(draft)}>
              {save.isPending ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-b border-border last:border-0">
      <td className="py-3 pr-3">
        <p className="font-semibold">{name}</p>
        {stage.remarks ? <p className="text-muted-foreground">{stage.remarks}</p> : null}
      </td>
      <td className="py-3 pr-3">
        <StageStatus status={stage.status} />
      </td>
      <td className="py-3 pr-3 whitespace-nowrap">
        {formatDate(stage.plannedStart)} – {formatDate(stage.plannedEnd)}
      </td>
      <td className="py-3 pr-3 whitespace-nowrap">
        {formatDate(stage.actualStart)} – {formatDate(stage.actualEnd)}
      </td>
      <td className="w-40 py-3 pr-3">
        <Progress value={stage.summary.completionPct} />
      </td>
      <td className="py-3 text-right whitespace-nowrap">
        {canSubmit && (stage.status === "IN_PROGRESS" || stage.status === "NOT_STARTED") ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={gate.isPending}
            onClick={() => window.confirm(`Submit the ${name} stage gate for approval?`) && gate.mutate()}
          >
            <Send /> Submit gate
          </Button>
        ) : null}
        {canEdit ? (
          <Button variant="ghost" size="sm" aria-label={`Edit ${name}`} onClick={() => setDraft(toDraft(stage))}>
            <Pencil /> Edit
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

export function ProjectStages({ projectId }: { projectId: string }) {
  const { can } = useCurrentUser();
  const qc = useQueryClient();
  const stages = useQuery({ queryKey: ["stages", projectId], queryFn: async () => (await api.get<Stage[]>(`/projects/${projectId}/stages`)).data });
  const lifecycle = useQuery({
    queryKey: ["lifecycle-stages"],
    queryFn: async () => (await api.get<{ id: string; name: string }[]>("/lifecycle-stages")).data,
    staleTime: 5 * 60_000,
  });
  // Stages activated in Administration after this project was created.
  const have = new Set((stages.data ?? []).map((s) => s.lifecycleStage.id));
  const missing = (lifecycle.data ?? []).filter((l) => !have.has(l.id));
  const sync = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/stages`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stages", projectId] });
      qc.invalidateQueries({ queryKey: ["document-map", projectId] });
    },
  });
  if (stages.isLoading) return <Spinner />;
  if (stages.isError) return <ErrorMessage error={stages.error} fallback="Could not load stages." />;
  return (
    <div className="grid gap-2">
      {missing.length && can("lifecycle:edit") ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/40 p-3 text-sm">
          <span>
            {missing.length === 1 ? "A lifecycle stage was" : `${missing.length} lifecycle stages were`} added after this project was created: {missing.map((m) => m.name).join(", ")}.
          </span>
          <Button size="sm" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
            {sync.isPending ? <Loader2 className="animate-spin" /> : null} Add to this project
          </Button>
          {sync.isError ? <ErrorMessage error={sync.error} /> : null}
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-border text-left text-muted-foreground">
            <tr>
              <th className="py-2 pr-3 font-semibold">Stage</th>
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 pr-3 font-semibold">Planned</th>
              <th className="py-2 pr-3 font-semibold">Actual</th>
              <th className="py-2 pr-3 font-semibold">Documents approved</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {stages.data?.map((s) => (
              <StageRow key={s.id} stage={s} projectId={projectId} canEdit={can("lifecycle:edit")} canApprove={can("lifecycle:approve")} canSubmit={can("lifecycle:submit")} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Starting a stage fills its actual start; approving or closing it fills its actual end. Submit gate sends the stage through the stage-gate workflow when one is active (track it in the approval inbox and workflow monitor); otherwise it becomes pending approval for someone with lifecycle:approve.
      </p>
    </div>
  );
}
