import { z } from "zod";
import { optionalText, optionalUuid } from "./common";
import { CONFIDENTIALITY, DIRECTIONS, PRIORITIES } from "@/lib/documents/constants";

const remarks = optionalText(1000);
const uuid = z.string().uuid();

export const registerDocumentSchema = z.object({
  title: z.string().trim().min(3, "Enter a title of at least 3 characters").max(300),
  subject: optionalText(500),
  documentTypeId: z.string().uuid("Choose a document category"),
  referenceNumber: optionalText(100),
  direction: z.enum(DIRECTIONS),
  sender: optionalText(200),
  recipient: optionalText(200),
  originatingDepartmentId: z.string().uuid("Choose the originating department"),
  dateReceived: z.string().datetime({ message: "Enter the date and time received" }),
  priority: z.enum(PRIORITIES),
  confidentiality: z.enum(CONFIDENTIALITY),
  description: optionalText(5000),
  remarks,
});
export type RegisterDocumentInput = z.infer<typeof registerDocumentSchema>;

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(3, "Enter a title of at least 3 characters").max(300),
  subject: optionalText(500),
  documentTypeId: uuid,
  referenceNumber: optionalText(100),
  sender: optionalText(200),
  recipient: optionalText(200),
  priority: z.enum(PRIORITIES),
  confidentiality: z.enum(CONFIDENTIALITY),
  description: optionalText(5000),
});
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;

export const workflowSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("forward"), toDepartmentId: uuid, remarks }),
  z.object({ action: z.literal("receive"), assigneeId: optionalUuid, remarks }),
  z.object({ action: z.literal("reject_transfer"), remarks: z.string().trim().min(3, "Give a reason").max(1000) }),
  z.object({ action: z.literal("assign"), assigneeId: uuid, remarks }),
  z.object({ action: z.literal("status"), status: z.enum(["Pending", "Under Review"]), remarks }),
  z.object({ action: z.literal("request_approval"), approverId: uuid, remarks }),
  z.object({ action: z.literal("decide"), decision: z.enum(["approved", "rejected", "returned"]), remarks }),
  z.object({ action: z.literal("return"), assigneeId: optionalUuid, remarks: z.string().trim().min(3, "Explain what needs correcting").max(1000) }),
  z.object({ action: z.literal("release"), remarks }),
  z.object({ action: z.literal("complete"), remarks }),
  z.object({ action: z.literal("archive"), remarks }),
  z.object({ action: z.literal("remark"), remarks: z.string().trim().min(1, "Enter a remark").max(1000) }),
]);
export type WorkflowInput = z.infer<typeof workflowSchema>;

export const uploadRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().max(120),
  size: z.number().int().positive(),
});
