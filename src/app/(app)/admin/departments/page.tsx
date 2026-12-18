"use client";

import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { ActiveBadge, AdminHeader, Code, FormActions, FormCard, useAdminMutation, usage } from "@/components/pdms/admin-kit";
import { UserPicker } from "@/components/pdms/pickers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";

type Dept = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  parentId: string | null;
  parent: { id: string; name: string } | null;
  manager: { id: string; fullName: string } | null;
  _count: { users: number; children: number };
};

/** Depth-first order so sub-departments sit under their parent. */
function asTree(rows: Dept[]) {
  const byParent = new Map<string | null, Dept[]>();
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const key = r.parentId && ids.has(r.parentId) ? r.parentId : null;
    byParent.set(key, [...(byParent.get(key) ?? []), r]);
  }
  const out: { d: Dept; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const d of (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ d, depth });
      if (depth < 10) walk(d.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** A department and everything below it: not allowed as its own parent. */
function descendants(rows: Dept[], id: string) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) {
      if (r.parentId && out.has(r.parentId) && !out.has(r.id)) {
        out.add(r.id);
        grew = true;
      }
    }
  }
  return out;
}

function DeptForm({ editing, all, onDone }: { editing: Dept | null; all: Dept[]; onDone: () => void }) {
  const [v, setV] = useState({
    code: editing?.code ?? "",
    name: editing?.name ?? "",
    description: editing?.description ?? "",
    parentId: editing?.parentId ?? "",
    managerId: editing?.manager?.id ?? "",
    isActive: editing?.isActive ?? true,
  });
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }));
  const save = useAdminMutation(
    () => {
      const body = { name: v.name, description: v.description || null, parentId: v.parentId || null, managerId: v.managerId || null, isActive: v.isActive };
      return editing ? api.put(`/departments/${editing.id}`, body) : api.post("/departments", { ...body, code: v.code });
    },
    { invalidate: [["departments"], ["lookup-departments"]], onSuccess: onDone },
  );
  const blocked = editing ? descendants(all, editing.id) : new Set<string>();
  const fe = save.fieldErrors;

  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "New department"} onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="d-code" error={fe.code} hint={editing ? "Fixed: workflow conditions refer to it." : "A–Z, 0–9, dash or underscore. Cannot be changed later."}>
          <Input id="d-code" value={v.code} disabled={!!editing} onChange={(e) => set({ code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="d-name" error={fe.name}>
          <Input id="d-name" value={v.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <Field label="Parent department" htmlFor="d-parent" error={fe.parentId}>
          <Select id="d-parent" value={v.parentId} onChange={(e) => set({ parentId: e.target.value })}>
            <option value="">— None (top level)</option>
            {all
              .filter((d) => !blocked.has(d.id))
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Manager" htmlFor="d-manager" error={fe.managerId} hint="Approver for workflow levels of type Department manager.">
          <UserPicker id="d-manager" value={v.managerId} onChange={(id) => set({ managerId: id })} current={editing?.manager ?? null} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="d-desc" error={fe.description}>
            <Input id="d-desc" value={v.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={v.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
          Active
        </label>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save changes" : "Create department"} onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

export default function DepartmentsPage() {
  const { can } = useCurrentUser();
  const canEdit = can("department:configure");
  const [editing, setEditing] = useState<Dept | "new" | null>(null);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["departments"], queryFn: async () => (await api.get<Dept[]>("/departments")).data });
  const remove = useAdminMutation((id: string) => api.del(`/departments/${id}`), { invalidate: [["departments"], ["lookup-departments"]] });

  const rows = useMemo(() => {
    const all = list.data ?? [];
    const term = q.trim().toLowerCase();
    if (!term) return asTree(all);
    return all
      .filter((d) => [d.code, d.name, d.manager?.fullName ?? ""].some((s) => s.toLowerCase().includes(term)))
      .map((d) => ({ d, depth: 0 }));
  }, [list.data, q]);

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <AdminHeader
        title="Departments"
        description="Organisation units, their managers (used as approvers) and reporting lines."
        action={
          canEdit ? (
            <Button onClick={() => setEditing("new")}>
              <Plus /> New department
            </Button>
          ) : null
        }
      />
      {editing ? (
        <DeptForm key={editing === "new" ? "new" : editing.id} editing={editing === "new" ? null : editing} all={list.data ?? []} onDone={() => setEditing(null)} />
      ) : null}
      <Card>
        <CardContent className="grid gap-4 pt-5">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search departments" placeholder="Search code, name or manager" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {remove.error ? <p role="alert" className="text-sm text-destructive">{remove.error}</p> : null}
          {list.isLoading ? (
            <Spinner />
          ) : list.isError ? (
            <ErrorMessage error={list.error} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="border-b border-border text-left text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Department</th>
                    <th className="py-2 pr-3 font-semibold">Manager</th>
                    <th className="py-2 pr-3 font-semibold">Used by</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-muted-foreground">
                        No departments match.
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ d, depth }) => (
                      <tr key={d.id} className="border-b border-border last:border-0">
                        <td className="py-3 pr-3">
                          <div style={{ paddingLeft: depth * 20 }} className="flex items-start gap-2">
                            {depth ? <span aria-hidden className="text-muted-foreground">└</span> : null}
                            <div>
                              <p className="font-semibold">
                                {d.name} <Code>{d.code}</Code>
                              </p>
                              {d.description ? <p className="text-muted-foreground">{d.description}</p> : null}
                              {q && d.parent ? <p className="text-xs text-muted-foreground">Under {d.parent.name}</p> : null}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-3">{d.manager?.fullName ?? <span className="text-muted-foreground">Not set</span>}</td>
                        <td className="py-3 pr-3 text-muted-foreground">{usage([[d._count.users, "user"], [d._count.children, "sub-department"]])}</td>
                        <td className="py-3 pr-3">
                          <ActiveBadge active={d.isActive} />
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {canEdit ? (
                            <>
                              <Button variant="ghost" size="sm" onClick={() => setEditing(d)} aria-label={`Edit ${d.name}`}>
                                <Pencil /> Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${d.name}`}
                                disabled={remove.isPending}
                                title={d._count.users || d._count.children ? "Move its users and sub-departments first" : undefined}
                                onClick={() => window.confirm(`Delete department ${d.name}?`) && remove.mutate(d.id)}
                              >
                                <Trash2 />
                              </Button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
