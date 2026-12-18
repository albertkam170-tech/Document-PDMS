import { z } from "zod";
import { passwordPolicy } from "@/server/auth/password";

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Email or username is required").max(200),
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordPolicy,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ["newPassword"],
    message: "New password must differ from the current one",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
