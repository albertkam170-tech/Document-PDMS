"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Download, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { Suspense, useMemo, useRef, useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { ActiveBadge, AdminHeader, Code, FormActions, FormCard, TabBar, useAdminMutation, useUrlTab, usage } from "@/components/pdms/admin-kit";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils";

type Stage = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sequence: number;
  color: string | null;
  isActive: boolean;
  projectCount: number;
  categoryCount: number;
  workflowCount: number;
  grantCount: number;
};
type Category = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sequence: number;
  isRequired: boolean;
  numberPrefix: string | null;
  allowedExtensions: string;
  maxFileSizeMb: number;
  isActive: boolean;
  lifecycleStage: { id: string; code: string; name: string; sequence: number; isActive: boolean };
  documentCount: number;
  templateCount: number;
  projectTemplateCount: number;
  workflowCount: number;
  reminderRuleCount: number;
};
type Template = {
  id: string;
  name: string;
  version: string;
  mimeType: string;
  isActive: boolean;
  updatedAt: string;
  documentCategory: { id: string; code: string; name: string; lifecycleStage: { code: string; name: string } };
};

/** File types the server can verify by content (see file-validation.ts). */
const FILE_TYPES = [".pdf", ".docx", ".xlsx", ".pptx", ".doc", ".xls", ".ppt", ".mpp", ".png", ".jpg", ".jpeg", ".zip", ".csv", ".txt"];
const TYPE_LABEL: Record<string, string> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "application/msword": "Word 97",
  "application/vnd.ms-excel": "Excel 97",
  "application/vnd.ms-powerpoint": "PowerPoint 97",
  "application/vnd.ms-project": "Project",
  "application/zip": "ZIP",
  "text/csv": "CSV",
  "text/plain": "Text",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
};

const TABS = [
  ["stages", "Lifecycle stages"],
  ["categories", "Document categories"],
  ["templates", "Document templates"],
] as const;

const useStages = () => useQuery({ queryKey: ["admin-stages"], queryFn: async () => (await api.get<Stage[]>("/admin/lifecycle-stages")).data });
const STAGE_KEYS = [["admin-stages"], ["lifecycle-stages"]];

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

function StageForm({ editing, onDone }: { editing: Stage | null; onDone: () => void }) {
  const [v, setV] = useState({ code: editing?.code ?? "", name: editing?.name ?? "", description: editing?.description ?? "", color: editing?.color ?? "", isActive: editing?.isActive ?? true });
  const save = useAdminMutation(
    () => {
      const body = { name: v.name, description: v.description || null, color: v.color || null, isActive: v.isActive };
      return editing ? api.put(`/admin/lifecycle-stages/${editing.id}`, body) : api.post("/admin/lifecycle-stages", { ...body, code: v.code });
    },
    { invalidate: STAGE_KEYS, onSuccess: onDone },
  );
  const fe = save.fieldErrors;
  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "New lifecycle stage"} onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="s-code" error={fe.code} hint={editing ? "Fixed: workflow conditions and projects refer to it." : "e.g. QUALITY. Cannot be changed later."}>
          <Input id="s-code" value={v.code} disabled={!!editing} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="s-name" error={fe.name}>
          <Input id="s-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="s-desc" error={fe.description}>
            <Input id="s-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
        </div>
        <Field label="Colour" htmlFor="s-color" error={fe.color} hint="Optional accent for the stage.">
          <div className="flex gap-2">
            <input type="color" aria-label="Pick colour" className="h-10 w-12 cursor-pointer rounded-md border border-border bg-card" value={v.color || "#64748b"} onChange={(e) => setV({ ...v, color: e.target.value })} />
            <Input id="s-color" placeholder="#2563eb" value={v.color} onChange={(e) => setV({ ...v, color: e.target.value })} aria-invalid={!!fe.color} />
          </div>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} />
          Active (new projects get this stage)
        </label>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save changes" : "Create stage"} onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

function StagesTab({ canEdit }: { canEdit: boolean }) {
  const stages = useStages();
  const [editing, setEditing] = useState<Stage | "new" | null>(null);
  const reorder = useAdminMutation((ids: string[]) => api.put("/admin/lifecycle-stages/order", { ids }), { invalidate: STAGE_KEYS });
  const remove = useAdminMutation((id: string) => api.del(`/admin/lifecycle-stages/${id}`), { invalidate: STAGE_KEYS });
  const rows = stages.data ?? [];
  const move = (i: number, d: -1 | 1) => {
    const ids = rows.map((s) => s.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    reorder.mutate(ids);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          The order here is the order of the project lifecycle. Changes apply to projects created afterwards; an existing project offers a newly activated stage on its Lifecycle tab (Add to this project). Deactivating a stage keeps it in existing projects.
        </p>
        {canEdit ? (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New stage
          </Button>
        ) : null}
      </div>
      {editing ? <StageForm key={editing === "new" ? "new" : editing.id} editing={editing === "new" ? null : editing} onDone={() => setEditing(null)} /> : null}
      {reorder.error || remove.error ? <p role="alert" className="text-sm text-destructive">{reorder.error ?? remove.error}</p> : null}
      {stages.isLoading ? (
        <Spinner />
      ) : stages.isError ? (
        <ErrorMessage error={stages.error} />
      ) : (
        <ol className="grid gap-2" aria-busy={reorder.isPending}>
          {rows.map((s, i) => {
            const used = s.projectCount + s.categoryCount + s.workflowCount + s.grantCount > 0;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold tabular-nums">{s.sequence}</span>
                <span aria-hidden className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: s.color ?? "var(--border)" }} />
                <div className="min-w-48 flex-1">
                  <p className="font-semibold">
                    {s.name} <Code>{s.code}</Code>
                  </p>
                  <p className="text-sm text-muted-foreground">{s.description ?? "No description."}</p>
                  <p className="text-xs text-muted-foreground">{usage([[s.projectCount, "project"], [s.categoryCount, "document category"], [s.workflowCount, "workflow"], [s.grantCount, "limited permission"]])}</p>
                </div>
                <ActiveBadge active={s.isActive} />
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" aria-label={`Move ${s.name} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Move ${s.name} down`} disabled={i === rows.length - 1 || reorder.isPending} onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}>
                      <Pencil /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${s.name}`}
                      disabled={used || remove.isPending}
                      title={used ? "In use: deactivate it instead" : undefined}
                      onClick={() => window.confirm(`Delete the stage ${s.name}? This cannot be undone.`) && remove.mutate(s.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Document categories
// ---------------------------------------------------------------------------

function CategoryForm({ editing, stages, globalMax, defaultStage, onDone }: { editing: Category | null; stages: Stage[]; globalMax: number; defaultStage: string; onDone: () => void }) {
  const [v, setV] = useState({
    code: editing?.code ?? "",
    name: editing?.name ?? "",
    description: editing?.description ?? "",
    lifecycleStageId: editing?.lifecycleStage.id ?? defaultStage,
    sequence: editing ? String(editing.sequence) : "",
    isRequired: editing?.isRequired ?? true,
    numberPrefix: editing?.numberPrefix ?? "",
    types: new Set((editing?.allowedExtensions ?? ".pdf,.docx,.xlsx,.pptx,.png,.jpg").split(",")),
    maxFileSizeMb: String(editing?.maxFileSizeMb ?? 25),
    isActive: editing?.isActive ?? true,
  });
  const save = useAdminMutation(
    () => {
      const body = {
        name: v.name,
        description: v.description || null,
        lifecycleStageId: v.lifecycleStageId,
        ...(v.sequence !== "" ? { sequence: v.sequence } : {}),
        isRequired: v.isRequired,
        numberPrefix: v.numberPrefix || null,
        allowedExtensions: [...v.types].join(","),
        maxFileSizeMb: v.maxFileSizeMb,
        isActive: v.isActive,
      };
      return editing ? api.put(`/admin/document-categories/${editing.id}`, body) : api.post("/admin/document-categories", { ...body, code: v.code });
    },
    { invalidate: [["admin-categories"], ["document-categories"], ["admin-stages"]], onSuccess: onDone },
  );
  const fe = save.fieldErrors;
  const toggleType = (t: string) => {
    const next = new Set(v.types);
    if (next.has(t)) next.delete(t);
    else next.add(t);
    setV({ ...v, types: next });
  };
  const locked = !!editing && editing.documentCount > 0;

  return (
    <FormCard title={editing ? `Edit ${editing.name}` : "New document category"} onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Code" htmlFor="c-code" error={fe.code} hint={editing ? "Fixed: workflow conditions refer to it." : "e.g. QUALITY_PLAN. Cannot be changed later."}>
          <Input id="c-code" value={v.code} disabled={!!editing} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} aria-invalid={!!fe.code} />
        </Field>
        <Field label="Name" htmlFor="c-name" error={fe.name}>
          <Input id="c-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <Field label="Lifecycle stage" htmlFor="c-stage" error={fe.lifecycleStageId} hint={locked ? "Fixed: documents already use this category." : undefined}>
          <Select id="c-stage" value={v.lifecycleStageId} disabled={locked} onChange={(e) => setV({ ...v, lifecycleStageId: e.target.value })} aria-invalid={!!fe.lifecycleStageId}>
            <option value="">Choose…</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.sequence}. {s.name}
                {s.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Position in stage" htmlFor="c-seq" error={fe.sequence} hint={editing ? undefined : "Leave empty to add it at the end."}>
          <Input id="c-seq" type="number" min={0} max={999} value={v.sequence} onChange={(e) => setV({ ...v, sequence: e.target.value })} />
        </Field>
        <Field label="Document number prefix" htmlFor="c-prefix" error={fe.numberPrefix} hint="Numbers look like <project code>-<prefix>-001. Empty uses the code.">
          <Input id="c-prefix" value={v.numberPrefix} onChange={(e) => setV({ ...v, numberPrefix: e.target.value.toUpperCase() })} aria-invalid={!!fe.numberPrefix} />
        </Field>
        <Field label="Largest file (MB)" htmlFor="c-max" error={fe.maxFileSizeMb} hint={`The system limit of ${globalMax} MB applies when it is lower.`}>
          <Input id="c-max" type="number" min={1} max={2048} value={v.maxFileSizeMb} onChange={(e) => setV({ ...v, maxFileSizeMb: e.target.value })} aria-invalid={!!fe.maxFileSizeMb} />
        </Field>
        <fieldset className="md:col-span-2">
          <legend className="mb-2 text-sm font-semibold">Allowed file types</legend>
          <div className="flex flex-wrap gap-2">
            {FILE_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm">
                <input type="checkbox" className="size-4" checked={v.types.has(t)} onChange={() => toggleType(t)} />
                {t}
              </label>
            ))}
          </div>
          {fe.allowedExtensions ? <p role="alert" className="mt-1 text-sm text-destructive">{fe.allowedExtensions}</p> : null}
          <p className="mt-1 text-xs text-muted-foreground">Uploads are checked by content, not only by name.</p>
        </fieldset>
        <div className="md:col-span-2">
          <Field label="Description" htmlFor="c-desc" error={fe.description}>
            <Input id="c-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6 md:col-span-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4" checked={v.isRequired} onChange={(e) => setV({ ...v, isRequired: e.target.checked })} />
            Required by default
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} />
            Active
          </label>
        </div>
        <FormActions pending={save.isPending} submitLabel={editing ? "Save changes" : "Create category"} onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

function CategoriesTab({ canEdit }: { canEdit: boolean }) {
  const stages = useStages();
  const [stageId, setStageId] = useState("");
  const [active, setActive] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const list = useQuery({
    queryKey: ["admin-categories"],
    queryFn: async () => (await api.get<{ categories: Category[]; globalMaxUploadMb: number }>("/admin/document-categories")).data,
  });
  const remove = useAdminMutation((id: string) => api.del(`/admin/document-categories/${id}`), { invalidate: [["admin-categories"], ["document-categories"], ["admin-stages"]] });

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (list.data?.categories ?? []).filter(
      (c) =>
        (!stageId || c.lifecycleStage.id === stageId) &&
        (!active || String(c.isActive) === active) &&
        (!term || [c.code, c.name, c.numberPrefix ?? ""].some((s) => s.toLowerCase().includes(term))),
    );
  }, [list.data, stageId, active, q]);
  const groups = (stages.data ?? []).map((s) => ({ stage: s, items: rows.filter((c) => c.lifecycleStage.id === s.id) })).filter((g) => g.items.length);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search categories" placeholder="Search code, name or prefix" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Stage" className="w-48" value={stageId} onChange={(e) => setStageId(e.target.value)}>
          <option value="">All stages</option>
          {stages.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" className="w-40" value={active} onChange={(e) => setActive(e.target.value)}>
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </Select>
        {canEdit ? (
          <Button onClick={() => setEditing("new")}>
            <Plus /> New category
          </Button>
        ) : null}
      </div>
      {editing ? (
        <CategoryForm
          key={editing === "new" ? "new" : editing.id}
          editing={editing === "new" ? null : editing}
          stages={stages.data ?? []}
          globalMax={list.data?.globalMaxUploadMb ?? 50}
          defaultStage={stageId}
          onDone={() => setEditing(null)}
        />
      ) : null}
      {remove.error ? <p role="alert" className="text-sm text-destructive">{remove.error}</p> : null}
      {list.isLoading || stages.isLoading ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorMessage error={list.error} />
      ) : groups.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No categories match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-semibold">Category</th>
                <th className="py-2 pr-3 font-semibold">Number prefix</th>
                <th className="py-2 pr-3 font-semibold">Files</th>
                <th className="py-2 pr-3 font-semibold">Used by</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            {groups.map(({ stage, items }) => (
              <tbody key={stage.id}>
                <tr className="bg-muted/50">
                  <th colSpan={6} scope="colgroup" className="px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {stage.sequence}. {stage.name} {stage.isActive ? "" : "· inactive stage"}
                  </th>
                </tr>
                {items.map((c) => (
                  <tr key={c.id} className="border-b border-border last:border-0">
                    <td className="py-3 pr-3">
                      <p className="font-semibold">
                        {c.name} <Code>{c.code}</Code> {c.isRequired ? null : <Badge>Optional</Badge>}
                      </p>
                      {c.description ? <p className="text-muted-foreground">{c.description}</p> : null}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs">{c.numberPrefix ?? c.code}</td>
                    <td className="py-3 pr-3 text-muted-foreground">
                      {c.allowedExtensions.split(",").join(" ")}
                      <span className="block text-xs">up to {Math.min(c.maxFileSizeMb, list.data?.globalMaxUploadMb ?? c.maxFileSizeMb)} MB</span>
                    </td>
                    <td className="py-3 pr-3 text-muted-foreground">
                      {usage([[c.documentCount, "document"], [c.projectTemplateCount, "project template"], [c.templateCount, "blank form"], [c.workflowCount, "workflow"]])}
                    </td>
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
                            disabled={c.documentCount > 0 || remove.isPending}
                            title={c.documentCount > 0 ? "Documents use it: deactivate it instead" : undefined}
                            onClick={() => window.confirm(`Delete the category ${c.name}? It is also removed from project templates.`) && remove.mutate(c.id)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Document templates (blank forms)
// ---------------------------------------------------------------------------

function TemplateUpload({ categories, onDone }: { categories: Category[]; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({ documentCategoryId: "", name: "", version: "1.0" });
  const [fileError, setFileError] = useState<string | null>(null);
  const save = useAdminMutation(
    (file: File) => {
      const f = new FormData();
      f.set("file", file);
      f.set("documentCategoryId", v.documentCategoryId);
      f.set("name", v.name);
      f.set("version", v.version);
      return api.upload("/admin/document-templates", f);
    },
    { invalidate: [["admin-doc-templates"], ["admin-categories"], ["document-templates"]], onSuccess: onDone },
  );
  const fe = save.fieldErrors;
  return (
    <FormCard title="Upload a blank form" onClose={onDone}>
      <form
        noValidate
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const file = fileRef.current?.files?.[0];
          if (!file) return setFileError("Choose a file.");
          setFileError(null);
          save.mutate(file);
        }}
      >
        <Field label="Document category" htmlFor="t-cat" error={fe.documentCategoryId}>
          <Select
            id="t-cat"
            value={v.documentCategoryId}
            onChange={(e) => {
              const c = categories.find((x) => x.id === e.target.value);
              setV({ ...v, documentCategoryId: e.target.value, name: v.name || (c ? `${c.name} form` : "") });
            }}
            aria-invalid={!!fe.documentCategoryId}
          >
            <option value="">Choose…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.lifecycleStage.name} · {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name" htmlFor="t-name" error={fe.name}>
          <Input id="t-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!fe.name} />
        </Field>
        <Field label="Version" htmlFor="t-version" error={fe.version}>
          <Input id="t-version" value={v.version} onChange={(e) => setV({ ...v, version: e.target.value })} />
        </Field>
        <Field label="File" htmlFor="t-file" error={fileError ?? undefined} hint="Word, Excel, PowerPoint, PDF and other supported types; checked by content.">
          <input id="t-file" ref={fileRef} type="file" accept={FILE_TYPES.join(",")} className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-card file:px-3 file:py-2 file:text-sm file:font-semibold" />
        </Field>
        <FormActions pending={save.isPending} submitLabel="Upload" onCancel={onDone} error={save.error} />
      </form>
    </FormCard>
  );
}

function TemplatesTab({ canEdit }: { canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const list = useQuery({ queryKey: ["admin-doc-templates"], queryFn: async () => (await api.get<Template[]>("/admin/document-templates")).data });
  const categories = useQuery({
    queryKey: ["admin-categories"],
    queryFn: async () => (await api.get<{ categories: Category[]; globalMaxUploadMb: number }>("/admin/document-categories")).data,
  });
  const keys = [["admin-doc-templates"], ["admin-categories"], ["document-templates"]];
  const toggle = useAdminMutation((t: Template) => api.put(`/admin/document-templates/${t.id}`, { isActive: !t.isActive }), { invalidate: keys });
  const remove = useAdminMutation((id: string) => api.del(`/admin/document-templates/${id}`), { invalidate: keys });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Blank forms people download from a document page and fill in, such as a Project Charter in Word. Only active forms are offered; to update one, upload the new version and deactivate the old.
        </p>
        {canEdit ? (
          <Button onClick={() => setAdding(true)}>
            <Upload /> Upload form
          </Button>
        ) : null}
      </div>
      {adding ? <TemplateUpload categories={(categories.data?.categories ?? []).filter((c) => c.isActive)} onDone={() => setAdding(false)} /> : null}
      {toggle.error || remove.error ? <p role="alert" className="text-sm text-destructive">{toggle.error ?? remove.error}</p> : null}
      {list.isLoading ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorMessage error={list.error} />
      ) : (list.data ?? []).length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No blank forms yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-border text-left text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-semibold">Form</th>
                <th className="py-2 pr-3 font-semibold">Document category</th>
                <th className="py-2 pr-3 font-semibold">Type</th>
                <th className="py-2 pr-3 font-semibold">Updated</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {list.data!.map((t) => (
                <tr key={t.id} className="border-b border-border last:border-0">
                  <td className="py-3 pr-3 font-semibold">
                    {t.name} <span className="font-normal text-muted-foreground">v{t.version}</span>
                  </td>
                  <td className="py-3 pr-3">
                    {t.documentCategory.name}
                    <span className="block text-xs text-muted-foreground">{t.documentCategory.lifecycleStage.name}</span>
                  </td>
                  <td className="py-3 pr-3 text-muted-foreground">{TYPE_LABEL[t.mimeType] ?? t.mimeType}</td>
                  <td className="py-3 pr-3 text-muted-foreground">{formatDateTime(t.updatedAt)}</td>
                  <td className="py-3 pr-3">
                    <ActiveBadge active={t.isActive} />
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <Button variant="ghost" size="sm" asChild>
                      <a href={`/api/v1/document-templates/${t.id}/download`} aria-label={`Download ${t.name}`}>
                        <Download /> Download
                      </a>
                    </Button>
                    {canEdit ? (
                      <>
                        <Button variant="ghost" size="sm" disabled={toggle.isPending} onClick={() => toggle.mutate(t)}>
                          {t.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${t.name}`}
                          disabled={remove.isPending}
                          onClick={() => window.confirm(`Delete the form ${t.name} v${t.version}?`) && remove.mutate(t.id)}
                        >
                          <Trash2 />
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LifecycleAdmin() {
  const { can } = useCurrentUser();
  const canEdit = can("config:configure");
  const { tab, setTab } = useUrlTab(TABS);
  return (
    <div className="mx-auto grid max-w-7xl gap-5">
      <AdminHeader title="Lifecycle & documents" description="The project lifecycle stages, the documents each stage needs, and blank forms to download." />
      <TabBar tabs={TABS} tab={tab} setTab={setTab} label="Lifecycle and documents" />
      <Card>
        <CardContent className="pt-6">
          {tab === "stages" ? <StagesTab canEdit={canEdit} /> : null}
          {tab === "categories" ? <CategoriesTab canEdit={canEdit} /> : null}
          {tab === "templates" ? <TemplatesTab canEdit={canEdit} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

export default function LifecycleAdminPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <LifecycleAdmin />
    </Suspense>
  );
}
