"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { authorizeAction } from "@/lib/permissions";
import type { Permission } from "@/lib/permissions/keys";
import { writeAudit } from "@/lib/audit";
import { registerDocumentSchema, updateDocumentSchema, uploadRequestSchema, workflowSchema } from "@/lib/validations/document";
import { ATTACHMENT_BUCKET, ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES } from "@/lib/documents/constants";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

const uuid = z.string().uuid();
const blankToNull = (v: string | undefined) => (v && v.trim() !== "" ? v : null);

function refresh(docId?: string) {
  if (docId) revalidatePath(`/documents/${docId}`);
  revalidatePath("/document-routing");
  revalidatePath("/document-registry");
  revalidatePath("/paper-trail");
}

/** Confirms the signed-in user can actually see the document (RLS), before any privileged step. */
async function canSee(docId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("id").eq("id", docId).maybeSingle();
  return !!data;
}

export async function registerDocumentAction(input: unknown): Promise<ActionResult<{ id: string; trackingNumber: string }>> {
  const auth = await authorizeAction("documents.register");
  if (!auth.ok) return fail(auth.error);
  const parsed = registerDocumentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const { data, error } = await createAdminClient().rpc("register_document", {
    p_actor: auth.user.id, p_title: v.title, p_subject: v.subject, p_type_id: v.documentTypeId,
    p_reference: v.referenceNumber, p_direction: v.direction, p_sender: v.sender, p_recipient: v.recipient,
    p_origin: v.originatingDepartmentId, p_date_received: v.dateReceived, p_priority: v.priority,
    p_confidentiality: v.confidentiality, p_description: v.description, p_remarks: v.remarks, p_assign_to: null,
  });
  if (error) return fail(dbMessage(error));
  const res = data as { id: string; tracking_number: string };
  refresh();
  return ok(`Registered as ${res.tracking_number}. A QR code was generated.`, { id: res.id, trackingNumber: res.tracking_number });
}

export async function updateDocumentAction(docId: string, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("documents.edit");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const parsed = updateDocumentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;
  const { error } = await createAdminClient().rpc("update_document", {
    p_actor: auth.user.id, p_doc: docId, p_title: v.title, p_subject: v.subject, p_type_id: v.documentTypeId,
    p_reference: v.referenceNumber, p_sender: v.sender, p_recipient: v.recipient, p_priority: v.priority,
    p_confidentiality: v.confidentiality, p_description: v.description,
  });
  if (error) return fail(dbMessage(error));
  refresh(docId);
  return ok("Document updated.");
}

const WORKFLOW_PERMISSION: Record<string, Permission[]> = {
  forward: ["documents.forward"], receive: ["documents.receive"], reject_transfer: ["documents.receive"],
  assign: ["documents.assign"], status: ["documents.update_status"], request_approval: ["documents.update_status"],
  decide: ["documents.approve"], return: ["documents.return"], release: ["documents.release"],
  complete: ["documents.complete"], archive: ["documents.archive"],
  remark: ["documents.update_status", "documents.edit", "documents.assign", "documents.approve", "documents.receive"],
};

export async function workflowAction(docId: string, input: unknown): Promise<ActionResult> {
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const parsed = workflowSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const auth = await authorizeAction(...WORKFLOW_PERMISSION[v.action]);
  if (!auth.ok) return fail(auth.error);
  if (!(await canSee(docId))) return fail("You cannot access this document.");

  const admin = createAdminClient();
  const rpc = admin.rpc.bind(admin);
  const a = auth.user.id;
  const remarks = v.remarks ?? "";
  let result: { error: { code?: string; message: string } | null };
  let message: string;

  switch (v.action) {
    case "forward":
      result = await rpc("forward_document", { p_actor: a, p_doc: docId, p_to: v.toDepartmentId, p_remarks: remarks });
      message = "Document forwarded. The receiving department must confirm receipt."; break;
    case "receive":
      result = await rpc("receive_document", { p_actor: a, p_doc: docId, p_assign_to: blankToNull(v.assigneeId), p_remarks: remarks });
      message = "Document received. Your department now holds it."; break;
    case "reject_transfer":
      result = await rpc("reject_transfer", { p_actor: a, p_doc: docId, p_remarks: remarks });
      message = "Transfer rejected. The document stays with the sending department."; break;
    case "assign":
      result = await rpc("assign_document", { p_actor: a, p_doc: docId, p_assignee: v.assigneeId, p_remarks: remarks });
      message = "Document assigned."; break;
    case "status":
      result = await rpc("change_document_status", { p_actor: a, p_doc: docId, p_status: v.status, p_remarks: remarks });
      message = `Status set to ${v.status}.`; break;
    case "request_approval":
      result = await rpc("request_approval", { p_actor: a, p_doc: docId, p_approver: v.approverId, p_remarks: remarks });
      message = "Approval requested."; break;
    case "decide":
      result = await rpc("decide_approval", { p_actor: a, p_doc: docId, p_decision: v.decision, p_remarks: remarks });
      message = `Document ${v.decision}.`; break;
    case "return":
      result = await rpc("return_document", { p_actor: a, p_doc: docId, p_assign_to: blankToNull(v.assigneeId), p_remarks: remarks });
      message = "Document returned for correction."; break;
    case "release":
      result = await rpc("release_document", { p_actor: a, p_doc: docId, p_remarks: remarks });
      message = "Document released. It has left the active list."; break;
    case "complete":
      result = await rpc("complete_document", { p_actor: a, p_doc: docId, p_remarks: remarks });
      message = "Document completed. It has left the active list."; break;
    case "archive":
      result = await rpc("archive_document", { p_actor: a, p_doc: docId, p_remarks: remarks });
      message = "Document archived."; break;
    case "remark":
      result = await rpc("add_remark", { p_actor: a, p_doc: docId, p_remarks: remarks });
      message = "Remark added."; break;
  }
  if (result.error) return fail(dbMessage(result.error));
  refresh(docId);
  return ok(message);
}

export async function setPublicTrackingAction(docId: string, enabled: boolean): Promise<ActionResult> {
  const auth = await authorizeAction("documents.edit");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const { error } = await createAdminClient().rpc("set_public_tracking", { p_actor: auth.user.id, p_doc: docId, p_enabled: enabled });
  if (error) return fail(dbMessage(error));
  refresh(docId);
  return ok(enabled ? "Basic status is now publicly trackable." : "Public tracking turned off.");
}

// ---------------- attachments ----------------
const safeName = (n: string) => n.normalize("NFKD").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "_").slice(0, 120) || "file";

export async function createUploadUrlAction(docId: string, input: unknown): Promise<ActionResult<{ path: string; token: string }>> {
  const auth = await authorizeAction("attachments.upload");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const parsed = uploadRequestSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid file.");
  const { fileName, mimeType, size } = parsed.data;
  if (!(mimeType in ATTACHMENT_TYPES)) return fail("Only PDF, Word (DOC/DOCX) and image (PNG/JPG/WEBP) files are allowed.");
  if (size > ATTACHMENT_MAX_BYTES) return fail("Files must be 10 MB or smaller.");
  if (!(await canSee(docId))) return fail("You cannot access this document.");

  const path = `${docId}/${crypto.randomUUID()}-${safeName(fileName)}`;
  const { data, error } = await createAdminClient().storage.from(ATTACHMENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail("Could not start the upload. Check that the storage bucket exists (apply migration 7).");
  return ok("Ready to upload.", { path, token: data.token });
}

export async function confirmAttachmentAction(docId: string, path: string, fileName: string): Promise<ActionResult> {
  const auth = await authorizeAction("attachments.upload");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(docId).success || !path.startsWith(`${docId}/`) || path.includes("..")) return fail("Invalid attachment.");

  const admin = createAdminClient();
  // Trust the storage service's record of the object, never the browser's claim about it.
  const objectName = path.slice(docId.length + 1);
  const { data: found } = await admin.storage.from(ATTACHMENT_BUCKET).list(docId, { search: objectName, limit: 5 });
  const obj = (found ?? []).find((o) => o.name === objectName);
  const meta = obj?.metadata as { size?: number; mimetype?: string } | undefined;
  if (!obj || !meta?.size || !meta.mimetype) return fail("The upload did not complete. Please try again.");

  const { error } = await admin.rpc("record_attachment", {
    p_actor: auth.user.id, p_doc: docId, p_path: path, p_name: fileName, p_mime: meta.mimetype, p_size: meta.size,
  });
  if (error) {
    await admin.storage.from(ATTACHMENT_BUCKET).remove([path]); // do not leave an orphan file behind
    return fail(dbMessage(error));
  }
  refresh(docId);
  return ok("File attached.");
}

export async function getDownloadUrlAction(attachmentId: string): Promise<ActionResult<{ url: string }>> {
  const auth = await authorizeAction("attachments.download");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(attachmentId).success) return fail("Invalid attachment.");

  const supabase = await createClient(); // RLS: only attachments of documents the user may see
  const { data: att } = await supabase.from("document_attachments")
    .select("id, document_id, storage_path, file_name, deleted_at").eq("id", attachmentId).maybeSingle();
  const a = att as { document_id: string; storage_path: string; file_name: string; deleted_at: string | null } | null;
  if (!a || a.deleted_at) return fail("Attachment not found.");

  const { data, error } = await createAdminClient().storage.from(ATTACHMENT_BUCKET).createSignedUrl(a.storage_path, 60, { download: a.file_name });
  if (error || !data) return fail("Could not prepare the download.");
  await writeAudit({ userId: auth.user.id, action: "attachment.downloaded", module: "documents", recordId: a.document_id, details: { file: a.file_name } });
  return ok("Download ready.", { url: data.signedUrl });
}

export async function deleteAttachmentAction(attachmentId: string): Promise<ActionResult> {
  const auth = await authorizeAction("attachments.delete");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(attachmentId).success) return fail("Invalid attachment.");
  const { error } = await createAdminClient().rpc("delete_attachment", { p_actor: auth.user.id, p_attachment: attachmentId });
  if (error) return fail(dbMessage(error));
  revalidatePath("/documents", "layout");
  return ok("Attachment removed. The file is retained for the audit record.");
}

// ---------------- QR ----------------
/** Manual lookup by tracking number (for when a label will not scan). Logged as a 'manual' scan. */
export async function lookupTrackingAction(trackingNumber: string): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAction("qr.scan", "qr.generate");
  if (!auth.ok) return fail(auth.error);
  const tn = trackingNumber.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,10}-\d{4}-\d{4,10}$/.test(tn)) return fail("Enter a tracking number like BPMC-2026-000001.");
  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("id").eq("tracking_number", tn).maybeSingle();
  const doc = data as { id: string } | null;
  if (!doc) return fail("No document with that tracking number is available to you.");
  await createAdminClient().rpc("record_qr_scan", { p_actor: auth.user.id, p_doc: doc.id, p_source: "manual" });
  return ok("Opening document…", { id: doc.id });
}
