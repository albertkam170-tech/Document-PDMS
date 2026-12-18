import { z } from "zod";
import { PRIORITIES, PROJECT_HEALTH, PROJECT_ROLES, PROJECT_STATUSES, STAGE_STATUSES } from "@/server/domain/constants";
import { code, money, optionalDay, text, uuid, partialUpdate } from "@/server/modules/common/schema";

/** Telegram group chat for project notifications; "" clears it. */
const telegramChat = z.string().trim().max(64).regex(/^(-?\d+|@\w+)?$/, "Use a numeric chat ID (groups start with -) or @channelname")
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null)); // undefined keeps the stored value

const dateOrder = (v: { plannedStart?: Date | null; plannedEnd?: Date | null }) =>
  !v.plannedStart || !v.plannedEnd || v.plannedEnd >= v.plannedStart;
const dateOrderMsg = { message: "Planned end must be on or after planned start", path: ["plannedEnd"] };

export const createProjectSchema = z
  .object({
    code: code(40),
    name: z.string().trim().min(3).max(250),
    description: text(10_000),
    objectives: text(10_000),
    businessJustification: text(10_000),
    categoryId: uuid.nullable().optional(),
    templateId: uuid.nullable().optional(),
    departmentId: uuid.nullable().optional(),
    sponsorId: uuid.nullable().optional(),
    managerId: uuid,
    priority: z.enum(PRIORITIES).default("MEDIUM"),
    plannedStart: optionalDay,
    plannedEnd: optionalDay,
    budgetAmount: money.default(0),
    currency: z.string().trim().toUpperCase().length(3).default("IDR"),
    telegramChatId: telegramChat,
  })
  .refine(dateOrder, dateOrderMsg);
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(3).max(250),
    description: text(10_000),
    objectives: text(10_000),
    businessJustification: text(10_000),
    categoryId: uuid.nullable(),
    departmentId: uuid.nullable(),
    sponsorId: uuid.nullable(),
    managerId: uuid,
    status: z.enum(PROJECT_STATUSES),
    health: z.enum(PROJECT_HEALTH),
    priority: z.enum(PRIORITIES),
    plannedStart: optionalDay,
    plannedEnd: optionalDay,
    actualStart: optionalDay,
    actualEnd: optionalDay,
    budgetAmount: money,
    currency: z.string().trim().toUpperCase().length(3),
    telegramChatId: telegramChat,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine(dateOrder, dateOrderMsg);
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const PROJECT_SORTABLE = ["code", "name", "status", "plannedStart", "plannedEnd", "createdAt", "updatedAt"] as const;

export const memberSchema = z.object({
  userId: uuid,
  projectRole: z.enum(PROJECT_ROLES),
});
export const updateMemberSchema = memberSchema.pick({ projectRole: true });

export const stakeholderSchema = z.object({
  userId: uuid.nullable().optional(),
  name: z.string().trim().min(2).max(150),
  organization: text(150),
  roleTitle: text(150),
  influence: z.coerce.number().int().min(1).max(5).default(3),
  interest: z.coerce.number().int().min(1).max(5).default(3),
  notes: text(10_000),
});
export const updateStakeholderSchema = partialUpdate(stakeholderSchema);
export type StakeholderInput = z.infer<typeof stakeholderSchema>;

export const updateStageSchema = z
  .object({
    status: z.enum(STAGE_STATUSES),
    plannedStart: optionalDay,
    plannedEnd: optionalDay,
    actualStart: optionalDay,
    actualEnd: optionalDay,
    remarks: text(10_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine(dateOrder, dateOrderMsg);
export type UpdateStageInput = z.infer<typeof updateStageSchema>;

/** Power/interest grid quadrant, derived from influence and interest (1–5). */
export function stakeholderStrategy(influence: number, interest: number) {
  const high = (n: number) => n >= 4;
  if (high(influence) && high(interest)) return "MANAGE_CLOSELY";
  if (high(influence)) return "KEEP_SATISFIED";
  if (high(interest)) return "KEEP_INFORMED";
  return "MONITOR";
}
