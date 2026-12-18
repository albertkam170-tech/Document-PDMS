import { z } from "zod";
import { passwordPolicy } from "@/server/auth/password";

const uuid = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const base = {
  email: z.string().trim().toLowerCase().email().max(200),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9._-]+$/, "Only letters, digits, dot, dash and underscore"),
  fullName: z.string().trim().min(2).max(150),
  jobTitle: optionalText(150),
  phone: optionalText(40),
  telegramChatId: optionalText(64),
  departmentId: uuid.optional().nullable(),
  managerId: uuid.optional().nullable(),
  isActive: z.boolean().optional(),
  roleIds: z.array(uuid).max(20).optional(),
};

export const createUserSchema = z.object({ ...base, password: passwordPolicy });
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** All fields optional; `password` here is an administrator password reset. */
export const updateUserSchema = z
  .object({ ...base, password: passwordPolicy })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const USER_SORTABLE = ["fullName", "email", "username", "createdAt", "lastLoginAt"] as const;
