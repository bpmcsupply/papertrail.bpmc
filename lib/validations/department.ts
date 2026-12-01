import { z } from "zod";
import { optionalEmail, optionalText, optionalUuid } from "./common";

export const departmentSchema = z.object({
  name: z.string().trim().min(2, "Enter the department name").max(100),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,12}$/, "2–12 letters, numbers, hyphen or underscore"),
  description: optionalText(500),
  headId: optionalUuid,
  contactEmail: optionalEmail,
  contactNumber: optionalText(30),
  isActive: z.boolean(),
});
export type DepartmentInput = z.infer<typeof departmentSchema>;
