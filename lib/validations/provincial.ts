import { z } from "zod";
import { optionalEmail, optionalText } from "./common";

export const provincialDepartmentSchema = z.object({
  name: z.string().trim().min(2, "Enter the department name").max(200),
  code: z.string().trim().max(12).refine((v) => v === "" || /^[A-Za-z0-9_-]{2,12}$/.test(v), "2–12 letters, numbers, hyphen or underscore, or leave blank"),
  description: optionalText(500),
  contactPerson: optionalText(150),
  contactNumber: optionalText(30),
  contactEmail: optionalEmail,
  isActive: z.boolean(),
});
export type ProvincialDepartmentInput = z.infer<typeof provincialDepartmentSchema>;
