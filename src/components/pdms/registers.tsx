"use client";

import { useMutation } from "@tanstack/react-query";
import { ArrowUpCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api-client";
import { formatDate, formatMoney, humanize } from "@/lib/utils";
import { errorText } from "./common";
import type { RegisterConfig, Row } from "./register-table";
import type { Tone } from "./types";

/** Option lists mirror src/server/domain/constants.ts (the server validates them). */
export const OPT = {
  taskStatus: ["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "ON_HOLD", "CANCELLED"],
  milestoneStatus: ["PLANNED", "ACHIEVED", "MISSED", "CANCELLED"],
  priority: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
  requirementStatus: ["PROPOSED", "APPROVED", "IMPLEMENTED", "VERIFIED", "REJECTED"],
  costCategory: ["CAPEX", "OPEX", "LABOUR", "VENDOR", "LICENSE", "HARDWARE", "TRAINING", "CONTINGENCY", "OTHER"],
  budgetStatus: ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"],
  costStatus: ["RECORDED", "VERIFIED", "PAID", "VOID"],
  riskCategory: ["TECHNICAL", "SCHEDULE", "COST", "RESOURCE", "LEGAL", "VENDOR", "SECURITY", "OTHER"],
  riskStatus: ["OPEN", "MITIGATING", "MONITORING", "OCCURRED", "CLOSED"],
  scale: ["1", "2", "3", "4", "5"],
  issueStatus: ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"],
  issueStatusAll: ["OPEN", "IN_PROGRESS", "ESCALATED", "RESOLVED", "CLOSED"],
  crStatus: ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "IMPLEMENTED"],
  health: ["GREEN", "AMBER", "RED"],
  period: ["WEEKLY", "MONTHLY"],
  lesson: ["SCOPE", "SCHEDULE", "COST", "QUALITY", "RESOURCE", "COMMUNICATION", "RISK", "VENDOR", "TECHNICAL", "OTHER"],
} as const;

const TONES: Record<string, Tone> = {
  NOT_STARTED: "gray", IN_PROGRESS: "blue", COMPLETED: "green", ON_HOLD: "yellow", CANCELLED: "gray",
  PLANNED: "blue", ACHIEVED: "green", MISSED: "red",
  PROPOSED: "gray", APPROVED: "green", IMPLEMENTED: "green", VERIFIED: "green", REJECTED: "red",
  DRAFT: "gray", SUBMITTED: "blue", UNDER_REVIEW: "blue",
  RECORDED: "gray", PAID: "green", VOID: "gray",
  OPEN: "yellow", MITIGATING: "blue", MONITORING: "blue", OCCURRED: "red", CLOSED: "gray",
  ESCALATED: "red", RESOLVED: "green",
  LOW: "gray", MEDIUM: "yellow", HIGH: "orange", CRITICAL: "red",
  GREEN: "green", AMBER: "yellow", RED: "red",
};

export const Status = ({ value }: { value: unknown }) => <Badge tone={TONES[String(value)] ?? "gray"}>{humanize(String(value ?? ""))}</Badge>;
const LABELS: Record<string, string> = {
  status: "Status", level: "Level", priority: "Priority", severity: "Severity", health: "Health",
  title: "Title", name: "Name", lineItem: "Line item", description: "Description",
};
const status = (key = "status") => ({ key, label: LABELS[key] ?? key, render: (r: Row) => <Status value={r[key]} /> });
const titled = (titleKey: string, subKey?: string) => ({
  key: titleKey,
  label: LABELS[titleKey] ?? titleKey,
  render: (r: Row) => (
    <div className="min-w-48">
      <p className="font-semibold">{String(r[titleKey] ?? "")}</p>
      {subKey && r[subKey] ? <p className="line-clamp-2 text-muted-foreground">{String(r[subKey])}</p> : null}
    </div>
  ),
});
const person = (key: string, label: string) => ({ key, label, render: (r: Row) => (r[key] as { fullName?: string } | null)?.fullName ?? "—" });

function ActionButton({ label, icon, path, refresh, confirm }: { label: string; icon: React.ReactNode; path: string; refresh: () => void; confirm?: string }) {
  const m = useMutation({ mutationFn: () => api.post(path), onSuccess: refresh, onError: (e) => window.alert(errorText(e)) });
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={m.isPending}
      onClick={() => {
        if (!confirm || window.confirm(confirm)) m.mutate();
      }}
    >
      {icon} {label}
    </Button>
  );
}

// ---------------------------------------------------------------- schedule

export const TASKS: RegisterConfig = {
  slug: "tasks",
  title: "Work breakdown structure",
  description: "Hierarchical tasks with owners, deliverables and acceptance criteria (WBS + WBS dictionary). Codes are assigned automatically.",
  noun: "task",
  perm: { create: "schedule:create", edit: "schedule:edit", delete: "schedule:delete" },
  fields: [
    { name: "name", label: "Task name", type: "text", required: true },
    { name: "parentId", label: "Parent task", type: "ref", ref: "tasks", hint: "Empty = top-level work package" },
    { name: "ownerId", label: "Owner", type: "user" },
    { name: "status", label: "Status", type: "select", options: OPT.taskStatus },
    { name: "plannedStart", label: "Planned start", type: "date" },
    { name: "plannedEnd", label: "Planned end", type: "date" },
    { name: "actualStart", label: "Actual start", type: "date", editOnly: true },
    { name: "actualEnd", label: "Actual end", type: "date", editOnly: true },
    { name: "progressPct", label: "Progress %", type: "percent" },
    { name: "weight", label: "Weight", type: "number", hint: "Relative effort for progress roll-up (default 1)" },
    { name: "deliverable", label: "Deliverable", type: "textarea" },
    { name: "acceptanceCriteria", label: "Acceptance criteria", type: "textarea" },
  ],
  columns: [
    {
      key: "wbsCode",
      label: "WBS",
      render: (r) => (
        <span className="font-mono" style={{ paddingLeft: `${Number(r.depth ?? 0) * 1}rem` }}>
          {String(r.wbsCode)}
        </span>
      ),
    },
    { key: "name", label: "Task", render: (r) => <span style={{ paddingLeft: `${Number(r.depth ?? 0) * 1}rem` }} className={Number(r.depth) === 0 ? "font-semibold" : ""}>{String(r.name)}</span> },
    person("owner", "Owner"),
    { key: "plannedStart", label: "Planned", render: (r) => <span className="whitespace-nowrap">{formatDate(r.plannedStart as string)} – {formatDate(r.plannedEnd as string)}</span> },
    { key: "progressPct", label: "Progress", render: (r) => `${Number(r.progressPct).toFixed(0)}%` },
    status(),
  ],
  filter: "status",
  emptyText: "No WBS tasks yet. Start with the top-level work packages.",
};

export const MILESTONES: RegisterConfig = {
  slug: "milestones",
  title: "Milestones",
  noun: "milestone",
  perm: { create: "schedule:create", edit: "schedule:edit", delete: "schedule:delete" },
  fields: [
    { name: "name", label: "Milestone", type: "text", required: true },
    { name: "plannedDate", label: "Planned date", type: "date", required: true, nullable: false },
    { name: "actualDate", label: "Actual date", type: "date", editOnly: true },
    { name: "status", label: "Status", type: "select", options: OPT.milestoneStatus },
    { name: "projectStageId", label: "Lifecycle stage", type: "ref", ref: "stages" },
    { name: "ownerId", label: "Owner", type: "user" },
    { name: "description", label: "Description", type: "textarea" },
  ],
  columns: [
    titled("name", "description"),
    { key: "projectStage", label: "Stage", render: (r) => (r.projectStage as { lifecycleStage?: { name: string } } | null)?.lifecycleStage?.name ?? "—" },
    { key: "plannedDate", label: "Planned", render: (r) => formatDate(r.plannedDate as string) },
    { key: "baselineDate", label: "Baseline", render: (r) => formatDate(r.baselineDate as string) },
    { key: "actualDate", label: "Actual", render: (r) => formatDate(r.actualDate as string) },
    status(),
  ],
  filter: "status",
};

// ------------------------------------------------------------------- scope

export const REQUIREMENTS: RegisterConfig = {
  slug: "requirements",
  title: "Requirements traceability matrix",
  description: "Each requirement traced to the WBS task that delivers it and the document that specifies it.",
  noun: "requirement",
  perm: { create: "scope:create", edit: "scope:edit", delete: "scope:delete" },
  paged: true,
  fields: [
    { name: "title", label: "Requirement", type: "text", required: true },
    { name: "code", label: "Code", type: "text", hint: "Empty = next REQ-NNN", createOnly: true },
    { name: "priority", label: "Priority", type: "select", options: OPT.priority },
    { name: "status", label: "Status", type: "select", options: OPT.requirementStatus },
    { name: "source", label: "Source", type: "text", hint: "Who or what asked for it" },
    { name: "ownerId", label: "Owner", type: "user" },
    { name: "taskId", label: "Delivered by task", type: "ref", ref: "tasks" },
    { name: "documentId", label: "Specified in document", type: "ref", ref: "documents" },
    { name: "description", label: "Description", type: "textarea" },
    { name: "acceptanceCriteria", label: "Acceptance criteria", type: "textarea" },
  ],
  columns: [
    { key: "code", label: "Code", className: "font-mono whitespace-nowrap" },
    titled("title", "source"),
    status("priority"),
    { key: "task", label: "Task", render: (r) => { const t = r.task as { wbsCode: string; name: string } | null; return t ? `${t.wbsCode} ${t.name}` : "—"; } },
    { key: "document", label: "Document", render: (r) => (r.document as { documentNumber: string } | null)?.documentNumber ?? "—" },
    status(),
  ],
  filter: "status",
};

// -------------------------------------------------------------------- cost

export const BUDGETS: RegisterConfig = {
  slug: "budgets",
  title: "Budget lines",
  description: "Estimate, approved budget and forecast per line. Submit sends a line for approval (through the budget workflow when one is active). Changing the money on an approved line sends it back to draft.",
  noun: "budget line",
  perm: { create: "budget:create", edit: "budget:edit", delete: "budget:delete" },
  fields: [
    { name: "lineItem", label: "Line item", type: "text", required: true },
    { name: "costCategory", label: "Cost category", type: "select", options: OPT.costCategory, required: true },
    { name: "fiscalYear", label: "Fiscal year", type: "number", nullable: true },
    { name: "estimateAmount", label: "Estimate", type: "money" },
    { name: "budgetAmount", label: "Budget", type: "money" },
    { name: "forecastAmount", label: "Forecast at completion", type: "money", hint: "0 = use the larger of budget and actual" },
    { name: "status", label: "Status", type: "select", options: OPT.budgetStatus, editOnly: true, hint: "Approving needs budget:approve" },
  ],
  columns: [
    titled("lineItem"),
    { key: "costCategory", label: "Category", render: (r) => humanize(String(r.costCategory)) },
    { key: "estimateAmount", label: "Estimate", className: "text-right tabular-nums", render: (r) => formatMoney(r.estimateAmount as string) },
    { key: "budgetAmount", label: "Budget", className: "text-right tabular-nums", render: (r) => formatMoney(r.budgetAmount as string) },
    { key: "forecastAmount", label: "Forecast", className: "text-right tabular-nums", render: (r) => formatMoney(r.forecastAmount as string) },
    status(),
  ],
  filter: "status",
  rowActions: (r, { projectId, refresh, can }) =>
    (r.status === "DRAFT" || r.status === "REJECTED") && can("budget:submit") ? (
      <ActionButton label="Submit" icon={<Send />} path={`/projects/${projectId}/budgets/${r.id}/submit`} refresh={refresh} />
    ) : null,
};

export const COSTS: RegisterConfig = {
  slug: "costs",
  title: "Actual costs",
  noun: "cost",
  perm: { create: "budget:create", edit: "budget:edit", delete: "budget:delete" },
  paged: true,
  fields: [
    { name: "description", label: "Description", type: "text", required: true },
    { name: "amount", label: "Amount", type: "money", required: true },
    { name: "costDate", label: "Date", type: "date", required: true, nullable: false },
    { name: "budgetId", label: "Budget line", type: "ref", ref: "budgets" },
    { name: "vendor", label: "Vendor", type: "text" },
    { name: "invoiceNo", label: "Invoice no.", type: "text" },
    { name: "status", label: "Status", type: "select", options: OPT.costStatus, hint: "Void costs are excluded from actuals" },
  ],
  columns: [
    { key: "costDate", label: "Date", className: "whitespace-nowrap", render: (r) => formatDate(r.costDate as string) },
    titled("description", "vendor"),
    { key: "budget", label: "Budget line", render: (r) => (r.budget as { lineItem: string } | null)?.lineItem ?? "Unallocated" },
    { key: "invoiceNo", label: "Invoice" },
    { key: "amount", label: "Amount", className: "text-right tabular-nums", render: (r) => formatMoney(r.amount as string) },
    status(),
  ],
  filter: "status",
};

// -------------------------------------------------------------------- risk

export const RISKS: RegisterConfig = {
  slug: "risks",
  title: "Risk log",
  description: "Score = probability × impact (1–25): 20+ critical, 12+ high, 6+ medium.",
  noun: "risk",
  perm: { create: "risk:create", edit: "risk:edit", delete: "risk:delete" },
  paged: true,
  fields: [
    { name: "title", label: "Risk", type: "text", required: true },
    { name: "category", label: "Category", type: "select", options: OPT.riskCategory, required: true },
    { name: "probability", label: "Probability (1–5)", type: "select", options: OPT.scale, required: true },
    { name: "impact", label: "Impact (1–5)", type: "select", options: OPT.scale, required: true },
    { name: "status", label: "Status", type: "select", options: OPT.riskStatus },
    { name: "ownerId", label: "Risk owner", type: "user" },
    { name: "reviewDate", label: "Next review", type: "date" },
    { name: "code", label: "Code", type: "text", hint: "Empty = next RSK-NNN", createOnly: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "mitigationPlan", label: "Mitigation", type: "textarea" },
    { name: "contingencyPlan", label: "Contingency", type: "textarea" },
  ],
  columns: [
    { key: "code", label: "Code", className: "font-mono whitespace-nowrap" },
    titled("title", "mitigationPlan"),
    { key: "category", label: "Category", render: (r) => humanize(String(r.category)) },
    { key: "score", label: "P × I", className: "tabular-nums whitespace-nowrap", render: (r) => `${r.probability} × ${r.impact} = ${r.score}` },
    status("level"),
    person("owner", "Owner"),
    status(),
  ],
  filter: "status",
};

// ---------------------------------------------------------------- tracking

export const STATUS_REPORTS: RegisterConfig = {
  slug: "status-reports",
  title: "Status reports",
  description: "Weekly or monthly progress. Progress defaults to the weighted WBS progress when left empty.",
  noun: "status report",
  perm: { create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  paged: true,
  fields: [
    { name: "periodType", label: "Period", type: "select", options: OPT.period, required: true, initial: "WEEKLY" },
    { name: "periodStart", label: "From", type: "date", required: true, nullable: false },
    { name: "periodEnd", label: "To", type: "date", required: true, nullable: false },
    { name: "health", label: "Health", type: "select", options: OPT.health, required: true, initial: "GREEN" },
    { name: "progressPct", label: "Progress %", type: "percent" },
    { name: "summary", label: "Summary", type: "textarea" },
    { name: "accomplishments", label: "Accomplishments", type: "textarea" },
    { name: "nextSteps", label: "Next steps", type: "textarea" },
  ],
  columns: [
    { key: "periodStart", label: "Period", className: "whitespace-nowrap", render: (r) => `${humanize(String(r.periodType))} · ${formatDate(r.periodStart as string)} – ${formatDate(r.periodEnd as string)}` },
    status("health"),
    { key: "progressPct", label: "Progress", render: (r) => `${Number(r.progressPct).toFixed(0)}%` },
    { key: "summary", label: "Summary", render: (r) => <p className="line-clamp-2 min-w-48">{String(r.summary ?? "—")}</p> },
    person("preparedBy", "Prepared by"),
  ],
  filter: "health",
};

export const ISSUES: RegisterConfig = {
  slug: "issues",
  title: "Issue log",
  noun: "issue",
  perm: { create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  paged: true,
  fields: [
    { name: "title", label: "Issue", type: "text", required: true },
    { name: "severity", label: "Severity", type: "select", options: OPT.priority, required: true },
    { name: "status", label: "Status", type: "select", options: OPT.issueStatus, hint: "Use Escalate to escalate" },
    { name: "ownerId", label: "Owner", type: "user" },
    { name: "dueDate", label: "Due", type: "date" },
    { name: "code", label: "Code", type: "text", hint: "Empty = next ISS-NNN", createOnly: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "resolution", label: "Resolution", type: "textarea" },
  ],
  columns: [
    { key: "code", label: "Code", className: "font-mono whitespace-nowrap" },
    titled("title", "description"),
    status("severity"),
    person("owner", "Owner"),
    { key: "dueDate", label: "Due", className: "whitespace-nowrap", render: (r) => formatDate(r.dueDate as string) },
    {
      key: "status",
      label: "Status",
      render: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <Status value={r.status} />
          {Number(r.escalationLevel) > 0 ? <span className="text-xs text-muted-foreground">level {String(r.escalationLevel)}</span> : null}
        </span>
      ),
    },
  ],
  filter: "status",
  filterOptions: OPT.issueStatusAll,
  rowActions: (r, { projectId, refresh, can }) =>
    can("tracking:edit") && r.status !== "RESOLVED" && r.status !== "CLOSED" ? (
      <ActionButton label="Escalate" icon={<ArrowUpCircle />} path={`/projects/${projectId}/issues/${r.id}/escalate`} refresh={refresh} confirm={`Escalate ${r.code} to the next level?`} />
    ) : null,
};

export const CHANGE_REQUESTS: RegisterConfig = {
  slug: "change-requests",
  title: "Change log",
  description: "Draft → Submit → decided in the approval inbox when a change-request workflow is active (otherwise approved here with approval:approve) → implemented. Requests under review and decided requests are frozen.",
  noun: "change request",
  perm: { create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  paged: true,
  fields: [
    { name: "title", label: "Change", type: "text", required: true },
    { name: "impactScheduleDays", label: "Schedule impact (days)", type: "number" },
    { name: "impactCost", label: "Cost impact", type: "money" },
    { name: "status", label: "Status", type: "select", options: OPT.crStatus, editOnly: true },
    { name: "code", label: "Code", type: "text", hint: "Empty = next CR-NNN", createOnly: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "reason", label: "Reason", type: "textarea" },
    { name: "impactScope", label: "Scope impact", type: "textarea" },
  ],
  columns: [
    { key: "code", label: "Code", className: "font-mono whitespace-nowrap" },
    titled("title", "reason"),
    { key: "impactScheduleDays", label: "Schedule", className: "tabular-nums", render: (r) => `${Number(r.impactScheduleDays) > 0 ? "+" : ""}${r.impactScheduleDays} d` },
    { key: "impactCost", label: "Cost", className: "text-right tabular-nums", render: (r) => formatMoney(r.impactCost as string) },
    person("requestedBy", "Requested by"),
    status(),
  ],
  filter: "status",
  filterOptions: OPT.crStatus,
  rowActions: (r, { projectId, refresh, can }) =>
    r.status === "DRAFT" && can("tracking:submit") ? (
      <ActionButton label="Submit" icon={<Send />} path={`/projects/${projectId}/change-requests/${r.id}/submit`} refresh={refresh} />
    ) : null,
};

export const DECISIONS: RegisterConfig = {
  slug: "decisions",
  title: "Decision log",
  noun: "decision",
  perm: { create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  paged: true,
  fields: [
    { name: "title", label: "Subject", type: "text", required: true },
    { name: "decisionDate", label: "Decided on", type: "date", required: true, nullable: false },
    { name: "decidedById", label: "Decided by", type: "user" },
    { name: "changeRequestId", label: "Related change request", type: "ref", ref: "change-requests" },
    { name: "code", label: "Code", type: "text", hint: "Empty = next DEC-NNN", createOnly: true },
    { name: "decision", label: "Decision", type: "textarea", required: true },
    { name: "context", label: "Context", type: "textarea" },
    { name: "alternatives", label: "Alternatives considered", type: "textarea" },
  ],
  columns: [
    { key: "code", label: "Code", className: "font-mono whitespace-nowrap" },
    titled("title", "decision"),
    { key: "decisionDate", label: "Date", className: "whitespace-nowrap", render: (r) => formatDate(r.decisionDate as string) },
    person("decidedBy", "Decided by"),
    { key: "changeRequest", label: "Change", render: (r) => (r.changeRequest as { code: string } | null)?.code ?? "—" },
  ],
};

// ----------------------------------------------------------------- closure

export const LESSONS: RegisterConfig = {
  slug: "lessons-learned",
  title: "Lessons learned",
  noun: "lesson",
  perm: { create: "closure:edit", edit: "closure:edit", delete: "closure:edit" },
  paged: true,
  fields: [
    { name: "category", label: "Area", type: "select", options: OPT.lesson, required: true },
    { name: "whatWentWell", label: "What went well", type: "textarea" },
    { name: "whatToImprove", label: "What to improve", type: "textarea" },
    { name: "recommendation", label: "Recommendation", type: "textarea" },
  ],
  columns: [
    { key: "category", label: "Area", render: (r) => humanize(String(r.category)) },
    { key: "whatWentWell", label: "Went well", render: (r) => <p className="line-clamp-3 min-w-40">{String(r.whatWentWell ?? "—")}</p> },
    { key: "whatToImprove", label: "To improve", render: (r) => <p className="line-clamp-3 min-w-40">{String(r.whatToImprove ?? "—")}</p> },
    { key: "recommendation", label: "Recommendation", render: (r) => <p className="line-clamp-3 min-w-40">{String(r.recommendation ?? "—")}</p> },
  ],
  filter: "category",
};
