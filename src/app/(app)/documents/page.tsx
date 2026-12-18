"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorMessage, Pager, Spinner } from "@/components/pdms/common";
import { DocStatus, DOCUMENT_STATUSES } from "@/components/pdms/status";
import type { DocumentRow, LifecycleStage, Project } from "@/components/pdms/types";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useDebounced } from "@/hooks/use-debounced";
import { api, qs } from "@/lib/api-client";
import { formatDate, formatDateTime, humanize } from "@/lib/utils";

export default function DocumentsPage() {
  // Filters can arrive in the URL (drill-down links from the dashboard and reports).
  return (
    <Suspense fallback={<Spinner />}>
      <DocumentsPageInner />
    </Suspense>
  );
}

function DocumentsPageInner() {
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const [projectId, setProjectId] = useState(() => params.get("projectId") ?? "");
  const [stage, setStage] = useState(() => params.get("stage") ?? "");
  const [status, setStatus] = useState(() => params.get("status") ?? "");
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  const docs = useQuery({
    queryKey: ["documents", { q, projectId, stage, status, mine, page }],
    queryFn: () => api.get<DocumentRow[]>(`/documents${qs({ q, projectId, stage, status, mine: mine || undefined, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const projects = useQuery({
    queryKey: ["projects", "options"],
    queryFn: async () => (await api.get<Project[]>("/projects?pageSize=100&sort=code:asc")).data,
  });
  const stages = useQuery({ queryKey: ["lifecycle-stages"], queryFn: async () => (await api.get<LifecycleStage[]>("/lifecycle-stages")).data });
  const rows = docs.data?.data ?? [];

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Document repository</h1>
        <p className="text-muted-foreground">Every project document you can access, with its current status and version.</p>
      </div>

      <Card>
        <CardContent className="grid gap-4 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search documents"
                placeholder="Search number or name"
                className="pl-9"
                value={search}
                onChange={(e) => reset(setSearch)(e.target.value)}
              />
            </div>
            <Select aria-label="Project" className="w-52" value={projectId} onChange={(e) => reset(setProjectId)(e.target.value)}>
              <option value="">All projects</option>
              {projects.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Lifecycle stage" className="w-40" value={stage} onChange={(e) => reset(setStage)(e.target.value)}>
              <option value="">All stages</option>
              {stages.data?.map((s) => (
                <option key={s.id} value={s.code}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Status" className="w-44" value={status} onChange={(e) => reset(setStatus)(e.target.value)}>
              <option value="">All statuses</option>
              {DOCUMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-4" checked={mine} onChange={(e) => reset(setMine)(e.target.checked)} />
              Owned by me
            </label>
          </div>

          {docs.isError ? (
            <ErrorMessage error={docs.error} fallback="Could not load documents." />
          ) : docs.isLoading ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">No documents match.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="border-b border-border text-left text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Document</th>
                    <th className="py-2 pr-3 font-semibold">Project</th>
                    <th className="py-2 pr-3 font-semibold">Stage</th>
                    <th className="py-2 pr-3 font-semibold">Owner</th>
                    <th className="py-2 pr-3 font-semibold">Due</th>
                    <th className="py-2 pr-3 font-semibold">Version</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                      <td className="py-3 pr-3">
                        <Link href={`/documents/${d.id}`} className="font-semibold text-primary hover:underline">
                          {d.name}
                        </Link>
                        <p className="text-muted-foreground">
                          {d.documentNumber} · {d.category.name}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <Link href={`/projects/${d.project.id}`} className="hover:underline">
                          {d.project.code}
                        </Link>
                      </td>
                      <td className="py-3 pr-3">{d.stage.name}</td>
                      <td className="py-3 pr-3">{d.owner?.fullName ?? "—"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatDate(d.dueDate)}</td>
                      <td className="py-3 pr-3">{d.currentVersionNo ? `v${d.currentVersionNo}` : "—"}</td>
                      <td className="py-3 pr-3">
                        <DocStatus status={d.status} />
                      </td>
                      <td className="py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(d.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {docs.data?.meta ? <Pager meta={docs.data.meta} page={page} setPage={setPage} busy={docs.isFetching} noun="document" /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
