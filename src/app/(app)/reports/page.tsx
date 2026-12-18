"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Download, Search } from "lucide-react";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { PortfolioFilters, PORTFOLIO_KEYS, useUrlFilters } from "@/components/pdms/portfolio-filters";
import { DocStatus, DOCUMENT_STATUSES } from "@/components/pdms/status";
import type { LifecycleStage } from "@/components/pdms/types";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api, qs } from "@/lib/api-client";
import { cn, formatDate, formatDateTime, formatMoney, humanize } from "@/lib/utils";

type ColumnType = "text" | "number" | "money" | "percent" | "date" | "datetime" | "bool";
type Column = { key: string; label: string; type: ColumnType };
type Row = Record<string, string | number | boolean | null> & { _link?: string | null };
type Report = { name: string; title: string; description: string; generatedAt: string; columns: Column[]; rows: Row[]; truncated: boolean; summary?: Record<string, number | string | null> };

const REPORTS = [
  ["project-summary", "Project summary"],
  ["document-status", "Document status"],
  ["workflow-performance", "Workflow performance"],
  ["project-overdue", "Overdue items"],
] as const;
type Name = (typeof REPORTS)[number][0];

/** The column that links to the record behind the row. */
const LINK_COL: Record<string, string> = { "project-summary": "code", "document-status": "number", "project-overdue": "item" };

const KEYS = [...PORTFOLIO_KEYS, "report", "docStatus", "stage", "from", "to"] as const;
const PAGE = 50;

export default function ReportsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Reports />
    </Suspense>
  );
}

function Reports() {
  const { can, isLoading } = useCurrentUser();
  const url = useUrlFilters(KEYS);
  const v = url.values;
  const name: Name = REPORTS.some(([k]) => k === v.report) ? (v.report as Name) : "project-summary";
  const portfolio = { values: { departmentId: v.departmentId, categoryId: v.categoryId, status: v.status }, set: url.set, active: !!(v.departmentId || v.categoryId || v.status), clear: () => url.set({ departmentId: "", categoryId: "", status: "" }) };
  const query = { ...portfolio.values, ...(name === "document-status" ? { docStatus: v.docStatus, stage: v.stage } : {}), ...(name === "workflow-performance" ? { from: v.from, to: v.to } : {}) };
  const report = useQuery({
    queryKey: ["report", name, query],
    queryFn: async () => (await api.get<Report>(`/reports/${name}${qs(query)}`)).data,
    placeholderData: keepPreviousData,
    enabled: can("report:view"),
  });
  const stages = useQuery({ queryKey: ["lifecycle-stages"], queryFn: async () => (await api.get<LifecycleStage[]>("/lifecycle-stages")).data, enabled: name === "document-status" });

  if (isLoading) return <Spinner />;
  if (!can("report:view")) return <p className="text-muted-foreground">Your roles do not include reports.</p>;
  const r = report.data && report.data.name === name ? report.data : undefined;

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="text-muted-foreground">Live data from the projects you can see. Exports carry the same filters and are recorded in the audit trail.</p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Reports">
        {REPORTS.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={name === k}
            onClick={() => url.set({ report: k, docStatus: "", stage: "", from: "", to: "" })}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm", name === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <PortfolioFilters {...portfolio} />
        {name === "document-status" ? (
          <>
            <Select aria-label="Lifecycle stage" className="w-40" value={v.stage} onChange={(e) => url.set({ stage: e.target.value })}>
              <option value="">All stages</option>
              {stages.data?.map((s) => (
                <option key={s.id} value={s.code}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Document status" className="w-44" value={v.docStatus} onChange={(e) => url.set({ docStatus: e.target.value })}>
              <option value="">All document statuses</option>
              {DOCUMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </>
        ) : null}
        {name === "workflow-performance" ? (
          <>
            <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
              From
              <Input type="date" className="w-40" value={v.from} onChange={(e) => url.set({ from: e.target.value })} />
            </label>
            <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
              To
              <Input type="date" className="w-40" value={v.to} onChange={(e) => url.set({ to: e.target.value })} />
            </label>
          </>
        ) : null}
      </div>

      {report.isError ? <ErrorMessage error={report.error} fallback="Could not load the report." /> : null}
      {!r ? (
        report.isFetching ? <Spinner /> : null
      ) : (
        <ReportView key={`${name}:${JSON.stringify(query)}`} r={r} busy={report.isFetching} exportHref={can("report:download") ? (format: string) => `/api/v1/reports/${name}/export${qs({ ...query, format })}` : null} />
      )}
    </div>
  );
}

function formatCell(c: Column, v: Row[string] | undefined, row: Row) {
  if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">—</span>;
  switch (c.type) {
    case "money":
      return formatMoney(v as string, typeof row.currency === "string" ? row.currency : "IDR");
    case "percent":
      return `${Number(v).toFixed(Number(v) % 1 ? 1 : 0)}%`;
    case "number":
      return new Intl.NumberFormat().format(Number(v));
    case "date":
      return formatDate(String(v));
    case "datetime":
      return formatDateTime(String(v));
    case "bool":
      return v ? "Yes" : "No";
    default:
      if (c.key === "status" && DOCUMENT_STATUSES.includes(String(v))) return <DocStatus status={String(v)} />;
      if (["status", "health", "priority"].includes(c.key)) return humanize(String(v));
      return String(v);
  }
}

const NUMERIC: ColumnType[] = ["number", "money", "percent"];

function ReportView({ r, busy, exportHref }: { r: Report; busy: boolean; exportHref: ((format: string) => string) | null }) {
  const [find, setFind] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(1);
  const linkCol = LINK_COL[r.name];

  const rows = useMemo(() => {
    const f = find.trim().toLowerCase();
    let out = f ? r.rows.filter((row) => r.columns.some((c) => String(row[c.key] ?? "").toLowerCase().includes(f))) : r.rows;
    if (sort) {
      const c = r.columns.find((x) => x.key === sort.key)!;
      out = [...out].sort((a, b) => {
        const x = a[sort.key];
        const y = b[sort.key];
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (NUMERIC.includes(c.type) ? Number(x) - Number(y) : String(x).localeCompare(String(y))) * sort.dir;
      });
    }
    return out;
  }, [r, find, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);

  return (
    <Card className={cn("transition-opacity", busy && "opacity-60")} aria-busy={busy}>
      <CardContent className="grid gap-4 pt-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{r.title}</h2>
            <p className="text-sm text-muted-foreground">{r.description}</p>
            <p className="text-xs text-muted-foreground">Generated {formatDateTime(r.generatedAt)}</p>
          </div>
          {exportHref ? (
            <div className="flex gap-2">
              {(["xlsx", "csv"] as const).map((f) => (
                <a key={f} href={exportHref(f)} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted" download>
                  <Download className="size-4" aria-hidden /> {f === "xlsx" ? "Excel" : "CSV"}
                </a>
              ))}
            </div>
          ) : null}
        </div>

        {r.summary ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {Object.entries(r.summary).map(([k, val]) => (
              <div key={k} className="flex gap-1.5">
                <dt className="text-muted-foreground">{/^[A-Z_]+$/.test(k) ? humanize(k) : k.replace(/([A-Z])/g, " $1").toLowerCase()}</dt>
                <dd className="font-semibold tabular-nums">{typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val) ? formatDate(val) : String(val ?? "—")}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {r.truncated ? <p className="text-sm text-amber-700 dark:text-amber-400">Only the first rows are shown. Narrow the filters to see the rest.</p> : null}

        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Find in this report"
            placeholder="Find in this report"
            className="pl-8"
            value={find}
            onChange={(e) => {
              setFind(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  {r.columns.map((c) => {
                    const active = sort?.key === c.key;
                    return (
                      <th key={c.key} className={cn("whitespace-nowrap py-2 pr-3 font-semibold", NUMERIC.includes(c.type) && "text-right")} aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : "none"}>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 hover:text-foreground"
                          onClick={() => setSort(active ? (sort!.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}
                        >
                          {c.label}
                          {active ? sort!.dir === 1 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden /> : null}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((row, i) => (
                  <tr key={i} className="border-t border-border align-top">
                    {r.columns.map((c) => (
                      <td key={c.key} className={cn("py-1.5 pr-3", NUMERIC.includes(c.type) && "text-right tabular-nums", c.type === "date" && "whitespace-nowrap")}>
                        {c.key === linkCol && row._link ? (
                          <Link href={row._link} className="font-medium text-primary hover:underline">
                            {String(row[c.key])}
                          </Link>
                        ) : (
                          formatCell(c, row[c.key], row)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">{find ? "No rows match your search." : "Nothing to report for these filters."}</p>
        )}

        {rows.length > PAGE ? (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {rows.length} rows · page {page} of {pages}
            </span>
            <div className="flex gap-2">
              <button type="button" className="rounded-md border border-border px-3 py-1 disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button type="button" className="rounded-md border border-border px-3 py-1 disabled:opacity-50" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{rows.length} rows</p>
        )}
      </CardContent>
    </Card>
  );
}
