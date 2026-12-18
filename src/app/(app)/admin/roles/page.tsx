"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, Plus, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { AdminHeader, Code, FormActions, FormCard, useAdminMutation } from "@/components/pdms/admin-kit";
import { useDepartments } from "@/components/pdms/pickers";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { cn, humanize } from "@/lib/utils";

type RoleRow = { id: string; code: string; name: string; description: string | null; isSystem: boolean; userCount: number; grantCount: number };
type Grant = { permissionCode: string; departmentId: string | null; lifecycleStageId: string | null; documentCategoryId: string | null };
type RoleDetail = RoleRow & { grants: (Grant & { id: string })[] };
type Perm = { code: string; module: string; action: string; description: string | null };
type Opt = { id: string; code: string; name: string };

const SYSTEM_ADMIN = "SYSTEM_ADMIN";
const ACTION_ORDER = ["view", "view_all", "create", "edit", "upload", "download", "delete", "submit", "approve", "reject", "configure"];
const ACTION_LABEL: Record<string, string> = { view_all: "View all", configure: "Config" };
const actionLabel = (a: string) => ACTION_LABEL[a] ?? a.charAt(0).toUpperCase() + a.slice(1);
const MODULE_LABEL: Record<string, string> = {
  dashboard: "Dashboard",
  project: "Projects",
  lifecycle: "Lifecycle stages",
  scope: "Scope (WBS, RTM)",
  schedule: "Schedule",
  budget: "Budget & cost",
  risk: "Risks",
  tracking: "Tracking (issues, changes)",
  closure: "Closure",
  document: "Documents",
  workflow: "Workflows",
  approval: "Approvals",
  notification: "Notifications",
  report: "Reports",
  audit: "Audit trail",
  user: "Users",
  role: "Roles",
  department: "Departments",
  config: "System configuration",
};

const isScoped = (g: Grant) => !!(g.departmentId || g.lifecycleStageId || g.documentCategoryId);
const key = (g: Grant) => [g.permissionCode, g.departmentId, g.lifecycleStageId, g.documentCategoryId].join("|");

function RoleForm({ editing, onDone }: { editing: RoleRow | null; onDone: (id?: string) => void }) {
  const [v, setV] = useState({ code: editing?.code ?? "", name: editing?.name ?? "", description: editing?.description ?? "" });
  const save = useAdminMutation(
    () =>
      editing
        ? api.put<RoleDetail>(`/roles/${editing.id}`, { name: v.name, description: v.description || null })
        : api.post<RoleDetail>("/roles", { code: v.code, name: v.name, description: v.description || null }),
    { invalidate: [["roles"], ["role"]], onSuccess: (r) => onDone(r.data.id) },
  );
  const fe = save.fieldErrors;
  return (
    <FormCard title={editing ? `Rename ${editing.name}` : "New role"} onClose={() => onDone()}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="r-code" error={fe.code} hint={editing ? "Fixed after creation." : "A–Z, 0–9 and underscore, e.g. QA_LEAD."}>
          <Input id="r-code" value={v.code} disabled={!!editing} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="r-name" error={fe.name}>
          <Input id="r-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="r-desc" error={fe.description}>
            <Input id="r-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
        </div>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save" : "Create role"} onCancel={() => onDone()} error={save.error} />
      </form>
    </FormCard>
  );
}

/** Adds one grant narrowed to a department, lifecycle stage and/or document category. */
function ScopedGrantAdder({ perms, onAdd, departments, stages, categories }: { perms: Perm[]; onAdd: (g: Grant) => void; departments: Opt[]; stages: Opt[]; categories: (Opt & { lifecycleStage: { id: string } })[] }) {
  const [g, setG] = useState<Grant>({ permissionCode: "", departmentId: null, lifecycleStageId: null, documentCategoryId: null });
  const [error, setError] = useState<string | null>(null);
  const cats = g.lifecycleStageId ? categories.filter((c) => c.lifecycleStage.id === g.lifecycleStageId) : categories;
  return (
    <div className="grid gap-3 rounded-md border border-dashed border-border p-3">
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Permission" htmlFor="sg-perm">
          <Select id="sg-perm" value={g.permissionCode} onChange={(e) => setG({ ...g, permissionCode: e.target.value })}>
            <option value="">Choose…</option>
            {perms.map((p) => (
              <option key={p.code} value={p.code}>
                {MODULE_LABEL[p.module] ?? humanize(p.module)} · {actionLabel(p.action)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Department" htmlFor="sg-dept">
          <Select id="sg-dept" value={g.departmentId ?? ""} onChange={(e) => setG({ ...g, departmentId: e.target.value || null })}>
            <option value="">Any</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lifecycle stage" htmlFor="sg-stage">
          <Select id="sg-stage" value={g.lifecycleStageId ?? ""} onChange={(e) => setG({ ...g, lifecycleStageId: e.target.value || null, documentCategoryId: null })}>
            <option value="">Any</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Document category" htmlFor="sg-cat">
          <Select id="sg-cat" value={g.documentCategoryId ?? ""} onChange={(e) => setG({ ...g, documentCategoryId: e.target.value || null })}>
            <option value="">Any</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            if (!g.permissionCode) return setError("Choose a permission.");
            if (!isScoped(g)) return setError("Pick at least one limit; an unlimited grant is a tick in the table above.");
            setError(null);
            onAdd(g);
            setG({ permissionCode: "", departmentId: null, lifecycleStageId: null, documentCategoryId: null });
          }}
        >
          <Plus /> Add limited permission
        </Button>
      </div>
    </div>
  );
}

function RoleEditor({ id, canEdit, onRename, onDeleted }: { id: string; canEdit: boolean; onRename: (r: RoleRow) => void; onDeleted: () => void }) {
  const role = useQuery({ queryKey: ["role", id], queryFn: async () => (await api.get<RoleDetail>(`/roles/${id}`)).data });
  const catalog = useQuery({ queryKey: ["permissions"], queryFn: async () => (await api.get<Perm[]>("/permissions")).data, staleTime: 10 * 60_000 });
  const departments = useDepartments();
  const stages = useQuery({ queryKey: ["lifecycle-stages"], queryFn: async () => (await api.get<Opt[]>("/lifecycle-stages")).data, staleTime: 5 * 60_000 });
  const categories = useQuery({
    queryKey: ["document-categories"],
    queryFn: async () => (await api.get<(Opt & { lifecycleStage: { id: string } })[]>("/document-categories")).data,
    staleTime: 5 * 60_000,
  });

  // Draft grants; null = unchanged from the server copy.
  const [draft, setDraft] = useState<Grant[] | null>(null);
  const server: Grant[] = useMemo(
    () => (role.data?.grants ?? []).map(({ permissionCode, departmentId, lifecycleStageId, documentCategoryId }) => ({ permissionCode, departmentId, lifecycleStageId, documentCategoryId })),
    [role.data],
  );
  const grants = draft ?? server;
  const dirty = useMemo(() => {
    if (draft === null) return false;
    const a = new Set(draft.map(key));
    const b = new Set(server.map(key));
    return a.size !== b.size || [...a].some((k) => !b.has(k));
  }, [draft, server]);

  const save = useAdminMutation(() => api.put(`/roles/${id}/permissions`, { grants }), {
    invalidate: [["roles"], ["role", id], ["auth", "me"]],
    onSuccess: () => setDraft(null),
  });
  const remove = useAdminMutation(() => api.del(`/roles/${id}`), { invalidate: [["roles"]], onSuccess: onDeleted });

  if (role.isLoading || catalog.isLoading) return <Spinner />;
  if (role.isError) return <ErrorMessage error={role.error} />;
  const r = role.data!;
  const perms = catalog.data ?? [];
  const order = Object.keys(MODULE_LABEL);
  const rank = (m: string) => (order.indexOf(m) + 1 || 99);
  const modules = [...new Set(perms.map((p) => p.module))].sort((a, b) => rank(a) - rank(b));
  const actions = ACTION_ORDER.filter((a) => perms.some((p) => p.action === a));
  const has = new Set(perms.map((p) => p.code));
  const unscoped = new Set(grants.filter((g) => !isScoped(g)).map((g) => g.permissionCode));
  const scopedCodes = new Set(grants.filter(isScoped).map((g) => g.permissionCode));
  const scoped = grants.filter(isScoped);
  const isAdminRole = r.code === SYSTEM_ADMIN;
  const editable = canEdit && !isAdminRole;

  const toggle = (code: string, on: boolean) => {
    const rest = grants.filter((g) => isScoped(g) || g.permissionCode !== code);
    setDraft(on ? [...rest, { permissionCode: code, departmentId: null, lifecycleStageId: null, documentCategoryId: null }] : rest);
  };
  const toggleRow = (module: string, on: boolean) => {
    const codes = perms.filter((p) => p.module === module).map((p) => p.code);
    const rest = grants.filter((g) => isScoped(g) || !codes.includes(g.permissionCode));
    setDraft(on ? [...rest, ...codes.map((c) => ({ permissionCode: c, departmentId: null, lifecycleStageId: null, documentCategoryId: null }))] : rest);
  };
  const nameOf = (list: Opt[] | undefined, v: string | null) => (v ? (list?.find((o) => o.id === v)?.name ?? "Unknown") : null);

  return (
    <div className="grid gap-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle className="flex flex-wrap items-center gap-2">
              {r.name} <Code>{r.code}</Code> {r.isSystem ? <Badge tone="blue">Default role</Badge> : null}
            </CardTitle>
            <p className="text-sm text-muted-foreground">{r.description ?? "No description."}</p>
            <p className="text-sm text-muted-foreground">
              {r.userCount} user{r.userCount === 1 ? "" : "s"} · {unscoped.size} permission{unscoped.size === 1 ? "" : "s"}
              {scoped.length ? ` · ${scoped.length} limited` : ""}
            </p>
          </div>
          {canEdit ? (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => onRename(r)}>
                Rename
              </Button>
              {!r.isSystem ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={remove.isPending}
                  title={r.userCount ? "Remove the role from its users first" : undefined}
                  onClick={() => window.confirm(`Delete the role ${r.name}?`) && remove.mutate(undefined)}
                >
                  <Trash2 /> Delete
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardHeader>
        {remove.error ? (
          <CardContent>
            <p role="alert" className="text-sm text-destructive">
              {remove.error}
            </p>
          </CardContent>
        ) : null}
      </Card>

      {isAdminRole ? (
        <Card>
          <CardContent className="flex items-start gap-3 pt-5 text-sm">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <p>System Administrators can do everything, whatever is ticked here. Give this role only to people who run the system.</p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Permissions</CardTitle>
          <p className="text-sm text-muted-foreground">
            A tick allows the action everywhere the user has access to the project. Limited permissions below apply only to one department, stage or document category.
          </p>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3 text-left font-semibold">
                    Module
                  </th>
                  {actions.map((a) => (
                    <th key={a} scope="col" className="px-0.5 py-2 text-center text-[11px] font-semibold leading-tight">
                      {actionLabel(a)}
                    </th>
                  ))}
                  <th scope="col" className="px-0.5 py-2 text-center text-[11px] font-semibold leading-tight">
                    All
                  </th>
                </tr>
              </thead>
              <tbody>
                {modules.map((m) => {
                  const codes = perms.filter((p) => p.module === m).map((p) => p.code);
                  const all = codes.every((c) => unscoped.has(c));
                  const label = MODULE_LABEL[m] ?? humanize(m);
                  return (
                    <tr key={m} className="border-b border-border last:border-0 hover:bg-muted/40">
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {label}
                      </th>
                      {actions.map((a) => {
                        const code = `${m}:${a}`;
                        if (!has.has(code)) return <td key={a} />;
                        const on = isAdminRole || unscoped.has(code);
                        const limited = !on && scopedCodes.has(code);
                        return (
                          <td key={a} className="px-0 py-0.5 text-center">
                            <label className={cn("inline-flex size-8 items-center justify-center rounded-md", editable && "cursor-pointer hover:bg-muted")}>
                              <input
                                type="checkbox"
                                className="size-4"
                                checked={on}
                                disabled={!editable}
                                onChange={(e) => toggle(code, e.target.checked)}
                                aria-label={`${label}: ${actionLabel(a)}${limited ? " (limited only)" : ""}`}
                                ref={(el) => {
                                  if (el) el.indeterminate = limited;
                                }}
                              />
                            </label>
                          </td>
                        );
                      })}
                      <td className="px-0 py-0.5 text-center">
                        <label className={cn("inline-flex size-8 items-center justify-center rounded-md", editable && "cursor-pointer hover:bg-muted")}>
                          <input type="checkbox" className="size-4" checked={isAdminRole || all} disabled={!editable} onChange={(e) => toggleRow(m, e.target.checked)} aria-label={`${label}: all actions`} />
                        </label>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">A dash in a box means the role has that action only in a limited form (listed below).</p>
        </CardContent>
      </Card>

      {!isAdminRole ? (
        <Card>
          <CardHeader>
            <CardTitle>Limited permissions</CardTitle>
            <p className="text-sm text-muted-foreground">For example: approve documents only in the Cost stage, or upload only Risk Logs.</p>
          </CardHeader>
          <CardContent className="grid gap-3">
            {scoped.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="grid gap-2">
                {scoped.map((g) => {
                  const p = perms.find((x) => x.code === g.permissionCode);
                  const limits = [
                    nameOf(departments.data, g.departmentId) && `department ${nameOf(departments.data, g.departmentId)}`,
                    nameOf(stages.data, g.lifecycleStageId) && `stage ${nameOf(stages.data, g.lifecycleStageId)}`,
                    nameOf(categories.data, g.documentCategoryId) && `category ${nameOf(categories.data, g.documentCategoryId)}`,
                  ].filter(Boolean);
                  return (
                    <li key={key(g)} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                      <span>
                        <span className="font-semibold">
                          {p ? `${MODULE_LABEL[p.module] ?? humanize(p.module)} · ${actionLabel(p.action)}` : g.permissionCode}
                        </span>{" "}
                        <span className="text-muted-foreground">only for {limits.join(", ")}</span>
                      </span>
                      {editable ? (
                        <Button variant="ghost" size="sm" aria-label="Remove limited permission" onClick={() => setDraft(grants.filter((x) => key(x) !== key(g)))}>
                          <Trash2 />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {editable ? (
              <ScopedGrantAdder
                perms={perms}
                departments={departments.data ?? []}
                stages={stages.data ?? []}
                categories={categories.data ?? []}
                onAdd={(g) => (grants.some((x) => key(x) === key(g)) ? undefined : setDraft([...grants, g]))}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {editable ? (
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
          <Button disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined)}>
            {save.isPending ? <Loader2 className="animate-spin" /> : null}
            Save permissions
          </Button>
          <Button variant="outline" disabled={!dirty} onClick={() => setDraft(null)}>
            <Undo2 /> Discard changes
          </Button>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {dirty ? "Unsaved changes. They apply to users on their next request after saving." : save.isSuccess ? "Saved." : ""}
          </span>
          {save.error ? <p role="alert" className="w-full text-sm text-destructive">{save.error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export default function RolesPage() {
  const { can } = useCurrentUser();
  const canEdit = can("role:configure");
  const roles = useQuery({ queryKey: ["roles"], queryFn: async () => (await api.get<RoleRow[]>("/roles")).data });
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<RoleRow | "new" | null>(null);
  const list = roles.data ?? [];
  const current = selected && list.some((r) => r.id === selected) ? selected : (list[0]?.id ?? null);

  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <AdminHeader
        title="Roles & permissions"
        description="What each role may see and do. Users get roles in Administration › Users."
        action={
          canEdit ? (
            <Button onClick={() => setForm("new")}>
              <Plus /> New role
            </Button>
          ) : null
        }
      />
      {form ? (
        <RoleForm
          key={form === "new" ? "new" : form.id}
          editing={form === "new" ? null : form}
          onDone={(id) => {
            setForm(null);
            if (id) setSelected(id);
          }}
        />
      ) : null}
      {roles.isLoading ? (
        <Spinner />
      ) : roles.isError ? (
        <ErrorMessage error={roles.error} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <Card>
            <CardContent className="p-2">
              <nav aria-label="Roles">
                <ul className="grid gap-1">
                  {list.map((r) => (
                    <li key={r.id}>
                      <button
                        onClick={() => setSelected(r.id)}
                        aria-current={current === r.id ? "true" : undefined}
                        className={cn("w-full rounded-md px-3 py-2 text-left text-sm", current === r.id ? "bg-muted font-semibold" : "hover:bg-muted/60")}
                      >
                        <span className="block">{r.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {r.userCount} user{r.userCount === 1 ? "" : "s"} · {r.code === SYSTEM_ADMIN ? "all permissions" : `${r.grantCount} grant${r.grantCount === 1 ? "" : "s"}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            </CardContent>
          </Card>
          {current ? <RoleEditor key={current} id={current} canEdit={canEdit} onRename={(r) => setForm(r)} onDeleted={() => setSelected(null)} /> : null}
        </div>
      )}
    </div>
  );
}
