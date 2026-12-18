"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorMessage, Pager, Spinner } from "@/components/pdms/common";
import { Health, Priority, Progress, ProjectStatus, PROJECT_STATUSES } from "@/components/pdms/status";
import type { Project } from "@/components/pdms/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounced } from "@/hooks/use-debounced";
import { api, qs } from "@/lib/api-client";
import { formatDate, humanize } from "@/lib/utils";

export default function ProjectsPage() {
  // Filters can arrive in the URL (drill-down links from the dashboard and reports).
  return (
    <Suspense fallback={<Spinner />}>
      <ProjectsPageInner />
    </Suspense>
  );
}

function ProjectsPageInner() {
  const params = useSearchParams();
  const { can } = useCurrentUser();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(() => params.get("status") ?? "");
  const [page, setPage] = useState(1);
  const q = useDebounced(search);

  const projects = useQuery({
    queryKey: ["projects", { q, status, page }],
    queryFn: () => api.get<Project[]>(`/projects${qs({ q, status, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  const rows = projects.data?.data ?? [];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Projects</h1>
          <p className="text-muted-foreground">Portfolio of projects you can access, with document completion.</p>
        </div>
        {can("project:create") ? (
          <Button asChild>
            <Link href="/projects/new">
              <Plus /> New project
            </Link>
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="grid gap-4 pt-5">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search projects"
                placeholder="Search code or name"
                className="pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <Select
              aria-label="Status"
              className="w-44"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </div>

          {projects.isError ? (
            <ErrorMessage error={projects.error} fallback="Could not load projects." />
          ) : projects.isLoading ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {q || status ? "No projects match." : "No projects yet."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="border-b border-border text-left text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Project</th>
                    <th className="py-2 pr-3 font-semibold">Manager</th>
                    <th className="py-2 pr-3 font-semibold">Stage</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold">Health</th>
                    <th className="py-2 pr-3 font-semibold">Priority</th>
                    <th className="py-2 pr-3 font-semibold">Planned</th>
                    <th className="w-44 py-2 font-semibold">Documents approved</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="py-3 pr-3">
                        <Link href={`/projects/${p.id}`} className="font-semibold text-primary hover:underline">
                          {p.code}
                        </Link>
                        <p>{p.name}</p>
                      </td>
                      <td className="py-3 pr-3">{p.manager?.fullName ?? "—"}</td>
                      <td className="py-3 pr-3">{humanize(p.currentStageCode)}</td>
                      <td className="py-3 pr-3">
                        <ProjectStatus status={p.status} />
                      </td>
                      <td className="py-3 pr-3">
                        <Health value={p.health} />
                      </td>
                      <td className="py-3 pr-3">
                        <Priority value={p.priority} />
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap text-muted-foreground">
                        {formatDate(p.plannedStart)} – {formatDate(p.plannedEnd)}
                      </td>
                      <td className="py-3">
                        <Progress value={p.completionPct} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {projects.data?.meta ? <Pager meta={projects.data.meta} page={page} setPage={setPage} busy={projects.isFetching} noun="project" /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
