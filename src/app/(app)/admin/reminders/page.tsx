"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorMessage, Spinner } from "@/components/pdms/common";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { useCurrentUser } from "@/hooks/use-current-user";
import { api, ApiError } from "@/lib/api-client";
import { humanize } from "@/lib/utils";

type Opt = { id: string; code: string; name: string };
type Target = "DOCUMENT" | "APPROVAL_TASK";
type Meta = {
  triggers: string[];
  recipients: string[];
  recipientHelp: Record<string, Record<Target, string>>;
  channels: string[];
  templates: { code: string }[];
  categories: Opt[];
  projects: Opt[];
  workflows: Opt[];
  roles: Opt[];
};
type Rule = {
  id: string;
  name: string;
  appliesTo: Target;
  triggerType: string;
  offsetDays: number;
  repeatEveryDays: number | null;
  maxRepeats: number | null;
  recipientType: string;
  channels: string[];
  templateCode: string | null;
  documentCategory: Opt | null;
  project: Opt | null;
  workflowDefinition: Opt | null;
  role: Opt | null;
  isActive: boolean;
};

const TARGET_LABEL: Record<Target, string> = { DOCUMENT: "Document due dates", APPROVAL_TASK: "Approval deadlines (SLA)" };
const CHANNEL_LABEL: Record<string, string> = { EMAIL: "Email", TELEGRAM: "Telegram", IN_APP: "In-app" };

/** One sentence that says what the rule does. */
function describe(r: Pick<Rule, "appliesTo" | "triggerType" | "offsetDays" | "repeatEveryDays" | "maxRepeats">) {
  const what = r.appliesTo === "DOCUMENT" ? "a document's due date" : "an approval's due time";
  switch (r.triggerType) {
    case "BEFORE_DUE":
      return `${r.offsetDays} day(s) before ${what}`;
    case "ON_DUE":
      return `On the day of ${what}`;
    case "AFTER_DUE": {
      const first = Math.max(1, r.offsetDays);
      if (!r.repeatEveryDays) return `Once, ${first} day(s) after ${what}`;
      return `${first} day(s) after ${what}, then every ${r.repeatEveryDays} day(s)${r.maxRepeats != null ? `, at most ${r.maxRepeats} more time(s)` : ""}`;
    }
    case "ESCALATION":
      return `Once, when ${what} is ${Math.max(1, r.offsetDays)} day(s) past`;
    default:
      return r.triggerType;
  }
}

const blank = (appliesTo: Target) => ({
  name: "",
  appliesTo,
  triggerType: "BEFORE_DUE",
  offsetDays: "3",
  repeatEveryDays: "",
  maxRepeats: "",
  recipientType: appliesTo === "DOCUMENT" ? "OWNER" : "ASSIGNEE",
  channels: ["EMAIL", "TELEGRAM", "IN_APP"],
  templateCode: "",
  documentCategoryId: "",
  projectId: "",
  workflowDefinitionId: "",
  roleId: "",
  isActive: true,
});
type Form = ReturnType<typeof blank>;

function RuleEditor({ meta, rule, target, onDone }: { meta: Meta; rule: Rule | null; target: Target; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<Form>(
    rule
      ? {
          name: rule.name,
          appliesTo: rule.appliesTo,
          triggerType: rule.triggerType,
          offsetDays: String(rule.offsetDays),
          repeatEveryDays: rule.repeatEveryDays?.toString() ?? "",
          maxRepeats: rule.maxRepeats?.toString() ?? "",
          recipientType: rule.recipientType,
          channels: rule.channels,
          templateCode: rule.templateCode ?? "",
          documentCategoryId: rule.documentCategory?.id ?? "",
          projectId: rule.project?.id ?? "",
          workflowDefinitionId: rule.workflowDefinition?.id ?? "",
          roleId: rule.role?.id ?? "",
          isActive: rule.isActive,
        }
      : blank(target),
  );
  const up = (patch: Partial<Form>) => setV((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: () => {
      const n = (s: string) => (s === "" ? null : Number(s));
      const body = {
        ...v,
        offsetDays: Number(v.offsetDays || 0),
        repeatEveryDays: v.triggerType === "AFTER_DUE" ? n(v.repeatEveryDays) : null,
        maxRepeats: v.triggerType === "AFTER_DUE" && v.repeatEveryDays ? n(v.maxRepeats) : null,
        channels: v.recipientType === "PROJECT_GROUP" ? ["TELEGRAM"] : v.channels,
        templateCode: v.templateCode || null,
        documentCategoryId: v.documentCategoryId || null,
        projectId: v.projectId || null,
        workflowDefinitionId: v.appliesTo === "APPROVAL_TASK" ? v.workflowDefinitionId || null : null,
        roleId: v.recipientType === "ROLE" ? v.roleId || null : null,
      };
      return rule ? api.put(`/reminder-rules/${rule.id}`, body) : api.post("/reminder-rules", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reminder-rules"] });
      onDone();
    },
  });
  const fe = (k: string) => (save.error instanceof ApiError ? save.error.details?.fieldErrors?.[k]?.[0] : undefined);
  const offsetLabel = v.triggerType === "BEFORE_DUE" ? "Days before" : v.triggerType === "AFTER_DUE" ? "First after (days overdue)" : "Days overdue";
  const group = v.recipientType === "PROJECT_GROUP";

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>{rule ? `Edit "${rule.name}"` : `New rule · ${TARGET_LABEL[v.appliesTo]}`}</CardTitle>
          <p className="text-sm text-muted-foreground">{describe({ ...v, offsetDays: Number(v.offsetDays || 0), repeatEveryDays: v.repeatEveryDays ? Number(v.repeatEveryDays) : null, maxRepeats: v.maxRepeats ? Number(v.maxRepeats) : null })}.</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onDone}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Name" htmlFor="r-name" error={fe("name")}>
            <Input id="r-name" value={v.name} onChange={(e) => up({ name: e.target.value })} />
          </Field>
          <Field label="Applies to" htmlFor="r-target">
            <Select id="r-target" value={v.appliesTo} onChange={(e) => up({ appliesTo: e.target.value as Target, workflowDefinitionId: "" })}>
              <option value="DOCUMENT">{TARGET_LABEL.DOCUMENT}</option>
              <option value="APPROVAL_TASK">{TARGET_LABEL.APPROVAL_TASK}</option>
            </Select>
          </Field>
          <Field label="When" htmlFor="r-trigger">
            <Select id="r-trigger" value={v.triggerType} onChange={(e) => up({ triggerType: e.target.value })}>
              <option value="BEFORE_DUE">Before the due date</option>
              <option value="ON_DUE">On the due date</option>
              <option value="AFTER_DUE">While overdue</option>
              <option value="ESCALATION">Escalation (once, when overdue)</option>
            </Select>
          </Field>
          {v.triggerType !== "ON_DUE" ? (
            <Field label={offsetLabel} htmlFor="r-offset" error={fe("offsetDays")}>
              <Input id="r-offset" type="number" min={0} value={v.offsetDays} onChange={(e) => up({ offsetDays: e.target.value })} />
            </Field>
          ) : (
            <div />
          )}
          {v.triggerType === "AFTER_DUE" ? (
            <>
              <Field label="Repeat every (days)" htmlFor="r-repeat" hint="Empty = once" error={fe("repeatEveryDays")}>
                <Input id="r-repeat" type="number" min={1} value={v.repeatEveryDays} onChange={(e) => up({ repeatEveryDays: e.target.value })} />
              </Field>
              <Field label="At most this many repeats" htmlFor="r-max" hint="Empty = until it is done" error={fe("maxRepeats")}>
                <Input id="r-max" type="number" min={0} disabled={!v.repeatEveryDays} value={v.maxRepeats} onChange={(e) => up({ maxRepeats: e.target.value })} />
              </Field>
            </>
          ) : null}
          <Field label="Send to" htmlFor="r-recipient" hint={meta.recipientHelp[v.recipientType]?.[v.appliesTo]}>
            <Select id="r-recipient" value={v.recipientType} onChange={(e) => up({ recipientType: e.target.value })}>
              {meta.recipients.map((r) => (
                <option key={r} value={r}>
                  {humanize(r)}
                </option>
              ))}
            </Select>
          </Field>
          {v.recipientType === "ROLE" ? (
            <Field label="Role" htmlFor="r-role" error={fe("roleId")}>
              <Select id="r-role" value={v.roleId} onChange={(e) => up({ roleId: e.target.value })}>
                <option value="">Choose…</option>
                {meta.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div />
          )}
          <fieldset className="grid gap-2">
            <legend className="text-sm font-semibold">Channels</legend>
            <div className="flex flex-wrap gap-4">
              {meta.channels.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={group}
                    checked={group ? c === "TELEGRAM" : v.channels.includes(c)}
                    onChange={(e) => up({ channels: e.target.checked ? [...v.channels, c] : v.channels.filter((x) => x !== c) })}
                  />
                  {CHANNEL_LABEL[c] ?? c}
                </label>
              ))}
            </div>
            {fe("channels") ? <p className="text-sm text-destructive">{fe("channels")}</p> : null}
            {group ? <p className="text-xs text-muted-foreground">A group chat is reached on Telegram only.</p> : null}
          </fieldset>
          <Field label="Message template" htmlFor="r-tpl" hint="Empty = the standard message for this kind of reminder">
            <Select id="r-tpl" value={v.templateCode} onChange={(e) => up({ templateCode: e.target.value })}>
              <option value="">Standard</option>
              {meta.templates.map((t) => (
                <option key={t.code} value={t.code}>
                  {humanize(t.code)}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-sm font-semibold md:col-span-2">Only for (optional)</p>
          <Field label="Project" htmlFor="r-project">
            <Select id="r-project" value={v.projectId} onChange={(e) => up({ projectId: e.target.value })}>
              <option value="">All projects</option>
              {meta.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Document category" htmlFor="r-cat">
            <Select id="r-cat" value={v.documentCategoryId} onChange={(e) => up({ documentCategoryId: e.target.value })}>
              <option value="">All categories</option>
              {meta.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          {v.appliesTo === "APPROVAL_TASK" ? (
            <Field label="Workflow" htmlFor="r-wf" hint="Every version of the workflow counts" error={fe("workflowDefinitionId")}>
              <Select id="r-wf" value={v.workflowDefinitionId} onChange={(e) => up({ workflowDefinitionId: e.target.value })}>
                <option value="">All workflows</option>
                {meta.workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" checked={v.isActive} onChange={(e) => up({ isActive: e.target.checked })} /> Active
          </label>
          {save.isError ? (
            <div className="md:col-span-2">
              <ErrorMessage error={save.error} />
            </div>
          ) : null}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" disabled={save.isPending}>
              {rule ? "Save" : "Create rule"}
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

export default function RemindersPage() {
  const qc = useQueryClient();
  const { can } = useCurrentUser();
  const configure = can("notification:configure");
  const rules = useQuery({ queryKey: ["reminder-rules"], queryFn: async () => (await api.get<Rule[]>("/reminder-rules")).data });
  const meta = useQuery({ queryKey: ["reminder-rules", "meta"], queryFn: async () => (await api.get<Meta>("/reminder-rules/meta")).data });
  const [editing, setEditing] = useState<{ rule: Rule | null; target: Target } | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/reminder-rules/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["reminder-rules"] }) });

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Reminders</h1>
        <p className="text-sm text-muted-foreground">
          Who is reminded, when, and on which channels. Every rule that matches sends, but the same reminder never reaches the same person twice; when two rules overlap, the more specific one&apos;s message is used. Scans run in the background (
          <Link href="/admin/notifications?tab=scheduler" className="text-primary hover:underline">
            scheduler
          </Link>
          ).
        </p>
      </div>
      {editing && meta.data ? <RuleEditor key={editing.rule?.id ?? editing.target} meta={meta.data} rule={editing.rule} target={editing.target} onDone={() => setEditing(null)} /> : null}
      {rules.isLoading || meta.isLoading ? <Spinner /> : null}
      {rules.isError ? <ErrorMessage error={rules.error} /> : null}
      {remove.isError ? <ErrorMessage error={remove.error} /> : null}
      {rules.data
        ? (["DOCUMENT", "APPROVAL_TASK"] as Target[]).map((target) => {
            const list = rules.data.filter((r) => r.appliesTo === target);
            return (
              <Card key={target}>
                <CardHeader className="flex-row items-center justify-between gap-2">
                  <CardTitle>{TARGET_LABEL[target]}</CardTitle>
                  {configure ? (
                    <Button size="sm" variant="outline" disabled={!meta.data} onClick={() => setEditing({ rule: null, target })}>
                      <Plus /> New rule
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  {list.length === 0 ? <p className="text-sm text-muted-foreground">No rules: nobody is reminded.</p> : null}
                  {list.length ? (
                    <table className="w-full min-w-[44rem] text-left text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr>
                          <th className="py-2 font-semibold">Rule</th>
                          <th className="py-2 font-semibold">Send to</th>
                          <th className="py-2 font-semibold">Channels</th>
                          <th className="py-2 font-semibold">Only for</th>
                          <th className="py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((r) => (
                          <tr key={r.id} className="border-t border-border align-top">
                            <td className="py-2">
                              <p className="font-semibold">
                                {r.name} {!r.isActive ? <Badge>Off</Badge> : null}
                              </p>
                              <p className="text-xs text-muted-foreground">{describe(r)}</p>
                            </td>
                            <td className="py-2">
                              {humanize(r.recipientType)}
                              {r.role ? `: ${r.role.name}` : ""}
                            </td>
                            <td className="py-2">{r.channels.map((c) => CHANNEL_LABEL[c] ?? c).join(", ")}</td>
                            <td className="py-2 text-xs">{[r.project?.code, r.documentCategory?.name, r.workflowDefinition?.code].filter(Boolean).join(" · ") || "Everything"}</td>
                            <td className="py-2 text-right">
                              {configure ? (
                                <div className="flex justify-end gap-1">
                                  <Button variant="ghost" size="icon" aria-label={`Edit ${r.name}`} onClick={() => setEditing({ rule: r, target })}>
                                    <Pencil />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Delete ${r.name}`}
                                    disabled={remove.isPending}
                                    onClick={() => window.confirm(`Delete the rule "${r.name}"?`) && remove.mutate(r.id)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        : null}
    </div>
  );
}
