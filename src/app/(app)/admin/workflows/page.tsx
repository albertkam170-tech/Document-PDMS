"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorMessage, Pager, Spinner } from "@/components/pdms/common";
import { CATEGORY_LABEL, WF_STATUS_TONE } from "@/components/pdms/workflow-designer";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounced } from "@/hooks/use-debounced";
import { api, qs, type PageMeta } from "@/lib/api-client";
import { formatDateTime, humanize } from "@/lib/utils";

type WorkflowRow = {
  id: string;
  code: string;
  version: number;
  name: string;
  category: string;
  status: string;
  activeVersion: number | null;
  instanceCount: number;
  lifecycleStage: { name: string } | null;
  documentCategory: { name: string } | null;
  levels: { name: string }[];
  updatedAt: string;
};


export default function WorkflowListPage() {
  const { can } = useCurrentUser();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const q = useDebounced(search);
  const list = useQuery({
    queryKey: ["workflows", page, q, category],
    queryFn: () => api.get<WorkflowRow[]>(`/workflows${qs({ page, pageSize: 25, q, category: category || undefined })}`),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Workflow designer</h1>
          <p className="text-muted-foreground">
            Approval routes for documents, change requests, budget lines, stage gates and closure. When several active workflows fit a record, the one scoped to its document category wins, then the one scoped to its lifecycle stage, then the general one.
          </p>
        </div>
        {can("workflow:configure") ? (
          <Button asChild>
            <Link href="/admin/workflows/new">
              <Plus /> New workflow
            </Link>
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search" placeholder="Search code or name" className="pl-9" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} />
        </div>
        <Select aria-label="Category" className="w-56" value={category} onChange={(e) => (setCategory(e.target.value), setPage(1))}>
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </div>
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
                  <th className="px-4 py-3 font-semibold">Workflow</th>
                  <th className="px-4 py-3 font-semibold">Applies to</th>
                  <th className="px-4 py-3 font-semibold">Levels</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Runs</th>
                  <th className="px-4 py-3 font-semibold">Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No workflows yet.
                    </td>
                  </tr>
                ) : null}
                {rows.map((w) => (
                  <tr key={w.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <Link href={`/admin/workflows/${w.id}`} className="font-semibold text-primary hover:underline">
                        {w.name}
                      </Link>
                      <p className="font-mono text-xs text-muted-foreground">
                        {w.code} · v{w.version}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {CATEGORY_LABEL[w.category] ?? humanize(w.category)}
                      <p className="text-xs text-muted-foreground">{w.documentCategory?.name ?? w.lifecycleStage?.name ?? "All"}</p>
                    </td>
                    <td className="px-4 py-3">{w.levels.map((l) => l.name).join(" → ")}</td>
                    <td className="px-4 py-3">
                      <Badge tone={WF_STATUS_TONE[w.status] ?? "gray"}>{humanize(w.status)}</Badge>
                      {w.activeVersion && w.activeVersion !== w.version ? <p className="text-xs text-muted-foreground">v{w.activeVersion} is live</p> : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{w.instanceCount}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(w.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </CardContent>
      </Card>
      {list.data?.meta ? <Pager meta={list.data.meta as PageMeta} page={page} setPage={setPage} busy={list.isFetching} noun="workflow" /> : null}
    </div>
  );
}
