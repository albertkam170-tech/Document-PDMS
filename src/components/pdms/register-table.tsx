"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounced } from "@/hooks/use-debounced";
import { api, ApiError, qs } from "@/lib/api-client";
import { formatDate, formatMoney, humanize } from "@/lib/utils";
import { ErrorMessage, errorText, Pager, Spinner } from "./common";
import { UserPicker } from "./pickers";

/**
 * Generic list + add/edit form for a project register
 * (/api/v1/projects/:id/<slug>). Each register is a config of fields and
 * columns; validation and business rules stay on the server, whose field
 * errors are shown next to the inputs.
 */

export type Row = Record<string, unknown> & { id: string };
export type RefSource = "tasks" | "budgets" | "change-requests" | "stages" | "documents";

export type FieldDef = {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "money" | "percent" | "date" | "select" | "user" | "ref" | "checkbox";
  options?: readonly string[];
  ref?: RefSource;
  required?: boolean;
  /** Empty input clears the value (sends null). Defaults to true for text, dates, people and references. */
  nullable?: boolean;
  /** Prefilled on create. */
  initial?: string;
  hint?: string;
  wide?: boolean;
  createOnly?: boolean;
  editOnly?: boolean;
};

export type ColumnDef = { key: string; label: string; render?: (row: Row) => ReactNode; className?: string };

export type RegisterConfig = {
  slug: string;
  title: string;
  description?: string;
  noun: string;
  perm: { create: string; edit: string; delete: string };
  fields: FieldDef[];
  columns: ColumnDef[];
  /** Field offered as a filter above the table (must be a select field). */
  filter?: string;
  /** Filter values when they differ from the form options (e.g. states set only by actions). */
  filterOptions?: readonly string[];
  paged?: boolean;
  /** Extra per-row buttons (escalate, submit, dependencies…). */
  rowActions?: (row: Row, ctx: { projectId: string; refresh: () => void; can: (p: string) => boolean }) => ReactNode;
  /** Shown above the table, e.g. a chart fed by the same rows. */
  emptyText?: string;
};

const get = (row: Row, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), row);

export function formatCell(value: unknown, type?: FieldDef["type"]): ReactNode {
  if (value === null || value === undefined || value === "") return "—";
  if (type === "date") return formatDate(String(value));
  if (type === "money") return formatMoney(String(value));
  if (type === "percent") return `${Number(value).toFixed(0)}%`;
  if (type === "select") return humanize(String(value));
  if (type === "checkbox") return value ? "Yes" : "No";
  if (typeof value === "object" && value && "fullName" in value) return String((value as { fullName: string }).fullName);
  return String(value);
}

type RefOption = { id: string; label: string };

function useRefOptions(projectId: string, source: RefSource | undefined) {
  return useQuery({
    queryKey: ["ref-options", projectId, source],
    enabled: !!source,
    staleTime: 30_000,
    queryFn: async (): Promise<RefOption[]> => {
      if (source === "stages") {
        const rows = (await api.get<{ id: string; lifecycleStage: { name: string } }[]>(`/projects/${projectId}/stages`)).data;
        return rows.map((r) => ({ id: r.id, label: r.lifecycleStage.name }));
      }
      if (source === "documents") {
        const rows = (await api.get<{ id: string; documentNumber: string; name: string }[]>(`/documents?projectId=${projectId}&pageSize=100&sort=documentNumber:asc`)).data;
        return rows.map((r) => ({ id: r.id, label: `${r.documentNumber} · ${r.name}` }));
      }
      const rows = (await api.get<Row[]>(`/projects/${projectId}/${source}?pageSize=100`)).data;
      return rows.map((r) => ({
        id: r.id,
        label:
          source === "tasks"
            ? `${r.wbsCode} ${r.name}`
            : source === "budgets"
              ? `${humanize(String(r.costCategory))} · ${r.lineItem}`
              : `${r.code} · ${r.title}`,
      }));
    },
  });
}

function RefSelect({ projectId, field, value, onChange, excludeId }: { projectId: string; field: FieldDef; value: string; onChange: (v: string) => void; excludeId?: string }) {
  const opts = useRefOptions(projectId, field.ref);
  return (
    <Select id={`f-${field.name}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {opts.data
        ?.filter((o) => o.id !== excludeId)
        .map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
    </Select>
  );
}

const isNullable = (f: FieldDef) => f.nullable ?? ["text", "textarea", "date", "user", "ref"].includes(f.type);

function initialValues(fields: FieldDef[], row: Row | null): Record<string, string> {
  const v: Record<string, string> = {};
  for (const f of fields) {
    const raw = row ? row[f.name] : undefined;
    if (f.type === "checkbox") v[f.name] = raw ? "true" : "";
    else if (raw === null || raw === undefined) v[f.name] = row ? "" : (f.initial ?? "");
    else v[f.name] = typeof raw === "string" ? raw.slice(0, f.type === "date" ? 10 : undefined) : String(raw);
  }
  return v;
}

/** On edit only changed fields are sent, so server rules about what may change see exactly the change. */
function toBody(fields: FieldDef[], values: Record<string, string>, editing: boolean, initial: Record<string, string>) {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    if ((editing && f.createOnly) || (!editing && f.editOnly)) continue;
    const v = (values[f.name] ?? "").trim();
    if (editing && v === (initial[f.name] ?? "").trim()) continue;
    if (f.type === "checkbox") body[f.name] = v === "true";
    else if (v === "") {
      if (editing && isNullable(f)) body[f.name] = null;
      else if (!editing) continue;
    } else if (["number", "money", "percent"].includes(f.type)) body[f.name] = Number(v);
    else body[f.name] = v;
  }
  return body;
}

function RegisterForm({ config, projectId, row, onDone }: { config: RegisterConfig; projectId: string; row: Row | null; onDone: () => void }) {
  const qc = useQueryClient();
  const editing = !!row;
  const fields = config.fields.filter((f) => !(editing ? f.createOnly : f.editOnly));
  const [initial] = useState(() => initialValues(config.fields, row));
  const [values, setValues] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async () => {
      const body = toBody(config.fields, values, editing, initial);
      const path = `/projects/${projectId}/${config.slug}`;
      if (editing && !Object.keys(body).length) return null; // nothing changed
      return editing ? api.put(`${path}/${row.id}`, body) : api.post(path, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["register", projectId] });
      qc.invalidateQueries({ queryKey: ["ref-options", projectId] });
      qc.invalidateQueries({ queryKey: ["project-view", projectId] });
      onDone();
    },
    onError: (e) => {
      const fe: Record<string, string> = {};
      if (e instanceof ApiError) {
        for (const [k, m] of Object.entries(e.details?.fieldErrors ?? {})) if (m[0]) fe[k] = m[0];
        const one = (e.details as { field?: string } | undefined)?.field;
        if (one) fe[one] = e.message;
      }
      setFieldErrors(fe);
    },
  });
  const set = (name: string, v: string) => setValues((s) => ({ ...s, [name]: v }));
  const area = "rounded-md border border-input bg-card p-3 text-base sm:text-sm";

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{editing ? `Edit ${config.noun}` : `New ${config.noun}`}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onDone}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const missing = fields.filter((f) => f.required && !values[f.name]?.trim());
            if (missing.length) {
              setFieldErrors(Object.fromEntries(missing.map((f) => [f.name, "Required"])));
              return;
            }
            setFieldErrors({});
            save.mutate();
          }}
        >
          {fields.map((f) => {
            const id = `f-${f.name}`;
            const err = fieldErrors[f.name];
            const label = f.required ? `${f.label} *` : f.label;
            let control: ReactNode;
            if (f.type === "textarea") control = <textarea id={id} rows={3} className={area} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} aria-invalid={!!err} />;
            else if (f.type === "select")
              control = (
                <Select id={id} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} aria-invalid={!!err}>
                  {!f.required || !values[f.name] ? <option value="">—</option> : null}
                  {f.options?.map((o) => (
                    <option key={o} value={o}>
                      {humanize(o)}
                    </option>
                  ))}
                </Select>
              );
            else if (f.type === "user") {
              const current = row?.[f.name.replace(/Id$/, "")] as { id: string; fullName: string } | null | undefined;
              control = <UserPicker id={id} value={values[f.name] ?? ""} onChange={(v) => set(f.name, v)} current={current ?? null} />;
            } else if (f.type === "ref") control = <RefSelect projectId={projectId} field={f} value={values[f.name] ?? ""} onChange={(v) => set(f.name, v)} excludeId={row?.id} />;
            else if (f.type === "checkbox")
              control = (
                <label className="flex h-10 items-center gap-2 text-sm">
                  <input id={id} type="checkbox" className="size-4" checked={values[f.name] === "true"} onChange={(e) => set(f.name, e.target.checked ? "true" : "")} />
                  {f.hint ?? "Yes"}
                </label>
              );
            else
              control = (
                <Input
                  id={id}
                  type={f.type === "date" ? "date" : "text"}
                  inputMode={["number", "money", "percent"].includes(f.type) ? "decimal" : undefined}
                  value={values[f.name]}
                  onChange={(e) => set(f.name, e.target.value)}
                  aria-invalid={!!err}
                />
              );
            return (
              <div key={f.name} className={f.wide || f.type === "textarea" ? "md:col-span-2 lg:col-span-3" : undefined}>
                <Field label={label} htmlFor={id} error={err}>
                  {control}
                  {f.hint && f.type !== "checkbox" ? <p className="text-xs text-muted-foreground">{f.hint}</p> : null}
                </Field>
              </div>
            );
          })}
          {save.isError ? (
            <p role="alert" className="text-sm text-destructive md:col-span-2 lg:col-span-3">
              {errorText(save.error, "Could not save.")}
            </p>
          ) : null}
          <div className="flex gap-2 md:col-span-2 lg:col-span-3">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? <Loader2 className="animate-spin" /> : null}
              {editing ? "Save changes" : `Add ${config.noun}`}
            </Button>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function RegisterTable({ config, projectId, readOnly }: { config: RegisterConfig; projectId: string; readOnly?: boolean }) {
  const { can } = useCurrentUser();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const filterField = config.fields.find((f) => f.name === config.filter);

  const list = useQuery({
    queryKey: ["register", projectId, config.slug, { q, filter, page }],
    queryFn: () =>
      api.get<Row[]>(`/projects/${projectId}/${config.slug}${qs({ q, page: config.paged ? page : undefined, pageSize: config.paged ? 20 : undefined, ...(filterField ? { [filterField.name]: filter } : {}) })}`),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["register", projectId] });
    qc.invalidateQueries({ queryKey: ["project-view", projectId] });
  };
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/projects/${projectId}/${config.slug}/${id}`), onSuccess: refresh });
  const writable = !readOnly;
  const rows = list.data?.data ?? [];
  const typeOf = (key: string) => config.fields.find((f) => f.name === key)?.type;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-semibold">{config.title}</h3>
          {config.description ? <p className="text-sm text-muted-foreground">{config.description}</p> : null}
        </div>
        {writable && can(config.perm.create) && !editing ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> Add {config.noun}
          </Button>
        ) : null}
      </div>

      {editing ? (
        <RegisterForm key={editing === "new" ? "new" : editing.id} config={config} projectId={projectId} row={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={`Search ${config.title}`}
            placeholder="Search"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {filterField ? (
          <Select
            aria-label={filterField.label}
            className="w-44"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All {filterField.label.toLowerCase()}</option>
            {(config.filterOptions ?? filterField.options)?.map((o) => (
              <option key={o} value={o}>
                {humanize(o)}
              </option>
            ))}
          </Select>
        ) : null}
      </div>

      {remove.isError ? <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p> : null}
      {list.isError ? (
        <ErrorMessage error={list.error} />
      ) : list.isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
          {q || filter ? "Nothing matches." : (config.emptyText ?? `No ${config.noun}s yet.`)}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-muted-foreground">
              <tr>
                {config.columns.map((c) => (
                  <th key={c.key} className={`px-3 py-2 font-semibold ${c.className ?? ""}`}>
                    {c.label}
                  </th>
                ))}
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border align-top last:border-0">
                  {config.columns.map((c) => (
                    <td key={c.key} className={`px-3 py-2.5 ${c.className ?? ""}`}>
                      {c.render ? c.render(r) : formatCell(get(r, c.key), typeOf(c.key))}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <div className="flex justify-end gap-1">
                      {writable && config.rowActions ? config.rowActions(r, { projectId, refresh, can }) : null}
                      {writable && can(config.perm.edit) ? (
                        <Button variant="ghost" size="icon" aria-label={`Edit ${config.noun}`} onClick={() => setEditing(r)}>
                          <Pencil />
                        </Button>
                      ) : null}
                      {writable && can(config.perm.delete) ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${config.noun}`}
                          disabled={remove.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete this ${config.noun}?`)) remove.mutate(r.id);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {config.paged && list.data?.meta && list.data.meta.totalPages > 1 ? (
        <Pager meta={list.data.meta} page={page} setPage={setPage} busy={list.isFetching} noun={config.noun} />
      ) : null}
    </div>
  );
}
