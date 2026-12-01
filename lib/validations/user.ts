import { z } from "zod";
import { optionalText, optionalUuid, passwordSchema } from "./common";

const username = z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9._-]{3,32}$/, "3–32 letters, numbers, . _ -")]);

const base = {
  fullName: z.string().trim().min(2, "Enter the full name").max(120),
  username,
  employeeId: optionalText(30),
  positionTitle: optionalText(100),
  contactNumber: optionalText(30),
  roleId: z.string().uuid("Choose a role"),
  departmentIds: z.array(z.string().uuid()).max(50),
  primaryDepartmentId: optionalUuid,
  isActive: z.boolean(),
};

export const updateUserSchema = z.object(base);
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const createUserSchema = z.object({
  ...base,
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  password: passwordSchema,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const changePasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords do not match" });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address") });

export const ownProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  contactNumber: optionalText(30),
});
export type OwnProfileInput = z.infer<typeof ownProfileSchema>;
