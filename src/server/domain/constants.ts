/**
 * Allowed values for status/type columns. The database stores them as VARCHAR
 * (not PostgreSQL enums, so adding a value needs no ALTER TYPE migration);
 * these arrays are the single source of truth, used by Zod schemas and by the
 * UI for labels and colours.
 */

export const PROJECT_STATUSES = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED", "ARCHIVED"] as const;
export const PROJECT_HEALTH = ["GREEN", "AMBER", "RED"] as const;
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export const PROJECT_ROLES = [
  "SPONSOR",
  "PROJECT_MANAGER",
  "COORDINATOR",
  "DOCUMENT_CONTROLLER",
  "APPROVER",
  "MEMBER",
  "VIEWER",
] as const;

export const STAGE_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "PENDING_APPROVAL", "APPROVED", "CLOSED"] as const;

export const DOCUMENT_STATUSES = [
  "NOT_STARTED",
  "PENDING",
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "REVISION_REQUIRED",
  "APPROVED",
  "REJECTED",
  "OVERDUE",
  "ARCHIVED",
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Colour per status for the document map (spec §14). */
export const DOCUMENT_STATUS_COLOR: Record<DocumentStatus, "green" | "blue" | "yellow" | "red" | "gray" | "orange"> = {
  NOT_STARTED: "gray",
  PENDING: "yellow",
  DRAFT: "yellow",
  SUBMITTED: "blue",
  UNDER_REVIEW: "blue",
  REVISION_REQUIRED: "orange",
  APPROVED: "green",
  REJECTED: "red",
  OVERDUE: "red",
  ARCHIVED: "gray",
};

export const DOCUMENT_ACTIONS = ["SUBMIT", "APPROVE", "REJECT", "REVISION", "COMMENT", "ESCALATE"] as const;

export const WORKFLOW_CATEGORIES = ["DOCUMENT", "STAGE_GATE", "CHANGE_REQUEST", "BUDGET", "CLOSURE"] as const;
export const WORKFLOW_STATUSES = ["DRAFT", "ACTIVE", "INACTIVE"] as const;
export const APPROVAL_MODES = ["ANY", "ALL", "MAJORITY"] as const;
export const APPROVER_TYPES = [
  "USER",
  "ROLE",
  "DEPARTMENT_MANAGER",
  "PROJECT_ROLE",
  "PROJECT_MANAGER",
  "PROJECT_SPONSOR",
  "SUBMITTER_MANAGER",
] as const;
export const REJECT_BEHAVIOURS = ["TERMINATE", "RETURN_TO_SUBMITTER", "RETURN_TO_PREVIOUS"] as const;
export const ESCALATE_TO_TYPES = ["APPROVER_MANAGER", "PROJECT_SPONSOR", "ROLE", "USER"] as const;
export const WORKFLOW_INSTANCE_STATUSES = ["IN_PROGRESS", "APPROVED", "REJECTED", "REVISION", "CANCELLED"] as const;
export const WORKFLOW_TASK_STATUSES = ["PENDING", "APPROVED", "REJECTED", "REVISION", "SKIPPED", "CANCELLED"] as const;

export const TASK_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "ON_HOLD", "CANCELLED"] as const;
export const DEPENDENCY_TYPES = ["FS", "SS", "FF", "SF"] as const;
export const MILESTONE_STATUSES = ["PLANNED", "ACHIEVED", "MISSED", "CANCELLED"] as const;

export const RISK_CATEGORIES = ["TECHNICAL", "SCHEDULE", "COST", "RESOURCE", "LEGAL", "VENDOR", "SECURITY", "OTHER"] as const;
export const RISK_STATUSES = ["OPEN", "MITIGATING", "MONITORING", "OCCURRED", "CLOSED"] as const;

/** Risk score = probability × impact (1–25). */
export function riskLevel(score: number): (typeof PRIORITIES)[number] {
  if (score >= 20) return "CRITICAL";
  if (score >= 12) return "HIGH";
  if (score >= 6) return "MEDIUM";
  return "LOW";
}

export const ISSUE_STATUSES = ["OPEN", "IN_PROGRESS", "ESCALATED", "RESOLVED", "CLOSED"] as const;
export const CHANGE_REQUEST_STATUSES = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "IMPLEMENTED"] as const;

export const NOTIFICATION_CHANNELS = ["EMAIL", "TELEGRAM", "IN_APP"] as const;
export const NOTIFICATION_STATUSES = ["QUEUED", "SENDING", "SENT", "FAILED", "SKIPPED"] as const;
export const REMINDER_TRIGGERS = ["BEFORE_DUE", "ON_DUE", "AFTER_DUE", "ESCALATION"] as const;
/** See reminder-rule.service.ts for what each recipient means per target. */
export const REMINDER_RECIPIENTS = [
  "OWNER",
  "OWNER_MANAGER",
  "ASSIGNEE",
  "ASSIGNEE_MANAGER",
  "PROJECT_MANAGER",
  "PROJECT_SPONSOR",
  "ROLE",
  "PROJECT_GROUP",
] as const;

export const STORAGE_PROVIDERS = ["LOCAL", "S3", "AZURE_BLOB"] as const;

export const AUDIT_ACTIONS = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "LOGIN",
  "LOGIN_FAILED",
  "LOGOUT",
  "PASSWORD_CHANGE",
  "UPLOAD",
  "DOWNLOAD",
  "SUBMIT",
  "APPROVE",
  "REJECT",
  "REVISION",
  "CONFIGURE",
  "RUN_JOB",
  "EXPORT",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const REQUIREMENT_STATUSES = ["PROPOSED", "APPROVED", "IMPLEMENTED", "VERIFIED", "REJECTED"] as const;
export const COST_CATEGORIES = ["CAPEX", "OPEX", "LABOUR", "VENDOR", "LICENSE", "HARDWARE", "TRAINING", "CONTINGENCY", "OTHER"] as const;
export const BUDGET_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"] as const;
export const COST_STATUSES = ["RECORDED", "VERIFIED", "PAID", "VOID"] as const;
export const REPORT_PERIODS = ["WEEKLY", "MONTHLY"] as const;
export const LESSON_CATEGORIES = ["SCOPE", "SCHEDULE", "COST", "QUALITY", "RESOURCE", "COMMUNICATION", "RISK", "VENDOR", "TECHNICAL", "OTHER"] as const;
export const CLOSURE_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "ARCHIVED"] as const;
