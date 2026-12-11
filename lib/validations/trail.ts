import { z } from "zod";
import { optionalText } from "./common";
import { CONFIDENTIALITY, PRIORITIES } from "@/lib/documents/constants";
import { ISSUE_TYPES } from "@/lib/documents/trail";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date");
const optionalDate = z.union([z.literal(""), date]);

export const registerTrailBase = z.object({
  title: z.string().trim().min(3, "Enter the document title or a short description").max(300),
  referenceNumber: optionalText(100),
  description: optionalText(5000),
  documentTypeId: uuid.or(z.literal("")),
  originatingDepartmentId: uuid,
  dateReceived: z.string().datetime({ message: "Enter the date and time received" }),
  priority: z.enum(PRIORITIES),
  confidentiality: z.enum(CONFIDENTIALITY),
  forwardNow: z.boolean(),
  office: optionalText(200),
  contact: optionalText(200),
  dateForwarded: optionalDate,
  remarks: optionalText(1000),
});
export const refineRegister = (v: z.infer<typeof registerTrailBase>, ctx: z.RefinementCtx) => {
  if (v.forwardNow && v.office.trim() === "") ctx.addIssue({ code: "custom", path: ["office"], message: "Enter the Provincial Government office" });
  if (v.forwardNow && v.dateForwarded === "") ctx.addIssue({ code: "custom", path: ["dateForwarded"], message: "Enter the date forwarded" });
};
export const registerTrailSchema = registerTrailBase.superRefine(refineRegister);
export type RegisterTrailInput = z.infer<typeof registerTrailSchema>;

export const forwardSchema = z.object({
  office: z.string().trim().min(2, "Enter the Provincial Government office").max(200),
  contact: optionalText(200),
  dateForwarded: date,
  remarks: optionalText(1000),
});
export const returnedSchema = z.object({ dateReturned: date, remarks: optionalText(1000) });
export const statusSchema = z.object({ status: z.enum(["Under Review", "Pending"]), remarks: optionalText(1000) });
export const closeSchema = z.object({ remarks: optionalText(1000) });
export const issueSchema = z.object({
  issueType: z.enum(ISSUE_TYPES),
  description: z.string().trim().min(3, "Describe the problem").max(2000),
  followUpDate: optionalDate,
});
export const resolveSchema = z.object({ resolution: z.string().trim().min(3, "Say how it was resolved").max(2000) });

export const updateTrailSchema = z.object({
  title: z.string().trim().min(3, "Enter the document title").max(300),
  referenceNumber: optionalText(100),
  description: optionalText(5000),
  documentTypeId: uuid.or(z.literal("")),
  office: optionalText(200),
  contact: optionalText(200),
  dateForwarded: optionalDate,
  dateReturned: optionalDate,
  priority: z.enum(PRIORITIES),
  confidentiality: z.enum(CONFIDENTIALITY),
}).superRefine((v, ctx) => {
  if (v.dateReturned && !v.dateForwarded) ctx.addIssue({ code: "custom", path: ["dateReturned"], message: "Enter the date forwarded first" });
  if (v.dateForwarded && v.dateReturned && v.dateReturned < v.dateForwarded) ctx.addIssue({ code: "custom", path: ["dateReturned"], message: "Cannot be before the date forwarded" });
  if (v.dateForwarded && v.office.trim() === "") ctx.addIssue({ code: "custom", path: ["office"], message: "Enter the Provincial Government office" });
});
export type UpdateTrailInput = z.infer<typeof updateTrailSchema>;
