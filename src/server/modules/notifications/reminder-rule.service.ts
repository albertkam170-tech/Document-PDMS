import "server-only";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db/prisma";
import type { AuthUser } from "@/server/auth/session";
import { audit, type RequestMeta } from "@/server/audit/audit.service";
import { badRequest, notFound } from "@/server/http/errors";
import { uuid } from "@/server/modules/common/schema";
import { CHANNELS } from "./outbox";

export const REMINDER_TARGETS = ["DOCUMENT", "APPROVAL_TASK"] as const;
export const REMINDER_TRIGGERS = ["BEFORE_DUE", "ON_DUE", "AFTER_DUE", "ESCALATION"] as const;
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

/** What each recipient means for each target (shown in the editor). */
export const RECIPIENT_HELP: Record<(typeof REMINDER_RECIPIENTS)[number], { DOCUMENT: string; APPROVAL_TASK: string }> = {
  OWNER: { DOCUMENT: "Document owner (the PM when it has none)", APPROVAL_TASK: "Who submitted it" },
  OWNER_MANAGER: { DOCUMENT: "The owner's manager", APPROVAL_TASK: "The submitter's manager" },
  ASSIGNEE: { DOCUMENT: "Document owner", APPROVAL_TASK: "The approver" },
  ASSIGNEE_MANAGER: { DOCUMENT: "The owner's manager", APPROVAL_TASK: "The approver's manager" },
  PROJECT_MANAGER: { DOCUMENT: "Project manager", APPROVAL_TASK: "Project manager" },
  PROJECT_SPONSOR: { DOCUMENT: "Project sponsor", APPROVAL_TASK: "Project sponsor" },
  ROLE: { DOCUMENT: "Holders of a role in the project", APPROVAL_TASK: "Holders of a role in the project" },
  PROJECT_GROUP: { DOCUMENT: "The project's Telegram group (or the default group)", APPROVAL_TASK: "The project's Telegram group (or the default group)" },
};

const nullableInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max).nullable().optional();

export const ruleSchema = z
  .object({
    name: z.string().trim().min(3, "At least 3 characters").max(150),
    appliesTo: z.enum(REMINDER_TARGETS),
    triggerType: z.enum(REMINDER_TRIGGERS),
    offsetDays: z.coerce.number().int().min(0).max(365),
    repeatEveryDays: nullableInt(1, 365),
    maxRepeats: nullableInt(0, 365),
    recipientType: z.enum(REMINDER_RECIPIENTS),
    channels: z.array(z.enum(CHANNELS)).min(1, "Choose at least one channel"),
    templateCode: z.string().trim().max(60).nullable().optional(),
    documentCategoryId: uuid.nullable().optional(),
    projectId: uuid.nullable().optional(),
    workflowDefinitionId: uuid.nullable().optional(),
    roleId: uuid.nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.triggerType === "BEFORE_DUE" && v.offsetDays < 1) issue("offsetDays", "Days before the due date must be at least 1");
    if (v.triggerType !== "AFTER_DUE" && (v.repeatEveryDays || v.maxRepeats != null)) issue("repeatEveryDays", "Repeats apply only to overdue reminders");
    if (v.maxRepeats != null && !v.repeatEveryDays) issue("maxRepeats", "Set a repeat interval first");
    if (v.recipientType === "ROLE" && !v.roleId) issue("roleId", "Choose the role");
    if (v.recipientType !== "ROLE" && v.roleId) issue("roleId", "A role applies only to the Role recipient");
    if (v.recipientType === "PROJECT_GROUP" && (v.channels.length !== 1 || v.channels[0] !== "TELEGRAM")) issue("channels", "A group chat is reached on Telegram only");
    if (v.workflowDefinitionId && v.appliesTo !== "APPROVAL_TASK") issue("workflowDefinitionId", "A workflow applies only to approval-task reminders");
  });
export type RuleInput = z.infer<typeof ruleSchema>;

const include = {
  notificationTemplate: { select: { code: true } },
  documentCategory: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, code: true, name: true } },
  workflowDefinition: { select: { id: true, code: true, name: true } },
  role: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ReminderRuleInclude;
type Row = Prisma.ReminderRuleGetPayload<{ include: typeof include }>;

const toDto = (r: Row) => ({
  id: r.id,
  name: r.name,
  appliesTo: r.appliesTo,
  triggerType: r.triggerType,
  offsetDays: r.offsetDays,
  repeatEveryDays: r.repeatEveryDays,
  maxRepeats: r.maxRepeats,
  recipientType: r.recipientType,
  channels: r.channels.split(",").filter(Boolean),
  templateCode: r.notificationTemplate?.code ?? null,
  documentCategory: r.documentCategory,
  project: r.project,
  workflowDefinition: r.workflowDefinition,
  role: r.role,
  isActive: r.isActive,
  updatedAt: r.updatedAt,
});

async function resolveRefs(input: RuleInput) {
  let notificationTemplateId: string | null = null;
  if (input.templateCode) {
    const t = await prisma.notificationTemplate.findFirst({ where: { code: input.templateCode }, orderBy: { channel: "asc" } });
    if (!t) throw badRequest("Unknown template", { field: "templateCode" });
    notificationTemplateId = t.id;
  }
  const check = async (ok: Promise<number>, field: string, label: string) => {
    if (!(await ok)) throw badRequest(`${label} does not exist`, { field });
  };
  if (input.documentCategoryId) await check(prisma.documentCategory.count({ where: { id: input.documentCategoryId } }), "documentCategoryId", "Document category");
  if (input.projectId) await check(prisma.project.count({ where: { id: input.projectId, deletedAt: null } }), "projectId", "Project");
  if (input.workflowDefinitionId) await check(prisma.workflowDefinition.count({ where: { id: input.workflowDefinitionId } }), "workflowDefinitionId", "Workflow");
  if (input.roleId) await check(prisma.role.count({ where: { id: input.roleId } }), "roleId", "Role");
  return {
    name: input.name,
    appliesTo: input.appliesTo,
    triggerType: input.triggerType,
    offsetDays: input.triggerType === "ON_DUE" ? 0 : input.offsetDays,
    repeatEveryDays: input.repeatEveryDays ?? null,
    maxRepeats: input.maxRepeats ?? null,
    recipientType: input.recipientType,
    channels: [...new Set(input.channels)].join(","),
    notificationTemplateId,
    documentCategoryId: input.documentCategoryId ?? null,
    projectId: input.projectId ?? null,
    workflowDefinitionId: input.workflowDefinitionId ?? null,
    roleId: input.roleId ?? null,
    isActive: input.isActive,
  };
}

export const reminderRules = {
  async meta() {
    const [templates, categories, projects, workflows, roles] = await Promise.all([
      prisma.notificationTemplate.findMany({ distinct: ["code"], select: { code: true, eventType: true }, orderBy: { code: "asc" } }),
      prisma.documentCategory.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: [{ lifecycleStage: { sequence: "asc" } }, { sequence: "asc" }] }),
      prisma.project.findMany({ where: { deletedAt: null, status: { notIn: ["ARCHIVED", "CANCELLED"] } }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
      // One entry per workflow code (newest version); rules match every version of the code.
      prisma.workflowDefinition.findMany({ distinct: ["code"], select: { id: true, code: true, name: true }, orderBy: [{ code: "asc" }, { version: "desc" }] }),
      prisma.role.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return { targets: REMINDER_TARGETS, triggers: REMINDER_TRIGGERS, recipients: REMINDER_RECIPIENTS, recipientHelp: RECIPIENT_HELP, channels: CHANNELS, templates, categories, projects, workflows, roles };
  },

  async list(params: URLSearchParams) {
    const where: Prisma.ReminderRuleWhereInput = { deletedAt: null };
    const target = params.get("appliesTo");
    if (target) where.appliesTo = target;
    const rows = await prisma.reminderRule.findMany({ where, include, orderBy: [{ appliesTo: "asc" }, { name: "asc" }] });
    // Chronological: 7 days before → due day → overdue → escalations.
    const when = (r: { triggerType: string; offsetDays: number }) =>
      r.triggerType === "BEFORE_DUE" ? -r.offsetDays : r.triggerType === "ON_DUE" ? 0 : r.triggerType === "AFTER_DUE" ? r.offsetDays : 1000 + r.offsetDays;
    rows.sort((a, b) => a.appliesTo.localeCompare(b.appliesTo) || when(a) - when(b));
    return rows.map(toDto);
  },

  async get(id: string) {
    const r = await prisma.reminderRule.findFirst({ where: { id, deletedAt: null }, include });
    if (!r) throw notFound("Reminder rule");
    return toDto(r);
  },

  async create(input: RuleInput, actor: AuthUser, meta: RequestMeta) {
    const data = await resolveRefs(input);
    return prisma.$transaction(async (tx) => {
      const r = await tx.reminderRule.create({ data: { ...data, createdById: actor.id, updatedById: actor.id }, include });
      await audit({ action: "CREATE", entityType: "ReminderRule", entityId: r.id, after: data }, meta, tx);
      return toDto(r);
    });
  },

  async update(id: string, input: RuleInput, actor: AuthUser, meta: RequestMeta) {
    const before = await prisma.reminderRule.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound("Reminder rule");
    const data = await resolveRefs(input);
    return prisma.$transaction(async (tx) => {
      const r = await tx.reminderRule.update({ where: { id }, data: { ...data, updatedById: actor.id }, include });
      await audit({ action: "UPDATE", entityType: "ReminderRule", entityId: id, before, after: data }, meta, tx);
      return toDto(r);
    });
  },

  async remove(id: string, actor: AuthUser, meta: RequestMeta) {
    const before = await prisma.reminderRule.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound("Reminder rule");
    await prisma.$transaction(async (tx) => {
      await tx.reminderRule.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedById: actor.id } });
      await audit({ action: "DELETE", entityType: "ReminderRule", entityId: id, before }, meta, tx);
    });
  },
};
