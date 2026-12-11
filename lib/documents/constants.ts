export const STATUSES = ["Received","Registered","Pending","Under Review","Forwarded","For Approval","Approved","Rejected","Returned","Released","Completed","Archived","DONE"] as const;
export const PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;
export const CONFIDENTIALITY = ["Public", "Internal", "Confidential", "Restricted"] as const;
export const DIRECTIONS = ["incoming", "outgoing", "internal"] as const;
export const TERMINAL = ["Completed", "Released", "Rejected", "Archived"] as const;
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_BUCKET = "document-attachments";
export const ATTACHMENT_TYPES: Record<string, string> = {
  "application/pdf": "PDF", "application/msword": "Word", "image/png": "Image", "image/jpeg": "Image", "image/webp": "Image",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
};

export type Status = (typeof STATUSES)[number];
export const isTerminal = (s: string) => (TERMINAL as readonly string[]).includes(s);

export const ACTION_LABELS: Record<string, string> = {
  registered: "Registered", received: "Received", forwarded: "Forwarded", assigned: "Assigned", reassigned: "Reassigned",
  status_changed: "Status changed", approval_requested: "Approval requested", approved: "Approved", rejected: "Rejected",
  returned: "Returned", released: "Released", completed: "Completed", archived: "Archived", edited: "Edited",
  remarks_added: "Remark added", attachment_added: "Attachment added", attachment_removed: "Attachment removed",
  transfer_accepted: "Transfer accepted", transfer_rejected: "Transfer rejected", qr_generated: "QR code generated",
  marked_done: "Marked DONE", deleted: "Deleted by administrator", restored: "Restored by administrator",
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
