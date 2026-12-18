"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Search, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { ErrorMessage, Pager, Spinner } from "@/components/pdms/common";
import { UserPicker } from "@/components/pdms/pickers";
import { useUrlFilters } from "@/components/pdms/portfolio-filters";
import type { Project } from "@/components/pdms/types";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounced } from "@/hooks/use-debounced";
import { api, qs } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";

type AuditRow = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  projectId: string | null;
  project: { id: string; code: string; name: string } | null;
  user: { id: string; fullName: string; email: string } | null;
  userId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
};
type LoginRow = { id: string; createdAt: string; identifier: string; success: boolean; reason: string | null; ipAddress: string | null; userAgent: string | null; user: { id: string; fullName: string } | null };
type Meta = { actions: { value: string; count: number }[]; entityTypes: { value: string; label: string; count: number }[] };

const TONE: Record<string, "green" | "blue" | "red" | "yellow" | "gray" | "orange"> = {
  CREATE: "green",
  UPDATE: "blue",
  DELETE: "red",
  APPROVE: "green",
  REJECT: "red",
  REVISION: "orange",
  SUBMIT: "blue",
  LOGIN_FAILED: "red",
  CONFIGURE: "yellow",
  EXPORT: "yellow",
  DOWNLOAD: "gray",
};

const KEYS = ["tab", "q", "action", "entityType", "userId", "projectId", "from", "to", "success"] as const;

export default function AuditPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Audit />
    </Suspense>
  );
}

function Audit() {
  const { can, isLoading } = useCurrentUser();
  const url = useUrlFilters(KEYS);
  if (isLoading) return <Spinner />;
  if (!can("audit:view")) return <p className="text-muted-foreground">Your roles do not include the audit trail.</p>;
  const tab = url.values.tab === "logins" ? "logins" : "activity";
  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <div>
        <h1 className="text-2xl font-semibold">Audit trail</h1>
        <p className="text-muted-foreground">Every change, approval, download, export and sign-in, with who, when, from where, and the values before and after. Entries cannot be edited or deleted.</p>
      </div>
      <div className="flex gap-1 border-b border-border" role="tablist" aria-label="Audit trail">
        {(
          [
            ["activity", "Activity"],
            ["logins", "Sign-ins"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => url.set({ tab: k === "activity" ? "" : k, q: "", action: "", entityType: "", userId: "", projectId: "", from: "", to: "", success: "", page: "" })}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm", tab === k ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "activity" ? <Activity url={url} canExport /> : <Logins url={url} />}
    </div>
  );
}

type Url = ReturnType<typeof useUrlFilters<(typeof KEYS)[number]>>;

function DateRange({ url }: { url: Url }) {
  return (
    <>
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        From
        <Input type="date" className="w-40" value={url.values.from} onChange={(e) => url.set({ from: e.target.value })} />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        To
        <Input type="date" className="w-40" value={url.values.to} onChange={(e) => url.set({ to: e.target.value })} />
      </label>
    </>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-64">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
      <Input aria-label={placeholder} placeholder={placeholder} className="pl-8" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Activity({ url, canExport }: { url: Url; canExport: boolean }) {
  const v = url.values;
  const [search, setSearch] = useState(v.q);
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AuditRow | null>(null);
  const filters = { q, action: v.action, entityType: v.entityType, userId: v.userId, projectId: v.projectId, from: v.from, to: v.to };
  const meta = useQuery({ queryKey: ["audit-meta"], queryFn: async () => (await api.get<Meta>("/audit-logs/meta")).data, staleTime: 60_000 });
  const projects = useQuery({ queryKey: ["projects", "options"], queryFn: async () => (await api.get<Project[]>("/projects?pageSize=100&sort=code:asc")).data });
  const list = useQuery({
    queryKey: ["audit-logs", filters, page],
    queryFn: () => api.get<AuditRow[]>(`/audit-logs${qs({ ...filters, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const set = (patch: Partial<Record<(typeof KEYS)[number], string>>) => {
    url.set(patch);
    setPage(1);
  };
  const rows = list.data?.data ?? [];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <SearchBox
          value={search}
          placeholder="User, record ID, request ID, IP"
          onChange={(s) => {
            setSearch(s);
            setPage(1);
          }}
        />
        <Select aria-label="Action" className="w-44" value={v.action} onChange={(e) => set({ action: e.target.value })}>
          <option value="">All actions</option>
          {meta.data?.actions.map((a) => (
            <option key={a.value} value={a.value}>
              {humanize(a.value)} ({a.count})
            </option>
          ))}
        </Select>
        <Select aria-label="Record type" className="w-52" value={v.entityType} onChange={(e) => set({ entityType: e.target.value })}>
          <option value="">All record types</option>
          {meta.data?.entityTypes.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label} ({t.count})
            </option>
          ))}
        </Select>
        <Select aria-label="Project" className="w-44" value={v.projectId} onChange={(e) => set({ projectId: e.target.value })}>
          <option value="">All projects</option>
          {projects.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code}
            </option>
          ))}
        </Select>
        <DateRange url={{ ...url, set }} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="w-full max-w-md">
          <p className="mb-1 text-sm text-muted-foreground">User</p>
          <UserPicker id="audit-user" value={v.userId} onChange={(id) => set({ userId: id })} />
        </div>
        {canExport ? (
          <div className="flex gap-2">
            {(["xlsx", "csv"] as const).map((f) => (
              <a key={f} href={`/api/v1/audit-logs/export${qs({ ...filters, format: f })}`} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted" download>
                <Download className="size-4" aria-hidden /> {f === "xlsx" ? "Excel" : "CSV"}
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {list.isError ? <ErrorMessage error={list.error} /> : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <Card className={cn("transition-opacity", list.isFetching && "opacity-60")}>
          <CardContent className="pt-4">
            {list.isLoading ? (
              <Spinner />
            ) : rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Time</th>
                      <th className="py-2 pr-3 font-semibold">User</th>
                      <th className="py-2 pr-3 font-semibold">Action</th>
                      <th className="py-2 pr-3 font-semibold">Record</th>
                      <th className="py-2 pr-3 font-semibold">Project</th>
                      <th className="py-2 font-semibold">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className={cn("cursor-pointer border-t border-border hover:bg-muted/60", open?.id === r.id && "bg-muted")} onClick={() => setOpen(r)}>
                        <td className="whitespace-nowrap py-1.5 pr-3">
                          <button type="button" className="text-left text-primary hover:underline" onClick={() => setOpen(r)}>
                            {formatDateTime(r.createdAt)}
                          </button>
                        </td>
                        <td className="py-1.5 pr-3">{r.user?.fullName ?? <span className="text-muted-foreground">{r.userId ? "Deleted user" : "System"}</span>}</td>
                        <td className="py-1.5 pr-3">
                          <Badge tone={TONE[r.action] ?? "gray"}>{humanize(r.action)}</Badge>
                        </td>
                        <td className="py-1.5 pr-3">
                          {r.entityType}
                          {r.entityId ? <span className="ml-1 font-mono text-xs text-muted-foreground" title={r.entityId}>{/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(r.entityId) ? `${r.entityId.slice(0, 8)}…` : r.entityId}</span> : null}
                        </td>
                        <td className="py-1.5 pr-3">{r.project ? r.project.code : "—"}</td>
                        <td className="py-1.5 font-mono text-xs">{r.ipAddress ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No entries match these filters.</p>
            )}
            {list.data?.meta ? (
              <div className="mt-3">
                <Pager meta={list.data.meta} page={page} setPage={setPage} busy={list.isFetching} noun="entries" />
              </div>
            ) : null}
          </CardContent>
        </Card>
        {open ? <Detail row={open} onClose={() => setOpen(null)} /> : <p className="hidden text-sm text-muted-foreground xl:block">Select an entry to see what changed.</p>}
      </div>
    </div>
  );
}

const show = (v: unknown) => (v === undefined ? "" : v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Top-level fields of before/after side by side; changed fields first. */
function Detail({ row, onClose }: { row: AuditRow; onClose: () => void }) {
  const before = (row.beforeJson && typeof row.beforeJson === "object" ? row.beforeJson : {}) as Record<string, unknown>;
  const after = (row.afterJson && typeof row.afterJson === "object" ? row.afterJson : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = (k: string) => show(before[k]) !== show(after[k]);
  keys.sort((a, b) => Number(changed(b)) - Number(changed(a)));
  const both = row.beforeJson != null && row.afterJson != null;
  return (
    <Card className="h-fit xl:sticky xl:top-4">
      <CardContent className="grid gap-3 pt-4 text-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold">
              {humanize(row.action)} · {row.entityType}
            </p>
            <p className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="rounded p-1 hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2 gap-y-1">
          <dt className="text-muted-foreground">User</dt>
          <dd>{row.user ? `${row.user.fullName} (${row.user.email})` : row.userId ? "Deleted user" : "System"}</dd>
          <dt className="text-muted-foreground">Record ID</dt>
          <dd className="break-all font-mono text-xs">{row.entityId ?? "—"}</dd>
          <dt className="text-muted-foreground">Project</dt>
          <dd>
            {row.project ? (
              <Link href={`/projects/${row.project.id}`} className="text-primary hover:underline">
                {row.project.code} · {row.project.name}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-muted-foreground">IP address</dt>
          <dd className="font-mono text-xs">{row.ipAddress ?? "—"}</dd>
          <dt className="text-muted-foreground">Browser</dt>
          <dd className="break-words text-xs">{row.userAgent ?? "—"}</dd>
          <dt className="text-muted-foreground">Request ID</dt>
          <dd className="break-all font-mono text-xs">{row.requestId ?? "—"}</dd>
        </dl>
        {keys.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2 font-semibold">Field</th>
                  {row.beforeJson != null ? <th className="py-1 pr-2 font-semibold">Before</th> : null}
                  {row.afterJson != null ? <th className="py-1 font-semibold">After</th> : null}
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k} className={cn("border-t border-border align-top", both && changed(k) && "bg-yellow-50 dark:bg-yellow-950/40")}>
                    <td className="py-1 pr-2 font-medium">{k}</td>
                    {row.beforeJson != null ? <td className="max-w-40 break-words py-1 pr-2 font-mono">{show(before[k])}</td> : null}
                    {row.afterJson != null ? <td className="max-w-40 break-words py-1 font-mono">{show(after[k])}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
            {both ? <p className="mt-1 text-xs text-muted-foreground">Highlighted fields changed. Secrets are stored as [REDACTED].</p> : null}
          </div>
        ) : (
          <p className="text-muted-foreground">No field values were recorded for this action.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Logins({ url }: { url: Url }) {
  const v = url.values;
  const [search, setSearch] = useState(v.q);
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const filters = { q, success: v.success, from: v.from, to: v.to };
  const list = useQuery({
    queryKey: ["login-history", filters, page],
    queryFn: () => api.get<LoginRow[]>(`/login-history${qs({ ...filters, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const set = (patch: Partial<Record<(typeof KEYS)[number], string>>) => {
    url.set(patch);
    setPage(1);
  };
  const rows = list.data?.data ?? [];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <SearchBox
          value={search}
          placeholder="Email or username typed, IP"
          onChange={(s) => {
            setSearch(s);
            setPage(1);
          }}
        />
        <Select aria-label="Result" className="w-40" value={v.success} onChange={(e) => set({ success: e.target.value })}>
          <option value="">All sign-ins</option>
          <option value="true">Succeeded</option>
          <option value="false">Failed</option>
        </Select>
        <DateRange url={{ ...url, set }} />
      </div>
      {list.isError ? <ErrorMessage error={list.error} /> : null}
      <Card className={cn("transition-opacity", list.isFetching && "opacity-60")}>
        <CardContent className="pt-4">
          {list.isLoading ? (
            <Spinner />
          ) : rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Typed</th>
                    <th className="py-2 pr-3 font-semibold">User</th>
                    <th className="py-2 pr-3 font-semibold">Result</th>
                    <th className="py-2 pr-3 font-semibold">IP</th>
                    <th className="py-2 font-semibold">Browser</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-border align-top">
                      <td className="whitespace-nowrap py-1.5 pr-3">{formatDateTime(r.createdAt)}</td>
                      <td className="py-1.5 pr-3">{r.identifier}</td>
                      <td className="py-1.5 pr-3">{r.user?.fullName ?? <span className="text-muted-foreground">Unknown</span>}</td>
                      <td className="py-1.5 pr-3">
                        {r.success ? <Badge tone="green">Succeeded</Badge> : <Badge tone="red">Failed</Badge>}
                        {r.reason ? <span className="ml-2 text-xs text-muted-foreground">{humanize(r.reason)}</span> : null}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-xs">{r.ipAddress ?? "—"}</td>
                      <td className="max-w-72 truncate py-1.5 text-xs text-muted-foreground" title={r.userAgent ?? ""}>
                        {r.userAgent ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No sign-ins match these filters.</p>
          )}
          {list.data?.meta ? (
            <div className="mt-3">
              <Pager meta={list.data.meta} page={page} setPage={setPage} busy={list.isFetching} noun="sign-ins" />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
