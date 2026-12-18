import { z } from "zod";
import { partialUpdate } from "@/server/modules/common/schema";

export const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(50)
    .regex(/^[A-Z0-9_]+$/, "Use A–Z, 0–9 and underscore"),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = partialUpdate(createRoleSchema.omit({ code: true }));
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

const uuid = z.string().uuid();

/** Full replacement of a role's grants. */
export const setRolePermissionsSchema = z.object({
  grants: z
    .array(
      z.object({
        permissionCode: z.string().min(3).max(80),
        departmentId: uuid.optional().nullable(),
        lifecycleStageId: uuid.optional().nullable(),
        documentCategoryId: uuid.optional().nullable(),
      }),
    )
    .max(1000),
});
export type SetRolePermissionsInput = z.infer<typeof setRolePermissionsSchema>;
