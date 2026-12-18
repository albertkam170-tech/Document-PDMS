"use client";

import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Suspense, useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { ActiveBadge, AdminHeader, Code, FormActions, FormCard, TabBar, useAdminMutation, useUrlTab, usage } from "@/components/pdms/admin-kit";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";

type PCategory = { id: string; code: string; name: string; description: string | null; isActive: boolean; projectCount: number; templateCount: number };
type StageRef = { id: string; code: string; name: string; sequence: number; isActive: boolean };
type TDoc = { id: string; isRequired: boolean; dueOffsetDays: number; documentCategory: { id: string; code: string; name: string; isActive: boolean; sequence: number; lifecycleStage: StageRef } };
type Template = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  category: { id: string; code: string; name: string } | null;
  projectCount: number;
  documentCount: number;
  effectiveDocumentCount: number;
  documents: TDoc[];
};
type DocCategory = { id: string; code: string; name: string; isRequired: boolean; isActive: boolean; sequence: number; lifecycleStage: StageRef };

const TABS = [
  ["templates", "Project templates"],
  ["categories", "Project categories"],
] as const;
const KEYS = [["admin-project-templates"], ["admin-project-categories"], ["project-templates"], ["project-categories"]];

type Row = { include: boolean; isRequired: boolean; dueOffsetDays: string };

function TemplateForm({ editing, categories, docCategories, onDone }: { editing: Template | null; categories: PCategory[]; docCategories: DocCategory[]; onDone: () => void }) {
  const [v, setV] = useState({
    code: editing?.code ?? "",
    name: editing?.name ?? "",
    description: editing?.description ?? "",
    categoryId: editing?.category?.id ?? "",
    isActive: editing?.isActive ?? true,
  });
  const [rows, setRows] = useState<Record<string, Row>>(() => {
    const out: Record<string, Row> = {};
    for (const c of docCategories) {
      const d = editing?.documents.find((x) => x.documentCategory.id === c.id);
      out[c.id] = d
        ? { include: true, isRequired: d.isRequired, dueOffsetDays: String(d.dueOffsetDays) }
        : { include: !editing && c.isActive, isRequired: c.isRequired, dueOffsetDays: "14" };
    }
    return out;
  });
  const setRow = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id]!, ...patch } }));
  const save = useAdminMutation(
    () => {
      const documents = Object.entries(rows)
        .filter(([, r]) => r.include)
        .map(([documentCategoryId, r]) => ({ documentCategoryId, isRequired: r.isRequired, dueOffsetDays: r.dueOffsetDays === "" ? 14 : r.dueOffsetDays }));
      const body = { name: v.name, description: v.description || null, categoryId: v.categoryId || null, isActive: v.isActive, documents };
      return editing ? api.put(`/admin/project-templates/${editing.id}`, body) : api.post("/admin/project-templates", { ...body, code: v.code });
    },
    { invalidate: KEYS, onSuccess: onDone },
  );
  const fe = save.fieldErrors;
  const stages = [...new Map(docCategories.map((c) => [c.lifecycleStage.id, c.lifecycleStage])).values()].sort((a, b) => a.sequence - b.sequence);
  const included = Object.values(rows).filter((r) => r.include).length;
  const setStage = (stageId: string, include: boolean) =>
    setRows((r) => {
      const next = { ...r };
      for (const c of docCategories) if (c.lifecycleStage.id === stageId) next[c.id] = { ...next[c.id]!, include };
      return next;
    });

  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "New project template"} onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="pt-code" error={fe.code} hint={editing ? "Fixed after creation." : "e.g. IT_STANDARD. Cannot be changed later."}>
          <Input id="pt-code" value={v.code} disabled={!!editing} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="pt-name" error={fe.name}>
          <Input id="pt-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <Field label="Project category" htmlFor="pt-cat" error={fe.categoryId}>
          <Select id="pt-cat" value={v.categoryId} onChange={(e) => setV({ ...v, categoryId: e.target.value })}>
            <option value="">— Any</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} />
          Active (offered when creating a project)
        </label>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="pt-desc" error={fe.description}>
            <Input id="pt-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
        </div>

        <fieldset className="grid gap-3 md:col-span-2">
          <legend className="text-sm font-semibold">Documents a new project gets ({included})</legend>
          <p className="text-xs text-muted-foreground">
            Due date = stage planned start + days, capped at the stage end. Changes apply to projects created afterwards.
          </p>
          {fe.documents ? <p role="alert" className="text-sm text-destructive">{fe.documents}</p> : null}
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Include</th>
                  <th className="py-2 pr-3 font-semibold">Document</th>
                  <th className="py-2 pr-3 font-semibold">Required</th>
                  <th className="py-2 pr-3 font-semibold">Due (days after stage start)</th>
                </tr>
              </thead>
              {stages.map((s) => {
                const cats = docCategories.filter((c) => c.lifecycleStage.id === s.id);
                const all = cats.every((c) => rows[c.id]?.include);
                return (
                  <tbody key={s.id}>
                    <tr className="bg-muted/50">
                      <td className="px-3 py-1.5">
                        <input type="checkbox" className="size-4" checked={all} onChange={(e) => setStage(s.id, e.target.checked)} aria-label={`Include every document of ${s.name}`} />
                      </td>
                      <th colSpan={3} scope="colgroup" className="py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {s.sequence}. {s.name} {s.isActive ? "" : "· inactive stage (skipped)"}
                      </th>
                    </tr>
                    {cats.map((c) => {
                      const r = rows[c.id]!;
                      return (
                        <tr key={c.id} className="border-b border-border last:border-0">
                          <td className="px-3 py-2">
                            <input type="checkbox" className="size-4" checked={r.include} onChange={(e) => setRow(c.id, { include: e.target.checked })} aria-label={`Include ${c.name}`} />
                          </td>
                          <td className="py-2 pr-3">
                            {c.name} {c.isActive ? null : <Badge>Inactive (skipped)</Badge>}
                          </td>
                          <td className="py-2 pr-3">
                            <input type="checkbox" className="size-4" disabled={!r.include} checked={r.isRequired} onChange={(e) => setRow(c.id, { isRequired: e.target.checked })} aria-label={`${c.name} required`} />
                          </td>
                          <td className="py-2 pr-3">
                            <Input
                              type="number"
                              min={0}
                              max={730}
                              className="h-9 w-24"
                              disabled={!r.include}
                              value={r.dueOffsetDays}
                              onChange={(e) => setRow(c.id, { dueOffsetDays: e.target.value })}
                              aria-label={`${c.name} due offset in days`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        </fieldset>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save changes" : "Create template"} onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

function TemplatesTab({ canEdit }: { canEdit: boolean }) {
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const list = useQuery({ queryKey: ["admin-project-templates"], queryFn: async () => (await api.get<Template[]>("/admin/project-templates")).data });
  const categories = useQuery({ queryKey: ["admin-project-categories"], queryFn: async () => (await api.get<PCategory[]>("/admin/project-categories")).data });
  const docCategories = useQuery({
    queryKey: ["admin-categories"],
    queryFn: async () => (await api.get<{ categories: DocCategory[] }>("/admin/document-categories")).data,
  });
  const remove = useAdminMutation((id: string) => api.del(`/admin/project-templates/${id}`), { invalidate: KEYS });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">A template decides which documents a new project starts with, whether each is required, and when it is due.</p>
        {canEdit ? (
          <Button onClick={() => setEditing("new")} disabled={!docCategories.data}>
            <Plus /> New template
          </Button>
        ) : null}
      </div>
      {editing && docCategories.data ? (
        <TemplateForm
          key={editing === "new" ? "new" : editing.id}
          editing={editing === "new" ? null : editing}
          categories={categories.data ?? []}
          docCategories={docCategories.data.categories}
          onDone={() => setEditing(null)}
        />
      ) : null}
      {remove.error ? <p role="alert" className="text-sm text-destructive">{remove.error}</p> : null}
      {list.isLoading ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorMessage error={list.error} />
      ) : (list.data ?? []).length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No templates yet.</p>
      ) : (
        <ul className="grid gap-3">
          {list.data!.map((t) => {
            const perStage = [...new Map(t.documents.map((d) => [d.documentCategory.lifecycleStage.id, d.documentCategory.lifecycleStage])).values()].map((s) => ({
              s,
              n: t.documents.filter((d) => d.documentCategory.lifecycleStage.id === s.id).length,
            }));
            return (
              <li key={t.id} className="grid gap-2 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {t.name} <Code>{t.code}</Code> {t.category ? <Badge tone="blue">{t.category.name}</Badge> : null}
                    </p>
                    {t.description ? <p className="text-sm text-muted-foreground">{t.description}</p> : null}
                    <p className="text-sm text-muted-foreground">
                      {t.documentCount} document{t.documentCount === 1 ? "" : "s"}
                      {t.effectiveDocumentCount !== t.documentCount ? ` (${t.effectiveDocumentCount} active)` : ""} · {usage([[t.projectCount, "project"]])}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <ActiveBadge active={t.isActive} />
                    {canEdit ? (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => setEditing(t)} disabled={!docCategories.data} aria-label={`Edit ${t.name}`}>
                          <Pencil /> Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${t.name}`}
                          disabled={remove.isPending}
                          onClick={() => window.confirm(`Delete the template ${t.name}? Projects made from it keep their documents.`) && remove.mutate(t.id)}
                        >
                          <Trash2 />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {perStage.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {perStage.map(({ s, n }) => (
                      <span key={s.id} className="rounded-md bg-muted px-2 py-0.5 text-xs">
                        {s.name}: {n}
                      </span>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CategoryForm({ editing, onDone }: { editing: PCategory | null; onDone: () => void }) {
  const [v, setV] = useState({ code: editing?.code ?? "", name: editing?.name ?? "", description: editing?.description ?? "", isActive: editing?.isActive ?? true });
  const save = useAdminMutation(
    () => {
      const body = { name: v.name, description: v.description || null, isActive: v.isActive };
      return editing ? api.put(`/admin/project-categories/${editing.id}`, body) : api.post("/admin/project-categories", { ...body, code: v.code });
    },
    { invalidate: KEYS, onSuccess: onDone },
  );
  const fe = save.fieldErrors;
  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "New project category"} onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="pc-code" error={fe.code} hint={editing ? "Fixed: workflow conditions refer to it." : "Cannot be changed later."}>
          <Input id="pc-code" value={v.code} disabled={!!editing} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="pc-name" error={fe.name}>
          <Input id="pc-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="pc-desc" error={fe.description}>
            <Input id="pc-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} />
          Active
        </label>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save changes" : "Create category"} onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

function CategoriesTab({ canEdit }: { canEdit: boolean }) {
  const [editing, setEditing] = useState<PCategory | "new" | null>(null);
  const list = useQuery({ queryKey: ["admin-project-categories"], queryFn: async () => (await api.get<PCategory[]>("/admin/project-categories")).data });
  const remove = useAdminMutation((id: string) => api.del(`/admin/project-categories/${id}`), { invalidate: KEYS });
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">Categories group projects in filters and reports, and can steer workflows (condition: project category code).</p>
        {canEdit ? (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New category
          </Button>
        ) : null}
      </div>
      {editing ? <CategoryForm key={editing === "new" ? "new" : editing.id} editing={editing === "new" ? null : editing} onDone={() => setEditing(null)} /> : null}
      {remove.error ? <p role="alert" className="text-sm text-destructive">{remove.error}</p> : null}
      {list.isLoading ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorMessage error={list.error} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-border text-left text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-semibold">Category</th>
                <th className="py-2 pr-3 font-semibold">Used by</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).map((c) => {
                const used = c.projectCount + c.templateCount > 0;
                return (
                  <tr key={c.id} className="border-b border-border last:border-0">
                    <td className="py-3 pr-3">
                      <p className="font-semibold">
                        {c.name} <Code>{c.code}</Code>
                      </p>
                      {c.description ? <p className="text-muted-foreground">{c.description}</p> : null}
                    </td>
                    <td className="py-3 pr-3 text-muted-foreground">{usage([[c.projectCount, "project"], [c.templateCount, "template"]])}</td>
                    <td className="py-3 pr-3">
                      <ActiveBadge active={c.isActive} />
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {canEdit ? (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                            <Pencil /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${c.name}`}
                            disabled={used || remove.isPending}
                            title={used ? "In use: deactivate it instead" : undefined}
                            onClick={() => window.confirm(`Delete the category ${c.name}?`) && remove.mutate(c.id)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProjectTemplatesAdmin() {
  const { can } = useCurrentUser();
  const canEdit = can("config:configure");
  const { tab, setTab } = useUrlTab(TABS);
  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <AdminHeader title="Project templates" description="Starting document sets for new projects, and the categories projects are grouped in." />
      <TabBar tabs={TABS} tab={tab} setTab={setTab} label="Project templates" />
      <Card>
        <CardContent className="pt-6">{tab === "templates" ? <TemplatesTab canEdit={canEdit} /> : <CategoriesTab canEdit={canEdit} />}</CardContent>
      </Card>
    </div>
  );
}

export default function ProjectTemplatesAdminPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ProjectTemplatesAdmin />
    </Suspense>
  );
}
