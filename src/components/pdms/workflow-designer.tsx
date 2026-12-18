"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, Power, Save, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api-client";
import { cn, formatDateTime, humanize } from "@/lib/utils";
import { errorText, Spinner } from "./common";
import { UserPicker } from "./pickers";
import type { Tone } from "./types";

export const WF_STATUS_TONE: Record<string, Tone> = { ACTIVE: "green", DRAFT: "yellow", INACTIVE: "gray" };
export const CATEGORY_LABEL: Record<string, string> = {
  DOCUMENT: "Document",
  CHANGE_REQUEST: "Change request",
  BUDGET: "Budget line",
  CLOSURE: "Project closure",
  STAGE_GATE: "Stage gate",
};
const APPROVER_LABEL: Record<string, string> = {
  PROJECT_MANAGER: "Project manager",
  PROJECT_SPONSOR: "Project sponsor",
  DEPARTMENT_MANAGER: "Department manager",
  SUBMITTER_MANAGER: "Submitter's manager",
  ROLE: "Everyone with a role",
  PROJECT_ROLE: "Project members with a project role",
  USER: "A named person",
};
const OP_LABEL: Record<string, string> = { eq: "=", ne: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤", in: "is one of", nin: "is none of", exists: "is set" };

type Opt = { id: string; code: string; name: string };
type Meta = {
  categories: string[];
  approvalModes: string[];
  approverTypes: string[];
  projectRoles: string[];
  escalateToTypes: string[];
  rejectBehaviours: string[];
  conditionFields: { key: string; label: string; type: "number" | "string" }[];
  conditionOps: string[];
  roles: Opt[];
  departments: (Opt & { manager: { fullName: string } | null })[];
  lifecycleStages: Opt[];
  documentCategories: (Opt & { lifecycleStageId: string })[];
};

type Person = { id: string; fullName: string };
type ApproverDraft = { approverType: string; userId: string; user?: Person | null; roleId: string; departmentId: string; projectRole: string; isRequired: boolean };
type Leaf = { field: string; op: string; value: string };
type CondDraft = { mode: "none" | "all" | "any" | "json"; rows: Leaf[]; json: string };
type LevelDraft = {
  key: string;
  name: string;
  approvalMode: string;
  slaHours: string;
  escalationAfterHours: string;
  escalateToType: string;
  escalateToRoleId: string;
  escalateToUserId: string;
  escalateToUser?: Person | null;
  condition: CondDraft;
  approvers: ApproverDraft[];
};
type Draft = {
  code: string;
  name: string;
  category: string;
  description: string;
  lifecycleStageId: string;
  documentCategoryId: string;
  onReject: string;
  onRevision: string;
  restartFrom: string;
  levels: LevelDraft[];
};

type ApiLeaf = { field: string; op: string; value?: unknown };
type ApiCondition = { all: ApiCondition[] } | { any: ApiCondition[] } | { not: ApiCondition } | ApiLeaf;
type Definition = {
  id: string;
  code: string;
  version: number;
  name: string;
  category: string;
  description: string | null;
  lifecycleStage: Opt | null;
  documentCategory: Opt | null;
  status: string;
  onReject: string;
  onRevision: string;
  restartFrom: string;
  activatedAt: string | null;
  updatedAt: string;
  instanceCount: number;
  versions: { id: string; version: number; status: string; updatedAt: string }[];
  levels: {
    name: string;
    approvalMode: string;
    condition: ApiCondition | null;
    slaHours: number | null;
    escalationAfterHours: number | null;
    escalateToType: string | null;
    escalateToRole: Opt | null;
    escalateToUser: Person | null;
    approvers: { approverType: string; user: Person | null; role: Opt | null; department: Opt | null; projectRole: string | null; isRequired: boolean }[];
  }[];
};

let seq = 0;
const newKey = () => `l${++seq}`;
const emptyApprover = (): ApproverDraft => ({ approverType: "PROJECT_MANAGER", userId: "", roleId: "", departmentId: "", projectRole: "", isRequired: true });
const emptyLevel = (name = ""): LevelDraft => ({
  key: newKey(),
  name,
  approvalMode: "ALL",
  slaHours: "48",
  escalationAfterHours: "",
  escalateToType: "",
  escalateToRoleId: "",
  escalateToUserId: "",
  condition: { mode: "none", rows: [], json: "" },
  approvers: [emptyApprover()],
});
const blank = (): Draft => ({
  code: "",
  name: "",
  category: "DOCUMENT",
  description: "",
  lifecycleStageId: "",
  documentCategoryId: "",
  onReject: "RETURN_TO_SUBMITTER",
  onRevision: "RETURN_TO_SUBMITTER",
  restartFrom: "FIRST_LEVEL",
  levels: [emptyLevel("Project manager review")],
});

function condToDraft(c: ApiCondition | null): CondDraft {
  if (!c) return { mode: "none", rows: [], json: "" };
  const isLeaf = (x: ApiCondition): x is ApiLeaf => "field" in x;
  const toRow = (x: ApiLeaf): Leaf => ({ field: x.field, op: x.op, value: Array.isArray(x.value) ? x.value.join(", ") : x.value === undefined ? "" : String(x.value) });
  if (isLeaf(c)) return { mode: "all", rows: [toRow(c)], json: "" };
  if ("all" in c && c.all.every(isLeaf)) return { mode: "all", rows: c.all.map(toRow), json: "" };
  if ("any" in c && c.any.every(isLeaf)) return { mode: "any", rows: c.any.map(toRow), json: "" };
  return { mode: "json", rows: [], json: JSON.stringify(c, null, 2) };
}

function toDraft(d: Definition): Draft {
  return {
    code: d.code,
    name: d.name,
    category: d.category,
    description: d.description ?? "",
    lifecycleStageId: d.lifecycleStage?.id ?? "",
    documentCategoryId: d.documentCategory?.id ?? "",
    onReject: d.onReject,
    onRevision: d.onRevision,
    restartFrom: d.restartFrom,
    levels: d.levels.map((l) => ({
      key: newKey(),
      name: l.name,
      approvalMode: l.approvalMode,
      slaHours: l.slaHours?.toString() ?? "",
      escalationAfterHours: l.escalationAfterHours?.toString() ?? "",
      escalateToType: l.escalateToType ?? "",
      escalateToRoleId: l.escalateToRole?.id ?? "",
      escalateToUserId: l.escalateToUser?.id ?? "",
      escalateToUser: l.escalateToUser,
      condition: condToDraft(l.condition),
      approvers: l.approvers.map((a) => ({
        approverType: a.approverType,
        userId: a.user?.id ?? "",
        user: a.user,
        roleId: a.role?.id ?? "",
        departmentId: a.department?.id ?? "",
        projectRole: a.projectRole ?? "",
        isRequired: a.isRequired,
      })),
    })),
  };
}

/** Builds the API payload; throws a readable message for a condition the builder cannot express. */
function toPayload(d: Draft, meta: Meta) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s));
  const fieldType = (k: string) => meta.conditionFields.find((f) => f.key === k)?.type ?? "string";
  const leafValue = (r: Leaf) => {
    if (r.op === "exists") return undefined;
    const parse = (v: string) => (fieldType(r.field) === "number" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : v.trim());
    return r.op === "in" || r.op === "nin" ? r.value.split(",").map(parse).filter((v) => v !== "") : parse(r.value);
  };
  return {
    code: d.code,
    name: d.name,
    category: d.category,
    description: d.description || null,
    lifecycleStageId: d.lifecycleStageId || null,
    documentCategoryId: d.documentCategoryId || null,
    onReject: d.onReject,
    onRevision: d.onRevision,
    restartFrom: d.restartFrom,
    levels: d.levels.map((l, i) => {
      let condition: unknown = null;
      if (l.condition.mode === "json") {
        try {
          condition = l.condition.json.trim() ? JSON.parse(l.condition.json) : null;
        } catch {
          throw new Error(`Level ${i + 1}: the condition is not valid JSON`);
        }
      } else if (l.condition.mode !== "none" && l.condition.rows.length) {
        const rows = l.condition.rows.map((r) => ({ field: r.field, op: r.op, ...(r.op === "exists" ? {} : { value: leafValue(r) }) }));
        condition = { [l.condition.mode]: rows };
      }
      return {
        name: l.name,
        approvalMode: l.approvalMode,
        condition,
        slaHours: num(l.slaHours),
        escalationAfterHours: num(l.escalationAfterHours),
        escalateToType: l.escalateToType || null,
        escalateToRoleId: l.escalateToType === "ROLE" ? l.escalateToRoleId || null : null,
        escalateToUserId: l.escalateToType === "USER" ? l.escalateToUserId || null : null,
        approvers: l.approvers.map((a) => ({
          approverType: a.approverType,
          userId: a.approverType === "USER" ? a.userId || null : null,
          roleId: a.approverType === "ROLE" ? a.roleId || null : null,
          departmentId: ["ROLE", "DEPARTMENT_MANAGER"].includes(a.approverType) ? a.departmentId || null : null,
          projectRole: a.approverType === "PROJECT_ROLE" ? a.projectRole || null : null,
          isRequired: a.isRequired,
        })),
      };
    }),
  };
}

/** "levels.1.approvers.0.roleId" → "Level 2, approver 1: …" */
function issueText(e: unknown) {
  if (!(e instanceof ApiError)) return [errorText(e)];
  const issues = (e.details?.issues as { path: string; message: string }[] | undefined) ?? [];
  if (!issues.length) return [e.message];
  return issues.map((i) => {
    const p = i.path
      .replace(/^levels\.(\d+)/, (_, n) => `Level ${Number(n) + 1}`)
      .replace(/\.approvers\.(\d+)/, (_, n) => `, approver ${Number(n) + 1}`)
      .replace(/\.condition.*/, ", condition")
      .replace(/\.(\w+)$/, (_, f) => ` (${humanize(f)})`);
    return `${p || "Workflow"}: ${i.message}`;
  });
}

function ConditionEditor({ value, onChange, meta, idPrefix }: { value: CondDraft; onChange: (c: CondDraft) => void; meta: Meta; idPrefix: string }) {
  const setRow = (i: number, r: Partial<Leaf>) => onChange({ ...value, rows: value.rows.map((x, j) => (j === i ? { ...x, ...r } : x)) });
  return (
    <div className="grid gap-2">
      <Field label="Condition" htmlFor={`${idPrefix}-cmode`} hint="A level whose condition is not met is skipped.">
        <Select
          id={`${idPrefix}-cmode`}
          value={value.mode}
          onChange={(e) => {
            const mode = e.target.value as CondDraft["mode"];
            onChange({ ...value, mode, rows: mode !== "none" && mode !== "json" && !value.rows.length ? [{ field: "project.budgetAmount", op: "gte", value: "" }] : value.rows });
          }}
        >
          <option value="none">Always applies</option>
          <option value="all">Only when all of these are true</option>
          <option value="any">Only when any of these is true</option>
          <option value="json">Advanced (JSON)</option>
        </Select>
      </Field>
      {value.mode === "json" ? (
        <textarea
          aria-label="Condition JSON"
          rows={5}
          className="rounded-md border border-input bg-card p-3 font-mono text-sm"
          value={value.json}
          onChange={(e) => onChange({ ...value, json: e.target.value })}
          placeholder='{"all":[{"field":"project.budgetAmount","op":"gte","value":500000000}]}'
        />
      ) : null}
      {value.mode === "all" || value.mode === "any"
        ? value.rows.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto]">
              <Select aria-label="Field" value={r.field} onChange={(e) => setRow(i, { field: e.target.value })}>
                {meta.conditionFields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </Select>
              <Select aria-label="Operator" value={r.op} onChange={(e) => setRow(i, { op: e.target.value })}>
                {meta.conditionOps.map((o) => (
                  <option key={o} value={o}>
                    {OP_LABEL[o] ?? o}
                  </option>
                ))}
              </Select>
              <Input
                aria-label="Value"
                disabled={r.op === "exists"}
                placeholder={r.op === "in" || r.op === "nin" ? "Comma-separated, e.g. COST, RISK" : "Value"}
                value={r.value}
                onChange={(e) => setRow(i, { value: e.target.value })}
              />
              <Button variant="ghost" size="icon" aria-label="Remove condition" onClick={() => onChange({ ...value, rows: value.rows.filter((_, j) => j !== i) })}>
                <X />
              </Button>
            </div>
          ))
        : null}
      {value.mode === "all" || value.mode === "any" ? (
        <Button variant="outline" size="sm" className="w-fit" onClick={() => onChange({ ...value, rows: [...value.rows, { field: "stage.code", op: "eq", value: "" }] })}>
          <Plus /> Add condition
        </Button>
      ) : null}
    </div>
  );
}

function ApproverRow({ a, onChange, onRemove, meta, id }: { a: ApproverDraft; onChange: (a: ApproverDraft) => void; onRemove?: () => void; meta: Meta; id: string }) {
  return (
    <div className="grid gap-2 rounded-md bg-muted/60 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-end">
      <Field label="Approver" htmlFor={`${id}-type`}>
        <Select id={`${id}-type`} value={a.approverType} onChange={(e) => onChange({ ...emptyApprover(), approverType: e.target.value, isRequired: a.isRequired })}>
          {meta.approverTypes.map((t) => (
            <option key={t} value={t}>
              {APPROVER_LABEL[t] ?? humanize(t)}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        {a.approverType === "USER" ? (
          <Field label="Person" htmlFor={`${id}-user`}>
            <UserPicker id={`${id}-user`} value={a.userId} onChange={(userId) => onChange({ ...a, userId })} current={a.user} allowEmpty={false} />
          </Field>
        ) : a.approverType === "ROLE" ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Role" htmlFor={`${id}-role`}>
              <Select id={`${id}-role`} value={a.roleId} onChange={(e) => onChange({ ...a, roleId: e.target.value })}>
                <option value="">Choose a role</option>
                {meta.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Only in department" htmlFor={`${id}-rdept`}>
              <Select id={`${id}-rdept`} value={a.departmentId} onChange={(e) => onChange({ ...a, departmentId: e.target.value })}>
                <option value="">Any department</option>
                {meta.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : a.approverType === "DEPARTMENT_MANAGER" ? (
          <Field label="Department" htmlFor={`${id}-dept`}>
            <Select id={`${id}-dept`} value={a.departmentId} onChange={(e) => onChange({ ...a, departmentId: e.target.value })}>
              <option value="">The project&apos;s department</option>
              {meta.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.manager?.fullName ?? "no manager set"}
                </option>
              ))}
            </Select>
          </Field>
        ) : a.approverType === "PROJECT_ROLE" ? (
          <Field label="Project role" htmlFor={`${id}-prole`}>
            <Select id={`${id}-prole`} value={a.projectRole} onChange={(e) => onChange({ ...a, projectRole: e.target.value })}>
              <option value="">Choose a project role</option>
              {meta.projectRoles.map((r) => (
                <option key={r} value={r}>
                  {humanize(r)}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <p className="pb-2 text-sm text-muted-foreground">Resolved from the project when the record is submitted.</p>
        )}
      </div>
      <div className="flex items-center gap-3 pb-1">
        <label className="flex items-center gap-2 text-sm" title="When nobody matches a required approver, submission stops with an error; an optional one is ignored.">
          <input type="checkbox" className="size-4" checked={a.isRequired} onChange={(e) => onChange({ ...a, isRequired: e.target.checked })} /> Required
        </label>
        {onRemove ? (
          <Button variant="ghost" size="icon" aria-label="Remove approver" onClick={onRemove}>
            <Trash2 />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function LevelCard({
  level,
  index,
  count,
  meta,
  onChange,
  onMove,
  onRemove,
}: {
  level: LevelDraft;
  index: number;
  count: number;
  meta: Meta;
  onChange: (l: LevelDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const id = `lv-${level.key}`;
  return (
    <li className="grid gap-4 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{index + 1}</span>
        <Input aria-label={`Level ${index + 1} name`} className="max-w-md flex-1" placeholder="Level name, e.g. Finance manager" value={level.name} onChange={(e) => onChange({ ...level, name: e.target.value })} />
        {index === count - 1 ? <Badge tone="gray">Final level</Badge> : null}
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="icon" aria-label="Move level up" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Move level down" disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowDown />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Remove level" disabled={count === 1} onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Approval" htmlFor={`${id}-mode`} hint="Approvers of one level work in parallel">
          <Select id={`${id}-mode`} value={level.approvalMode} onChange={(e) => onChange({ ...level, approvalMode: e.target.value })}>
            <option value="ALL">All approvers must approve</option>
            <option value="ANY">Any one approver decides</option>
            <option value="MAJORITY">More than half must approve</option>
          </Select>
        </Field>
        <Field label="SLA (hours)" htmlFor={`${id}-sla`} hint="Sets the task due time">
          <Input id={`${id}-sla`} type="number" min={1} value={level.slaHours} onChange={(e) => onChange({ ...level, slaHours: e.target.value })} />
        </Field>
        <Field label="Escalate after (hours)" htmlFor={`${id}-esc`} hint="Hours after the task opens; the target is notified once">
          <Input id={`${id}-esc`} type="number" min={1} value={level.escalationAfterHours} onChange={(e) => onChange({ ...level, escalationAfterHours: e.target.value })} />
        </Field>
        {level.escalationAfterHours ? (
          <>
            <Field label="Escalate to" htmlFor={`${id}-escto`}>
              <Select id={`${id}-escto`} value={level.escalateToType} onChange={(e) => onChange({ ...level, escalateToType: e.target.value })}>
                <option value="">Choose…</option>
                <option value="APPROVER_MANAGER">The approver&apos;s manager</option>
                <option value="PROJECT_SPONSOR">The project sponsor</option>
                <option value="ROLE">Everyone with a role</option>
                <option value="USER">A named person</option>
              </Select>
            </Field>
            {level.escalateToType === "ROLE" ? (
              <Field label="Escalation role" htmlFor={`${id}-escrole`}>
                <Select id={`${id}-escrole`} value={level.escalateToRoleId} onChange={(e) => onChange({ ...level, escalateToRoleId: e.target.value })}>
                  <option value="">Choose a role</option>
                  {meta.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {level.escalateToType === "USER" ? (
              <div className="md:col-span-2">
                <Field label="Escalation person" htmlFor={`${id}-escuser`}>
                  <UserPicker id={`${id}-escuser`} value={level.escalateToUserId} onChange={(v) => onChange({ ...level, escalateToUserId: v })} current={level.escalateToUser} allowEmpty={false} />
                </Field>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <ConditionEditor value={level.condition} onChange={(condition) => onChange({ ...level, condition })} meta={meta} idPrefix={id} />
      <div className="grid gap-2">
        <h4 className="text-sm font-semibold">Approvers</h4>
        {level.approvers.map((a, i) => (
          <ApproverRow
            key={i}
            id={`${id}-a${i}`}
            a={a}
            meta={meta}
            onChange={(na) => onChange({ ...level, approvers: level.approvers.map((x, j) => (j === i ? na : x)) })}
            onRemove={level.approvers.length > 1 ? () => onChange({ ...level, approvers: level.approvers.filter((_, j) => j !== i) }) : undefined}
          />
        ))}
        <Button variant="outline" size="sm" className="w-fit" onClick={() => onChange({ ...level, approvers: [...level.approvers, emptyApprover()] })}>
          <Plus /> Add approver
        </Button>
      </div>
    </li>
  );
}

export function WorkflowEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ["workflow-meta"], queryFn: async () => (await api.get<Meta>("/workflows/meta")).data, staleTime: 60_000 });
  const def = useQuery({ queryKey: ["workflow", id], enabled: !!id, queryFn: async () => (await api.get<Definition>(`/workflows/${id}`)).data });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  // Initialise the form once per loaded definition (render-time state sync, no effect needed).
  const marker = id ? (def.data ? `${def.data.id}:${def.data.updatedAt}:${def.data.status}` : null) : "new";
  if (marker && marker !== loadedFor) {
    setLoadedFor(marker);
    setDraft(id ? toDraft(def.data!) : blank());
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["workflows"] });
    qc.invalidateQueries({ queryKey: ["workflow", id] });
  };
  const save = useMutation({
    mutationFn: async () => {
      const payload = toPayload(draft!, meta.data!);
      return id ? (await api.put<Definition & { newVersion?: boolean }>(`/workflows/${id}`, payload)).data : (await api.post<Definition>("/workflows", payload)).data;
    },
    onSuccess: (d) => {
      setErrors([]);
      refresh();
      if (!id || ("newVersion" in d && d.newVersion)) {
        router.push(`/admin/workflows/${d.id}`);
        setNotice(id ? `Saved as version ${d.version} (draft). The active version keeps running until you activate this one.` : "Workflow created as a draft. Activate it to start using it.");
      } else setNotice("Saved.");
    },
    onError: (e) => (setNotice(null), setErrors(e instanceof Error && !(e instanceof ApiError) ? [e.message] : issueText(e))),
  });
  const action = useMutation({
    mutationFn: (a: "activate" | "deactivate" | "delete") => (a === "delete" ? api.del(`/workflows/${id}`) : api.post(`/workflows/${id}/${a}`)),
    onSuccess: (_, a) => {
      refresh();
      if (a === "delete") router.push("/admin/workflows");
      else setNotice(a === "activate" ? "Activated. New submissions now use this version." : "Deactivated.");
    },
    onError: (e) => setErrors([errorText(e)]),
  });

  if (meta.isLoading || (id && def.isLoading) || !draft) return <Spinner />;
  if (meta.isError || def.isError) return <p className="text-destructive">{errorText(meta.error ?? def.error)}</p>;
  const m = meta.data!;
  const d = def.data;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setLevel = (i: number, l: LevelDraft) => set({ levels: draft.levels.map((x, j) => (j === i ? l : x)) });
  const move = (i: number, dir: -1 | 1) => {
    const levels = [...draft.levels];
    const [x] = levels.splice(i, 1);
    levels.splice(i + dir, 0, x!);
    set({ levels });
  };
  const scopedCats = m.documentCategories.filter((c) => !draft.lifecycleStageId || c.lifecycleStageId === draft.lifecycleStageId);

  return (
    <div className="mx-auto grid max-w-5xl gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <Link href="/admin/workflows" className="text-sm text-muted-foreground hover:text-foreground">
            ← Workflow designer
          </Link>
          <h1 className="text-2xl font-semibold">{d ? d.name : "New workflow"}</h1>
          {d ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-mono">
                {d.code} v{d.version}
              </span>
              <Badge tone={WF_STATUS_TONE[d.status] ?? "gray"}>{humanize(d.status)}</Badge>
              {d.activatedAt ? `activated ${formatDateTime(d.activatedAt)}` : null} · {d.instanceCount} run{d.instanceCount === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>
        {d ? (
          <div className="flex flex-wrap gap-2">
            {d.status !== "ACTIVE" ? (
              <Button variant="outline" disabled={action.isPending} onClick={() => action.mutate("activate")}>
                <CheckCircle2 /> Activate
              </Button>
            ) : (
              <Button variant="outline" disabled={action.isPending} onClick={() => window.confirm("Deactivate? Running approvals continue; new submissions fall back to another workflow or the manual decision.") && action.mutate("deactivate")}>
                <Power /> Deactivate
              </Button>
            )}
            {d.status === "DRAFT" && d.instanceCount === 0 ? (
              <Button variant="outline" disabled={action.isPending} onClick={() => window.confirm(`Delete draft ${d.code} v${d.version}?`) && action.mutate("delete")}>
                <Trash2 /> Delete draft
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {d && d.status !== "DRAFT" ? (
        <p className="rounded-md border border-border bg-muted p-3 text-sm">
          This version is {d.status.toLowerCase()}. Saving changes creates version {Math.max(...d.versions.map((v) => v.version)) + 1} as a draft; approvals already running keep this version.
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-md border border-green-600/40 bg-green-50 p-3 text-sm text-green-800 dark:bg-green-950/40 dark:text-green-300">
          {notice}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>What this workflow approves</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Name" htmlFor="wf-name">
            <Input id="wf-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Code" htmlFor="wf-code" hint={d ? "The code stays the same across versions" : "A–Z, 0–9, dash, underscore"}>
            <Input id="wf-code" className="font-mono uppercase" disabled={!!d} value={draft.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Category" htmlFor="wf-cat">
            <Select id="wf-cat" value={draft.category} disabled={!!d} onChange={(e) => set({ category: e.target.value, lifecycleStageId: "", documentCategoryId: "" })}>
              {m.categories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c] ?? humanize(c)}
                </option>
              ))}
            </Select>
          </Field>
          {draft.category === "DOCUMENT" || draft.category === "STAGE_GATE" ? (
            <Field label="Lifecycle stage" htmlFor="wf-stage" hint="Empty = every stage">
              <Select id="wf-stage" value={draft.lifecycleStageId} onChange={(e) => set({ lifecycleStageId: e.target.value, documentCategoryId: "" })}>
                <option value="">All stages</option>
                {m.lifecycleStages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {draft.category === "DOCUMENT" ? (
            <Field label="Document category" htmlFor="wf-doccat" hint="Empty = every category in the chosen stage">
              <Select id="wf-doccat" value={draft.documentCategoryId} onChange={(e) => set({ documentCategoryId: e.target.value })}>
                <option value="">All categories</option>
                {scopedCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="md:col-span-2">
            <Field label="Description" htmlFor="wf-desc">
              <textarea id="wf-desc" rows={2} className="w-full rounded-md border border-input bg-card p-3 text-base sm:text-sm" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>When an approver says no</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <Field label="On reject" htmlFor="wf-rej">
            <Select id="wf-rej" value={draft.onReject} onChange={(e) => set({ onReject: e.target.value })}>
              <option value="TERMINATE">Reject for good</option>
              <option value="RETURN_TO_SUBMITTER">Return to the submitter</option>
              <option value="RETURN_TO_PREVIOUS">Back to the previous level</option>
            </Select>
          </Field>
          <Field label="On revision request" htmlFor="wf-rev">
            <Select id="wf-rev" value={draft.onRevision} onChange={(e) => set({ onRevision: e.target.value })}>
              <option value="RETURN_TO_SUBMITTER">Return to the submitter</option>
              <option value="RETURN_TO_PREVIOUS">Back to the previous level</option>
            </Select>
          </Field>
          <Field label="After resubmission" htmlFor="wf-restart">
            <Select id="wf-restart" value={draft.restartFrom} onChange={(e) => set({ restartFrom: e.target.value })}>
              <option value="FIRST_LEVEL">Start again at level 1</option>
              <option value="SAME_LEVEL">Resume at the level that returned it</option>
            </Select>
          </Field>
        </CardContent>
      </Card>

      <div className="grid gap-3">
        <h2 className="text-lg font-semibold">Approval levels</h2>
        <p className="-mt-2 text-sm text-muted-foreground">Levels run one after another. A level whose only approver is the submitter is skipped.</p>
        <ol className="grid gap-3">
          {draft.levels.map((l, i) => (
            <LevelCard
              key={l.key}
              level={l}
              index={i}
              count={draft.levels.length}
              meta={m}
              onChange={(nl) => setLevel(i, nl)}
              onMove={(dir) => move(i, dir)}
              onRemove={() => set({ levels: draft.levels.filter((_, j) => j !== i) })}
            />
          ))}
        </ol>
        <Button variant="outline" className="w-fit" onClick={() => set({ levels: [...draft.levels, emptyLevel()] })}>
          <Plus /> Add level
        </Button>
      </div>

      {errors.length ? (
        <div role="alert" className="rounded-md border border-destructive/50 p-3 text-sm text-destructive">
          <p className="font-semibold">The workflow was not saved:</p>
          <ul className="list-disc pl-5">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className={cn("sticky bottom-0 flex gap-2 border-t border-border bg-background py-3")}>
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} {d && d.status !== "DRAFT" ? "Save as new version" : "Save"}
        </Button>
        <Button variant="outline" asChild>
          <Link href="/admin/workflows">Cancel</Link>
        </Button>
      </div>

      {d && d.versions.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Versions</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {d.versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/admin/workflows/${v.id}`} className={cn("font-semibold hover:underline", v.id === d.id ? "text-foreground" : "text-primary")}>
                    Version {v.version}
                    {v.id === d.id ? " (this one)" : ""}
                  </Link>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Badge tone={WF_STATUS_TONE[v.status] ?? "gray"}>{humanize(v.status)}</Badge> {formatDateTime(v.updatedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
