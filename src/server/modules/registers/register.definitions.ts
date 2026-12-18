import "server-only";
import { z } from "zod";
import type { Db } from "@/server/db/prisma";
import { badRequest, forbidden, invalidState } from "@/server/http/errors";
import { hasPermission } from "@/server/rbac/authorize";
import {
  BUDGET_STATUSES,
  CHANGE_REQUEST_STATUSES,
  COST_CATEGORIES,
  COST_STATUSES,
  ISSUE_STATUSES,
  LESSON_CATEGORIES,
  MILESTONE_STATUSES,
  PRIORITIES,
  PROJECT_HEALTH,
  REPORT_PERIODS,
  REQUIREMENT_STATUSES,
  RISK_CATEGORIES,
  RISK_STATUSES,
  TASK_STATUSES,
  riskLevel,
} from "@/server/domain/constants";
import { parseDay } from "@/server/domain/dates";
import { day, money, optionalDay, text, uuid, partialUpdate } from "@/server/modules/common/schema";
import type { Delegate, RegisterCtx, RegisterDef } from "./register.engine";
import { compareWbs, scheduleProgress } from "./schedule-math";
import { assertManualDecisionAllowed, assertNotInReview } from "@/server/modules/workflows/workflow-guards";

type Args = Record<string, unknown>;
type Row = Args & { id: string };

const person = { select: { id: true, fullName: true } } as const;
const d = (db: Db, name: keyof Db) => db[name] as unknown as Delegate;
const optCode = z.string().trim().max(40).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "Use letters, digits, dot, dash, underscore").optional();
const ref = uuid.nullable().optional();
const pct = z.coerce.number().min(0).max(100);
const scale = z.coerce.number().int().min(1).max(5);

/** The merged value of a field: new input if present, else the stored one. */
const val = (data: Args, before: Row | null, f: string) => (f in data ? data[f] : before?.[f]);

function assertOrder(data: Args, before: Row | null, start: string, end: string, label: string) {
  const s = val(data, before, start) as Date | null | undefined;
  const e = val(data, before, end) as Date | null | undefined;
  if (s && e && e < s) throw badRequest(`${label} end must be on or after its start`, { field: end });
}

// ------------------------------------------------------------------ schedule

const taskBase = z.object({
  parentId: ref,
  wbsCode: z.string().trim().regex(/^\d+(\.\d+)*$/, "WBS code like 1, 1.2 or 1.2.3").optional(),
  name: z.string().trim().min(2).max(250),
  description: text(10_000),
  deliverable: text(10_000),
  acceptanceCriteria: text(10_000),
  ownerId: ref,
  status: z.enum(TASK_STATUSES).optional(),
  plannedStart: optionalDay,
  plannedEnd: optionalDay,
  actualStart: optionalDay,
  actualEnd: optionalDay,
  progressPct: pct.optional(),
  weight: z.coerce.number().min(0).max(1_000_000).optional(),
  sortOrder: z.coerce.number().int().optional(),
});

async function nextWbs(tx: Db, projectId: string, parentId: string | null) {
  const parent = parentId ? await tx.projectTask.findFirst({ where: { id: parentId, projectId, deletedAt: null } }) : null;
  if (parentId && !parent) throw badRequest("Parent task does not exist in this project", { field: "parentId" });
  // Include deleted rows: (projectId, wbsCode) is unique across them too.
  const siblings = await tx.projectTask.findMany({ where: { projectId, parentId }, select: { wbsCode: true } });
  const n = siblings.reduce((m, s) => Math.max(m, Number(s.wbsCode.split(".").pop()) || 0), 0) + 1;
  return parent ? `${parent.wbsCode}.${n}` : String(n);
}

async function assertNoCycle(tx: Db, id: string, newParentId: string) {
  let cursor: string | null = newParentId;
  for (let i = 0; cursor && i < 100; i++) {
    if (cursor === id) throw badRequest("A task cannot be moved under itself or its own subtask", { field: "parentId" });
    const p: { parentId: string | null } | null = await tx.projectTask.findUnique({ where: { id: cursor }, select: { parentId: true } });
    cursor = p?.parentId ?? null;
  }
}

const tasks: RegisterDef = {
  slug: "tasks",
  entityType: "ProjectTask",
  label: "WBS task",
  model: (db) => d(db, "projectTask"),
  perm: { view: "schedule:view", create: "schedule:create", edit: "schedule:edit", delete: "schedule:delete" },
  createSchema: taskBase,
  updateSchema: partialUpdate(taskBase),
  include: { owner: person, _count: { select: { predecessors: true, successors: true } } },
  sortable: ["wbsCode", "name", "status", "plannedStart", "plannedEnd"],
  defaultSort: [{ sortOrder: "asc" }],
  search: ["name", "wbsCode", "deliverable"],
  filters: ["status", "ownerId", "parentId"],
  dates: ["plannedStart", "plannedEnd", "baselineStart", "baselineEnd", "actualStart", "actualEnd"],
  refs: { ownerId: "user", parentId: "task" },
  unpaged: true,
  arrange: (rows) =>
    [...rows]
      .sort((a, b) => compareWbs(String(a.wbsCode), String(b.wbsCode)))
      .map((r) => ({ ...r, depth: String(r.wbsCode).split(".").length - 1 })),
  async prepare(data, ctx, before) {
    if (ctx.isCreate) {
      data.parentId = data.parentId ?? null;
      if (!data.wbsCode) data.wbsCode = await nextWbs(ctx.tx, ctx.projectId, data.parentId as string | null);
    } else if (data.parentId && before) {
      await assertNoCycle(ctx.tx, before.id, data.parentId as string);
    }
    assertOrder(data, before, "plannedStart", "plannedEnd", "Planned");
    assertOrder(data, before, "actualStart", "actualEnd", "Actual");
    const status = data.status as string | undefined;
    const today = parseDay(ctx.today);
    if (status === "IN_PROGRESS" && !val(data, before, "actualStart")) data.actualStart = today;
    if (status === "COMPLETED") {
      data.progressPct = 100;
      if (!val(data, before, "actualStart")) data.actualStart = today;
      if (!val(data, before, "actualEnd")) data.actualEnd = today;
    }
    return data;
  },
  async beforeDelete(row, ctx) {
    const children = await ctx.tx.projectTask.count({ where: { parentId: row.id, deletedAt: null } });
    if (children) throw invalidState("Delete or move the subtasks first");
    await ctx.tx.taskDependency.deleteMany({ where: { OR: [{ predecessorId: row.id }, { successorId: row.id }] } });
  },
};

const milestoneBase = z.object({
  projectStageId: ref,
  name: z.string().trim().min(2).max(250),
  description: text(10_000),
  ownerId: ref,
  plannedDate: day,
  actualDate: optionalDay,
  status: z.enum(MILESTONE_STATUSES).optional(),
});

const milestones: RegisterDef = {
  slug: "milestones",
  entityType: "ProjectMilestone",
  label: "Milestone",
  model: (db) => d(db, "projectMilestone"),
  perm: { view: "schedule:view", create: "schedule:create", edit: "schedule:edit", delete: "schedule:delete" },
  createSchema: milestoneBase,
  updateSchema: partialUpdate(milestoneBase),
  include: { owner: person, projectStage: { select: { id: true, lifecycleStage: { select: { code: true, name: true } } } } },
  sortable: ["plannedDate", "name", "status"],
  defaultSort: [{ plannedDate: "asc" }],
  search: ["name"],
  filters: ["status", "projectStageId"],
  dates: ["plannedDate", "baselineDate", "actualDate"],
  refs: { ownerId: "user", projectStageId: "stage" },
  unpaged: true,
  prepare(data, ctx, before) {
    if (data.status === "ACHIEVED" && !val(data, before, "actualDate")) data.actualDate = parseDay(ctx.today);
    return data;
  },
};

// --------------------------------------------------------------------- scope

const requirementBase = z.object({
  code: optCode,
  title: z.string().trim().min(2).max(250),
  description: text(10_000),
  source: text(150),
  priority: z.enum(PRIORITIES).optional(),
  acceptanceCriteria: text(10_000),
  status: z.enum(REQUIREMENT_STATUSES).optional(),
  ownerId: ref,
  taskId: ref,
  documentId: ref,
});

const requirements: RegisterDef = {
  slug: "requirements",
  entityType: "ProjectRequirement",
  label: "Requirement",
  model: (db) => d(db, "projectRequirement"),
  perm: { view: "scope:view", create: "scope:create", edit: "scope:edit", delete: "scope:delete" },
  createSchema: requirementBase,
  updateSchema: partialUpdate(requirementBase),
  include: {
    owner: person,
    task: { select: { id: true, wbsCode: true, name: true } },
    document: { select: { id: true, documentNumber: true, name: true } },
  },
  sortable: ["code", "title", "priority", "status", "createdAt"],
  defaultSort: [{ code: "asc" }],
  search: ["code", "title", "source"],
  filters: ["status", "priority", "ownerId"],
  codePrefix: "REQ",
  refs: { ownerId: "user", taskId: "task", documentId: "document" },
};

// ---------------------------------------------------------------------- cost

const budgetBase = z.object({
  costCategory: z.enum(COST_CATEGORIES),
  lineItem: z.string().trim().min(2).max(250),
  fiscalYear: z.coerce.number().int().min(2000).max(2100).nullable().optional(),
  estimateAmount: money.optional(),
  budgetAmount: money.optional(),
  forecastAmount: money.optional(),
  status: z.enum(BUDGET_STATUSES).optional(),
});

const budgets: RegisterDef = {
  slug: "budgets",
  entityType: "ProjectBudget",
  label: "Budget line",
  model: (db) => d(db, "projectBudget"),
  perm: { view: "budget:view", create: "budget:create", edit: "budget:edit", delete: "budget:delete" },
  createSchema: budgetBase,
  updateSchema: partialUpdate(budgetBase),
  include: { approvedBy: person },
  sortable: ["costCategory", "lineItem", "fiscalYear", "budgetAmount", "status"],
  defaultSort: [{ costCategory: "asc" }, { lineItem: "asc" }],
  search: ["lineItem"],
  filters: ["costCategory", "status", "fiscalYear"],
  unpaged: true,
  async prepare(data, ctx, before) {
    const status = data.status as string | undefined;
    if (before) await assertNotInReview(ctx.tx, "BUDGET", before.id);
    if (before && status === "SUBMITTED" && before.status !== "SUBMITTED") throw invalidState("Use Submit to send a budget line for approval");
    if ((status === "APPROVED" || status === "REJECTED") && before?.status !== status) {
      if (!hasPermission(ctx.actor, "budget:approve")) throw forbidden("Approving or rejecting a budget line requires budget:approve");
      if (before) await assertManualDecisionAllowed(ctx.tx, "BUDGET", before.id);
      data.approvedById = status === "APPROVED" ? ctx.actor.id : null;
      data.approvedAt = status === "APPROVED" ? new Date() : null;
    } else if (before?.status === "APPROVED" && !status && ["budgetAmount", "estimateAmount", "costCategory"].some((f) => f in data)) {
      // Changing an approved line's money sends it back for approval.
      data.status = "DRAFT";
      data.approvedById = null;
      data.approvedAt = null;
    } else if (status && status !== "APPROVED") {
      data.approvedById = null;
      data.approvedAt = null;
    }
    return data;
  },
  async beforeDelete(row, ctx) {
    await assertNotInReview(ctx.tx, "BUDGET", row.id);
    const costs = await ctx.tx.projectCost.count({ where: { budgetId: row.id, deletedAt: null } });
    if (costs) throw invalidState("Costs are recorded against this budget line; move or void them first");
  },
};

const costBase = z.object({
  budgetId: ref,
  description: z.string().trim().min(2).max(500),
  amount: z.coerce.number().positive().max(999_999_999_999_999),
  costDate: day,
  vendor: text(200),
  invoiceNo: text(80),
  status: z.enum(COST_STATUSES).optional(),
});

const costs: RegisterDef = {
  slug: "costs",
  entityType: "ProjectCost",
  label: "Cost",
  model: (db) => d(db, "projectCost"),
  perm: { view: "budget:view", create: "budget:create", edit: "budget:edit", delete: "budget:delete" },
  createSchema: costBase,
  updateSchema: partialUpdate(costBase),
  include: { recordedBy: person, budget: { select: { id: true, lineItem: true, costCategory: true } } },
  sortable: ["costDate", "amount", "status", "vendor"],
  defaultSort: [{ costDate: "desc" }],
  search: ["description", "vendor", "invoiceNo"],
  filters: ["status", "budgetId"],
  dates: ["costDate"],
  refs: { budgetId: "budget" },
  prepare(data, ctx) {
    if (ctx.isCreate) data.recordedById = ctx.actor.id;
    return data;
  },
};

// ---------------------------------------------------------------------- risk

const riskBase = z.object({
  code: optCode,
  title: z.string().trim().min(2).max(250),
  description: text(10_000),
  category: z.enum(RISK_CATEGORIES),
  probability: scale,
  impact: scale,
  mitigationPlan: text(10_000),
  contingencyPlan: text(10_000),
  ownerId: ref,
  status: z.enum(RISK_STATUSES).optional(),
  reviewDate: optionalDay,
});

const risks: RegisterDef = {
  slug: "risks",
  entityType: "ProjectRisk",
  label: "Risk",
  model: (db) => d(db, "projectRisk"),
  perm: { view: "risk:view", create: "risk:create", edit: "risk:edit", delete: "risk:delete" },
  createSchema: riskBase,
  updateSchema: partialUpdate(riskBase),
  include: { owner: person },
  sortable: ["code", "score", "level", "status", "reviewDate", "identifiedAt"],
  defaultSort: [{ score: "desc" }, { code: "asc" }],
  search: ["code", "title"],
  filters: ["status", "level", "category", "ownerId"],
  dates: ["reviewDate"],
  codePrefix: "RSK",
  refs: { ownerId: "user" },
  prepare(data, _ctx, before) {
    const score = Number(val(data, before, "probability")) * Number(val(data, before, "impact"));
    data.score = score;
    data.level = riskLevel(score);
    if (data.status === "CLOSED" && before?.status !== "CLOSED") data.closedAt = new Date();
    else if (data.status && data.status !== "CLOSED") data.closedAt = null;
    return data;
  },
};

// ------------------------------------------------------------------ tracking

const issueBase = z.object({
  code: optCode,
  title: z.string().trim().min(2).max(250),
  description: text(10_000),
  severity: z.enum(PRIORITIES),
  status: z.enum(ISSUE_STATUSES).optional(),
  ownerId: ref,
  dueDate: optionalDay,
  resolution: text(10_000),
});

const issues: RegisterDef = {
  slug: "issues",
  entityType: "ProjectIssue",
  label: "Issue",
  model: (db) => d(db, "projectIssue"),
  perm: { view: "tracking:view", create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  createSchema: issueBase,
  updateSchema: partialUpdate(issueBase),
  include: { owner: person, raisedBy: person },
  sortable: ["code", "severity", "status", "dueDate", "createdAt"],
  defaultSort: [{ createdAt: "desc" }],
  search: ["code", "title"],
  filters: ["status", "severity", "ownerId"],
  dates: ["dueDate"],
  codePrefix: "ISS",
  refs: { ownerId: "user" },
  prepare(data, ctx, before) {
    if (ctx.isCreate) data.raisedById = ctx.actor.id;
    const status = data.status as string | undefined;
    if (status === "ESCALATED" && before?.status !== "ESCALATED") {
      throw badRequest("Use the escalate action, which records the escalation level", { field: "status" });
    }
    if ((status === "RESOLVED" || status === "CLOSED") && !before?.resolvedAt) data.resolvedAt = new Date();
    else if (status && status !== "RESOLVED" && status !== "CLOSED") data.resolvedAt = null;
    return data;
  },
};

const changeBase = z.object({
  code: optCode,
  title: z.string().trim().min(2).max(250),
  description: text(10_000),
  reason: text(10_000),
  impactScope: text(10_000),
  impactScheduleDays: z.coerce.number().int().min(-3650).max(3650).optional(),
  impactCost: z.coerce.number().min(-999_999_999_999_999).max(999_999_999_999_999).optional(),
  status: z.enum(CHANGE_REQUEST_STATUSES).optional(),
});

const DECIDED = ["APPROVED", "REJECTED", "IMPLEMENTED"];

const changeRequests: RegisterDef = {
  slug: "change-requests",
  entityType: "ChangeRequest",
  label: "Change request",
  model: (db) => d(db, "changeRequest"),
  perm: { view: "tracking:view", create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  createSchema: changeBase.omit({ status: true }),
  updateSchema: partialUpdate(changeBase),
  include: { requestedBy: person, decidedBy: person },
  sortable: ["code", "status", "impactCost", "createdAt"],
  defaultSort: [{ createdAt: "desc" }],
  search: ["code", "title"],
  filters: ["status"],
  codePrefix: "CR",
  /**
   * With an active CHANGE_REQUEST workflow, Submit starts it and the decision
   * is made in the approval inbox. Without one, approving or rejecting a
   * submitted request directly needs approval:approve. Decided requests are
   * frozen except for moving APPROVED → IMPLEMENTED.
   */
  async prepare(data, ctx, before) {
    if (ctx.isCreate) {
      data.requestedById = ctx.actor.id;
      return data;
    }
    const status = data.status as string | undefined;
    const prev = String(before?.status);
    if (before) await assertNotInReview(ctx.tx, "CHANGE_REQUEST", before.id);
    if (status && ["SUBMITTED", "UNDER_REVIEW"].includes(status) && status !== prev) throw invalidState("Use Submit to send a change request for approval");
    if (DECIDED.includes(prev)) {
      const onlyImplement = prev === "APPROVED" && status === "IMPLEMENTED" && Object.keys(data).length === 1;
      if (!onlyImplement && !(status === prev && Object.keys(data).length === 1)) {
        throw invalidState(`A change request that is ${prev.toLowerCase()} can no longer be edited`);
      }
    }
    if (status === "IMPLEMENTED" && prev !== "APPROVED" && prev !== "IMPLEMENTED") {
      throw invalidState("Only an approved change request can be marked implemented");
    }
    if ((status === "APPROVED" || status === "REJECTED") && prev !== status) {
      if (!hasPermission(ctx.actor, "approval:approve")) throw forbidden("Deciding a change request requires approval:approve");
      if (prev !== "SUBMITTED" && prev !== "UNDER_REVIEW") throw invalidState("Submit the change request before deciding on it");
      if (before) await assertManualDecisionAllowed(ctx.tx, "CHANGE_REQUEST", before.id);
      data.decidedById = ctx.actor.id;
      data.decidedAt = new Date();
    }
    return data;
  },
  async beforeDelete(row, ctx) {
    if (DECIDED.includes(String(row.status))) throw invalidState("Decided change requests are kept for the change log");
    await assertNotInReview(ctx.tx, "CHANGE_REQUEST", row.id);
  },
};

const decisionBase = z.object({
  code: optCode,
  title: z.string().trim().min(2).max(250),
  context: text(10_000),
  decision: z.string().trim().min(2).max(10_000),
  alternatives: text(10_000),
  decidedById: ref,
  decisionDate: day,
  changeRequestId: ref,
});

const decisions: RegisterDef = {
  slug: "decisions",
  entityType: "ProjectDecision",
  label: "Decision",
  model: (db) => d(db, "projectDecision"),
  perm: { view: "tracking:view", create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  createSchema: decisionBase,
  updateSchema: partialUpdate(decisionBase),
  include: { decidedBy: person, changeRequest: { select: { id: true, code: true, title: true } } },
  sortable: ["code", "decisionDate", "createdAt"],
  defaultSort: [{ decisionDate: "desc" }],
  search: ["code", "title", "decision"],
  filters: ["decidedById", "changeRequestId"],
  dates: ["decisionDate"],
  codePrefix: "DEC",
  refs: { decidedById: "user", changeRequestId: "changeRequest" },
};

const reportBase = z.object({
  periodType: z.enum(REPORT_PERIODS),
  periodStart: day,
  periodEnd: day,
  health: z.enum(PROJECT_HEALTH),
  progressPct: pct.optional(),
  summary: text(10_000),
  accomplishments: text(10_000),
  nextSteps: text(10_000),
});

const statusReports: RegisterDef = {
  slug: "status-reports",
  entityType: "ProjectStatusReport",
  label: "Status report",
  model: (db) => d(db, "projectStatusReport"),
  perm: { view: "tracking:view", create: "tracking:create", edit: "tracking:edit", delete: "tracking:delete" },
  createSchema: reportBase,
  updateSchema: partialUpdate(reportBase),
  include: { preparedBy: person },
  sortable: ["periodStart", "health", "createdAt"],
  defaultSort: [{ periodStart: "desc" }],
  search: ["summary"],
  filters: ["periodType", "health"],
  dates: ["periodStart", "periodEnd"],
  /** Progress defaults to the weighted WBS progress at the time of reporting. */
  async prepare(data, ctx: RegisterCtx, before) {
    assertOrder(data, before, "periodStart", "periodEnd", "Reporting period");
    if (ctx.isCreate) {
      data.preparedById = ctx.actor.id;
      if (data.progressPct === undefined) {
        const t = await ctx.tx.projectTask.findMany({ where: { projectId: ctx.projectId, deletedAt: null } });
        data.progressPct = scheduleProgress(t, ctx.today).actualPct;
      }
    }
    return data;
  },
};

// ------------------------------------------------------------------- closure

const lessonBase = z.object({
  category: z.enum(LESSON_CATEGORIES),
  whatWentWell: text(10_000),
  whatToImprove: text(10_000),
  recommendation: text(10_000),
});

const lessonsLearned: RegisterDef = {
  slug: "lessons-learned",
  entityType: "ProjectLessonsLearned",
  label: "Lesson learned",
  model: (db) => d(db, "projectLessonsLearned"),
  // Closure has no create/delete permission of its own; editing closure covers the log.
  perm: { view: "closure:view", create: "closure:edit", edit: "closure:edit", delete: "closure:edit" },
  createSchema: lessonBase.refine((v) => v.whatWentWell || v.whatToImprove || v.recommendation, {
    message: "Describe what went well, what to improve, or a recommendation",
  }),
  updateSchema: partialUpdate(lessonBase),
  sortable: ["category", "createdAt"],
  defaultSort: [{ createdAt: "desc" }],
  search: ["whatWentWell", "whatToImprove", "recommendation"],
  filters: ["category"],
};

export const REGISTERS: Record<string, RegisterDef> = Object.fromEntries(
  [tasks, milestones, requirements, budgets, costs, risks, issues, changeRequests, decisions, statusReports, lessonsLearned].map((r) => [r.slug, r]),
);
