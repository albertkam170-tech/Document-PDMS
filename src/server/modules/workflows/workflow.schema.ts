import { z } from "zod";
import {
  APPROVAL_MODES,
  APPROVER_TYPES,
  ESCALATE_TO_TYPES,
  PROJECT_ROLES,
  REJECT_BEHAVIOURS,
  WORKFLOW_CATEGORIES,
} from "@/server/domain/constants";
import { code, text, uuid } from "@/server/modules/common/schema";
import { conditionSchema } from "./workflow-condition";

const hours = z.coerce.number().int().min(1).max(24 * 90).nullable().optional();

export const approverSchema = z
  .object({
    approverType: z.enum(APPROVER_TYPES),
    userId: uuid.nullable().optional(),
    roleId: uuid.nullable().optional(),
    departmentId: uuid.nullable().optional(),
    projectRole: z.enum(PROJECT_ROLES).nullable().optional(),
    isRequired: z.boolean().optional(),
  })
  .superRefine((a, ctx) => {
    const need = (field: "userId" | "roleId" | "projectRole", label: string) => {
      if (!a[field]) ctx.addIssue({ code: "custom", path: [field], message: `${label} is required for ${a.approverType}` });
    };
    if (a.approverType === "USER") need("userId", "A user");
    if (a.approverType === "ROLE") need("roleId", "A role");
    if (a.approverType === "PROJECT_ROLE") need("projectRole", "A project role");
  });
export type ApproverInput = z.infer<typeof approverSchema>;

export const levelSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    approvalMode: z.enum(APPROVAL_MODES).default("ALL"),
    condition: conditionSchema.nullable().optional(),
    slaHours: hours,
    escalationAfterHours: hours,
    escalateToType: z.enum(ESCALATE_TO_TYPES).nullable().optional(),
    escalateToRoleId: uuid.nullable().optional(),
    escalateToUserId: uuid.nullable().optional(),
    approvers: z.array(approverSchema).min(1, "Each level needs at least one approver").max(20),
  })
  .superRefine((l, ctx) => {
    if (l.escalateToType === "ROLE" && !l.escalateToRoleId) {
      ctx.addIssue({ code: "custom", path: ["escalateToRoleId"], message: "Pick the role to escalate to" });
    }
    if (l.escalateToType === "USER" && !l.escalateToUserId) {
      ctx.addIssue({ code: "custom", path: ["escalateToUserId"], message: "Pick the user to escalate to" });
    }
    if (l.escalationAfterHours && !l.escalateToType) {
      ctx.addIssue({ code: "custom", path: ["escalateToType"], message: "Say who receives the escalation" });
    }
  });
export type LevelInput = z.infer<typeof levelSchema>;

/** A whole definition is saved at once: header plus ordered levels (sequence = array position). */
export const definitionSchema = z.object({
  code: code(50),
  name: z.string().trim().min(2).max(150),
  category: z.enum(WORKFLOW_CATEGORIES),
  description: text(10_000),
  lifecycleStageId: uuid.nullable().optional(),
  documentCategoryId: uuid.nullable().optional(),
  onReject: z.enum(REJECT_BEHAVIOURS).default("TERMINATE"),
  onRevision: z.enum(["RETURN_TO_SUBMITTER", "RETURN_TO_PREVIOUS"]).default("RETURN_TO_SUBMITTER"),
  restartFrom: z.enum(["FIRST_LEVEL", "SAME_LEVEL"]).default("FIRST_LEVEL"),
  levels: z.array(levelSchema).min(1, "Add at least one approval level").max(15),
});
export type DefinitionInput = z.infer<typeof definitionSchema>;

export const decisionSchema = z.object({ comment: text(5000) });
export const requiredCommentSchema = z.object({
  comment: z.string().trim().min(3, "Say why, so the submitter knows what to change").max(5000),
});
export const delegateSchema = z.object({ userId: uuid, comment: text(5000) });
export const submitSchema = z.object({ comment: text(5000) });

/** Which entity a workflow category approves. */
export const ENTITY_FOR_CATEGORY = {
  DOCUMENT: "DOCUMENT",
  CHANGE_REQUEST: "CHANGE_REQUEST",
  BUDGET: "BUDGET",
  CLOSURE: "CLOSURE",
  STAGE_GATE: "PROJECT_STAGE",
} as const;
export type WorkflowCategory = keyof typeof ENTITY_FOR_CATEGORY;
export type EntityType = (typeof ENTITY_FOR_CATEGORY)[WorkflowCategory];
