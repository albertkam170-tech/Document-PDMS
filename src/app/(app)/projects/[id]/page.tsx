"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorMessage, errorText, Spinner } from "@/components/pdms/common";
import { DocumentMapView } from "@/components/pdms/document-map";
import { ProjectForm } from "@/components/pdms/project-form";
import { ProjectStages } from "@/components/pdms/project-stages";
import { ProjectTeam } from "@/components/pdms/project-team";
import { ClosureView, RiskView, ScopeView, TrackingView } from "@/components/pdms/project-areas";
import { CostView } from "@/components/pdms/cost-view";
import { ScheduleView } from "@/components/pdms/schedule-view";
import { Health, Priority, Progress, ProjectStatus } from "@/components/pdms/status";
import type { Project } from "@/components/pdms/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn, formatDate, formatMoney, humanize } from "@/lib/utils";

const TABS = [
  { id: "map", label: "Document map", perm: "document:view" },
  { id: "stages", label: "Stages", perm: "lifecycle:view" },
  { id: "scope", label: "Scope", perm: "scope:view" },
  { id: "schedule", label: "Schedule", perm: "schedule:view" },
  { id: "cost", label: "Cost", perm: "budget:view" },
  { id: "risk", label: "Risk", perm: "risk:view" },
  { id: "tracking", label: "Tracking", perm: "tracking:view" },
  { id: "closure", label: "Closure", perm: "closure:view" },
  { id: "team", label: "Team & stakeholders", perm: "project:view" },
  { id: "details", label: "Details", perm: "project:view" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function Text({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="grid gap-1">
      <h3 className="text-sm font-semibold text-muted-foreground">{label}</h3>
      <p className="whitespace-pre-wrap">{value || "—"}</p>
    </div>
  );
}

function Details({ project }: { project: Project }) {
  const { can } = useCurrentUser();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const remove = useMutation({ mutationFn: () => api.del(`/projects/${project.id}`), onSuccess: () => router.push("/projects") });

  if (editing) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Edit project</CardTitle>
        </CardHeader>
        <CardContent>
          <ProjectForm project={project} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
        <CardTitle>Project details</CardTitle>
        <div className="flex gap-2">
          {can("project:edit") ? (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          ) : null}
          {can("project:delete") ? (
            <Button
              variant="outline"
              size="sm"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(`Delete project ${project.code}? It disappears from lists; its records stay in the audit trail.`)) remove.mutate();
              }}
            >
              <Trash2 /> Delete
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid gap-6">
        {remove.isError ? <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p> : null}
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Manager">{project.manager?.fullName ?? "—"}</Detail>
          <Detail label="Sponsor">{project.sponsor?.fullName ?? "—"}</Detail>
          <Detail label="Department">{project.department?.name ?? "—"}</Detail>
          <Detail label="Category">{project.category?.name ?? "—"}</Detail>
          <Detail label="Planned">
            {formatDate(project.plannedStart)} – {formatDate(project.plannedEnd)}
          </Detail>
          <Detail label="Actual">
            {formatDate(project.actualStart)} – {formatDate(project.actualEnd)}
          </Detail>
          <Detail label="Budget">{formatMoney(project.budgetAmount, project.currency)}</Detail>
          <Detail label="Template">{project.template?.name ?? "—"}</Detail>
        </dl>
        <div className="grid gap-4 lg:grid-cols-3">
          <Text label="Description" value={project.description} />
          <Text label="Objectives" value={project.objectives} />
          <Text label="Business justification" value={project.businessJustification} />
        </div>
      </CardContent>
    </Card>
  );
}

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useCurrentUser();
  // ?tab=cost etc. (links from the approval inbox). The first render is a spinner on server and client alike, so reading location here cannot cause a hydration mismatch.
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window === "undefined") return "map";
    const t = new URLSearchParams(window.location.search).get("tab");
    return TABS.some((x) => x.id === t) ? (t as Tab) : "map";
  });
  const project = useQuery({ queryKey: ["project", id], queryFn: async () => (await api.get<Project>(`/projects/${id}`)).data });

  if (project.isLoading) return <Spinner />;
  if (project.isError || !project.data) {
    return (
      <div className="mx-auto grid max-w-3xl gap-3">
        <ErrorMessage error={project.error} fallback="Could not load the project." />
        <Link href="/projects" className="text-primary hover:underline">
          Back to projects
        </Link>
      </div>
    );
  }
  const p = project.data;
  const archived = p.status === "ARCHIVED";

  return (
    <div className="mx-auto grid max-w-[1600px] gap-5">
      <div className="grid gap-3">
        <Link href="/projects" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Projects
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <p className="text-sm font-semibold text-muted-foreground">{p.code}</p>
            <h1 className="text-2xl font-semibold">{p.name}</h1>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <ProjectStatus status={p.status} />
              <Priority value={p.priority} />
              <Health value={p.health} />
              <span className="text-muted-foreground">Current stage: {humanize(p.currentStageCode)}</span>
            </div>
          </div>
          <div className="w-64">
            <p className="mb-1 text-sm text-muted-foreground">Required documents approved</p>
            <Progress value={p.completionPct} />
          </div>
        </div>
      </div>

      <div role="tablist" aria-label="Project sections" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border">
        {TABS.filter((t) => can(t.perm)).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-semibold",
              tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "map" ? <DocumentMapView projectId={p.id} /> : null}
        {tab === "stages" ? <ProjectStages projectId={p.id} /> : null}
        {tab === "scope" ? <ScopeView projectId={p.id} readOnly={archived} /> : null}
        {tab === "schedule" ? <ScheduleView projectId={p.id} readOnly={archived} /> : null}
        {tab === "cost" ? <CostView projectId={p.id} readOnly={archived} /> : null}
        {tab === "risk" ? <RiskView projectId={p.id} readOnly={archived} /> : null}
        {tab === "tracking" ? <TrackingView projectId={p.id} readOnly={archived} /> : null}
        {tab === "closure" ? <ClosureView projectId={p.id} /> : null}
        {tab === "team" ? <ProjectTeam projectId={p.id} /> : null}
        {tab === "details" ? <Details project={p} /> : null}
      </div>
    </div>
  );
}
