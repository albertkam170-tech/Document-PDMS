import { z } from "zod";
import { code, text, uuid, partialUpdate } from "@/server/modules/common/schema";
import { FILE_TYPES } from "@/server/storage/file-validation";

/**
 * Request bodies for Administration › master data. Codes are fixed once a
 * record exists: workflow conditions, reminder scopes and project records
 * refer to them (e.g. `document.categoryCode`, `stage.code`), so the update
 * schemas leave `code` out.
 */

const name = (max: number) => z.string().trim().min(2, "At least 2 characters").max(max);
const color = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour such as #2563eb")
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v.toLowerCase() : null));

// ---------------------------------------------------------------------------
// Lifecycle stages
// ---------------------------------------------------------------------------

export const createLifecycleStageSchema = z.object({
  code: code(30),
  name: name(100),
  description: text(500),
  color,
  isActive: z.boolean().optional(),
});
export const updateLifecycleStageSchema = partialUpdate(createLifecycleStageSchema.omit({ code: true }));
/** Every stage id, in the new order. */
export const reorderLifecycleStagesSchema = z.object({ ids: z.array(uuid).min(1).max(50) });

// ---------------------------------------------------------------------------
// Document categories
// ---------------------------------------------------------------------------

/** ".PDF, docx;xlsx" → ".pdf,.docx,.xlsx"; every type must be one the server can verify. */
export const extensionList = z
  .string()
  .max(300)
  .transform((s) => [...new Set(s.split(/[\s,;]+/).filter(Boolean).map((e) => (e.startsWith(".") ? e : `.${e}`).toLowerCase()))])
  .superRefine((list, ctx) => {
    if (!list.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Allow at least one file type" });
    const unknown = list.filter((e) => !FILE_TYPES[e]);
    if (unknown.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Not supported: ${unknown.join(", ")}. Supported: ${Object.keys(FILE_TYPES).join(", ")}`,
      });
    }
  })
  .transform((list) => list.join(","));

export const createDocumentCategorySchema = z.object({
  code: code(40),
  name: name(150),
  description: text(500),
  lifecycleStageId: uuid,
  sequence: z.coerce.number().int().min(0).max(999).optional(),
  isRequired: z.boolean().optional(),
  numberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .regex(/^[A-Z0-9-]*$/, "Use A–Z, 0–9 and dash")
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  allowedExtensions: extensionList.optional(),
  maxFileSizeMb: z.coerce.number().int().min(1).max(2048).optional(),
  isActive: z.boolean().optional(),
});
export const updateDocumentCategorySchema = partialUpdate(createDocumentCategorySchema.omit({ code: true }));

// ---------------------------------------------------------------------------
// Project categories & templates
// ---------------------------------------------------------------------------

export const createProjectCategorySchema = z.object({
  code: code(30),
  name: name(150),
  description: text(500),
  isActive: z.boolean().optional(),
});
export const updateProjectCategorySchema = partialUpdate(createProjectCategorySchema.omit({ code: true }));

const templateDocument = z.object({
  documentCategoryId: uuid,
  isRequired: z.boolean().default(true),
  dueOffsetDays: z.coerce.number().int().min(0).max(730).default(14),
});

export const createProjectTemplateSchema = z.object({
  code: code(30),
  name: name(150),
  description: text(4000),
  categoryId: uuid.nullable().optional(),
  isActive: z.boolean().optional(),
  /** The documents a new project gets; replaces the whole list when sent. */
  documents: z.array(templateDocument).max(300).optional(),
});
export const updateProjectTemplateSchema = partialUpdate(createProjectTemplateSchema.omit({ code: true }));

// ---------------------------------------------------------------------------
// Document templates (blank forms)
// ---------------------------------------------------------------------------

export const documentTemplateFieldsSchema = z.object({
  documentCategoryId: uuid,
  name: name(200),
  version: z.string().trim().min(1).max(20).default("1.0"),
});
export const updateDocumentTemplateSchema = z.object({
  name: name(200).optional(),
  version: z.string().trim().min(1).max(20).optional(),
  isActive: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// System parameters
// ---------------------------------------------------------------------------

/** key → new value; null puts the parameter back to its default. */
export const updateSystemParametersSchema = z.object({
  values: z.record(z.string().max(120), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])),
});

export type CreateLifecycleStageInput = z.infer<typeof createLifecycleStageSchema>;
export type UpdateLifecycleStageInput = z.infer<typeof updateLifecycleStageSchema>;
export type CreateDocumentCategoryInput = z.infer<typeof createDocumentCategorySchema>;
export type UpdateDocumentCategoryInput = z.infer<typeof updateDocumentCategorySchema>;
export type CreateProjectCategoryInput = z.infer<typeof createProjectCategorySchema>;
export type UpdateProjectCategoryInput = z.infer<typeof updateProjectCategorySchema>;
export type CreateProjectTemplateInput = z.infer<typeof createProjectTemplateSchema>;
export type UpdateProjectTemplateInput = z.infer<typeof updateProjectTemplateSchema>;
