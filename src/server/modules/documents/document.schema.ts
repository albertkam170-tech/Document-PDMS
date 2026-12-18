import { z } from "zod";
import { optionalDay, text, uuid } from "@/server/modules/common/schema";

export const createDocumentSchema = z.object({
  projectId: uuid,
  documentCategoryId: uuid,
  name: z.string().trim().min(2).max(250),
  description: text(10_000),
  ownerId: uuid.nullable().optional(),
  departmentId: uuid.nullable().optional(),
  isRequired: z.boolean().optional(),
  dueDate: optionalDay,
  remarks: text(10_000),
});
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;

export const updateDocumentSchema = createDocumentSchema
  .omit({ projectId: true, documentCategoryId: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;

export const DOCUMENT_SORTABLE = ["documentNumber", "name", "status", "dueDate", "createdAt", "updatedAt"] as const;

export const changeNoteSchema = z.string().trim().max(1000).optional();
