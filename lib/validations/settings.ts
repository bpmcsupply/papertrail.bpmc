import { z } from "zod";
import { optionalEmail, optionalText } from "./common";

export const PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const generalSettingsSchema = z.object({
  orgName: z.string().trim().min(1, "Enter the organization name").max(120),
  orgAddress: optionalText(300),
  orgEmail: optionalEmail,
  orgPhone: optionalText(30),
  timezone: z.string().refine(isValidTimeZone, "Choose a valid timezone"),
  trackingPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, "2–10 letters or numbers"),
  trackingPadding: z.number().int().min(4).max(10),
  defaultPriority: z.enum(PRIORITIES),
  requireAcceptance: z.boolean(),
  workingDaysEnabled: z.boolean(),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1, "Select at least one working day").max(7),
  emailNotifications: z.boolean(),
  publicTracking: z.boolean(),
});
export type GeneralSettingsInput = z.infer<typeof generalSettingsSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  description: optionalText(300),
  sortOrder: z.number().int().min(0).max(999),
  isActive: z.boolean(),
});
export type CategoryInput = z.infer<typeof categorySchema>;

export const thresholdsSchema = z.object({
  rows: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z_]+$/),
        label: z.string().trim().min(2).max(40),
        maxDays: z.number().int().min(0).max(3650).nullable(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Invalid colour"),
      }),
    )
    .min(2)
    .max(10),
});
export type ThresholdsInput = z.infer<typeof thresholdsSchema>;

export const NOTIFY_TARGETS = ["assignee", "department_head", "admins"] as const;
export const scheduleSchema = z.object({
  rules: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z0-9_]+$/),
        day: z.number().int().min(1).max(365),
        notify: z.array(z.enum(NOTIFY_TARGETS)).min(1, "Choose at least one recipient"),
      }),
    )
    .min(1)
    .max(10),
});
export type ScheduleInput = z.infer<typeof scheduleSchema>;
