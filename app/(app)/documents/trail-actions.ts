"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { authorizeAction } from "@/lib/permissions";
import type { Permission } from "@/lib/permissions/keys";
import { closeSchema, forwardSchema, issueSchema, registerTrailSchema, resolveSchema, returnedSchema, statusSchema, updateTrailSchema } from "@/lib/validations/trail";
import { resolveOffice } from "@/lib/documents/offices";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

// Anyone who keeps the paper trail: registers, edits, forwards or updates documents. There is no
// assignment / approval step; the database additionally requires that the user can SEE the document.
const RECORD_KEEPING: Permission[] = ["documents.register", "documents.edit", "documents.forward", "documents.update_status"];
const uuid = z.string().uuid();
const moveSchema = z.object({
  office: z.string().trim().min(1, "Choose the Provincial department it was passed on to.").max(200),
  contact: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(1000).optional(),
});
const nullIfBlank = (v: string | undefined) => (v && v.trim() !== "" ? v.trim() : null);

function refresh(docId?: string) {
  if (docId) revalidatePath(`/documents/${docId}`);
  for (const p of ["/paper-trail", "/document-registry", "/document-routing", "/accountability", "/incoming-documents", "/outgoing-documents"]) revalidatePath(p);
}

async function canSee(docId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("id").eq("id", docId).maybeSingle();
  return !!data;
}

/** Common front door: validate id, authorize, and confirm the document is visible to this user (RLS). */
async function gate(docId: string) {
  if (!uuid.safeParse(docId).success) return { ok: false as const, error: "Invalid document." };
  const auth = await authorizeAction(...RECORD_KEEPING);
  if (!auth.ok) return auth;
  if (!(await canSee(docId))) return { ok: false as const, error: "You cannot access this document." };
  return auth;
}

export async function registerTrailDocumentAction(input: unknown): Promise<ActionResult<{ id: string; trackingNumber: string }>> {
  const auth = await authorizeAction("documents.register");
  if (!auth.ok) return fail(auth.error);
  const parsed = registerTrailSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;
  let office: string | null = null;
  if (v.forwardNow) {
    const r = await resolveOffice(await createClient(), v.office);
    if (!r.ok) return fail(r.error);
    office = r.name;
  }

  const { data, error } = await createAdminClient().rpc("register_provincial_document", {
    p_actor: auth.user.id, p_title: v.title, p_reference: nullIfBlank(v.referenceNumber), p_description: nullIfBlank(v.description),
    p_type_id: nullIfBlank(v.documentTypeId), p_origin: v.originatingDepartmentId, p_date_received: v.dateReceived,
    p_priority: v.priority, p_confidentiality: v.confidentiality, p_office: office,
    p_contact: v.forwardNow ? nullIfBlank(v.contact) : null, p_date_forwarded: v.forwardNow ? nullIfBlank(v.dateForwarded) : null,
    p_remarks: nullIfBlank(v.remarks),
  });
  if (error) return fail(dbMessage(error));
  const res = data as { id: string; tracking_number: string };
  refresh();
  return ok(v.forwardNow ? `Recorded and forwarded as ${res.tracking_number}.` : `Recorded as ${res.tracking_number}. It has not been forwarded yet.`, { id: res.id, trackingNumber: res.tracking_number });
}

export async function forwardToProvinceAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = forwardSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const sb = await createClient();
  const { data: cur } = await sb.from("documents").select("recipient").eq("id", docId).maybeSingle();
  const r = await resolveOffice(sb, p.data.office, (cur as { recipient: string | null } | null)?.recipient);
  if (!r.ok) return fail(r.error);
  const { error } = await createAdminClient().rpc("forward_to_province", {
    p_actor: g.user.id, p_doc: docId, p_office: r.name, p_contact: nullIfBlank(p.data.contact), p_date_forwarded: p.data.dateForwarded, p_remarks: nullIfBlank(p.data.remarks),
  });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Forwarded to the Provincial Government.");
}

export async function markReturnedAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = returnedSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const { error } = await createAdminClient().rpc("mark_returned", { p_actor: g.user.id, p_doc: docId, p_date_returned: p.data.dateReturned, p_remarks: nullIfBlank(p.data.remarks) });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Recorded as returned to the hospital.");
}

export async function updateTrailStatusAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = statusSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const { error } = await createAdminClient().rpc("update_trail_status", { p_actor: g.user.id, p_doc: docId, p_status: p.data.status, p_remarks: nullIfBlank(p.data.remarks) });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Status updated.");
}

/** The paper moves from one Provincial department to another; it stays with the Provincial Government and the waiting clock keeps running. */
export async function moveWithinProvinceAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = moveSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const sb = await createClient();
  const { data: cur } = await sb.from("documents").select("recipient").eq("id", docId).maybeSingle();
  const r = await resolveOffice(sb, p.data.office, (cur as { recipient: string | null } | null)?.recipient);
  if (!r.ok) return fail(r.error);
  const { error } = await createAdminClient().rpc("move_within_province", { p_actor: g.user.id, p_doc: docId, p_office: r.name, p_contact: nullIfBlank(p.data.contact), p_remarks: nullIfBlank(p.data.remarks) });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Recorded: the paper was passed on to another Provincial department.");
}

export async function closeTrailAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = closeSchema.safeParse(input); if (!p.success) return fail("Check the form.");
  const { error } = await createAdminClient().rpc("close_trail_document", { p_actor: g.user.id, p_doc: docId, p_remarks: nullIfBlank(p.data.remarks) });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Document closed.");
}

export async function logIssueAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = issueSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const { error } = await createAdminClient().rpc("log_issue", { p_actor: g.user.id, p_doc: docId, p_type: p.data.issueType, p_description: p.data.description, p_follow_up: nullIfBlank(p.data.followUpDate) });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Problem recorded.");
}

export async function resolveIssueAction(docId: string, issueId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  if (!uuid.safeParse(issueId).success) return fail("Invalid problem.");
  const p = resolveSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const { error } = await createAdminClient().rpc("resolve_issue", { p_actor: g.user.id, p_issue: issueId, p_resolution: p.data.resolution });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Problem marked as resolved.");
}

export async function updateTrailDetailsAction(docId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(docId); if (!g.ok) return fail(g.error);
  const p = updateTrailSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the form.");
  const v = p.data;
  let office: string | null = null;
  if (nullIfBlank(v.office)) {
    const sb = await createClient();
    const { data: cur } = await sb.from("documents").select("recipient").eq("id", docId).maybeSingle();
    const r = await resolveOffice(sb, v.office, (cur as { recipient: string | null } | null)?.recipient);
    if (!r.ok) return fail(r.error);
    office = r.name;
  }
  const { error } = await createAdminClient().rpc("update_trail_details", {
    p_actor: g.user.id, p_doc: docId, p_title: v.title, p_reference: nullIfBlank(v.referenceNumber), p_description: nullIfBlank(v.description),
    p_type_id: nullIfBlank(v.documentTypeId), p_office: office, p_contact: nullIfBlank(v.contact),
    p_date_forwarded: nullIfBlank(v.dateForwarded), p_date_returned: nullIfBlank(v.dateReturned), p_priority: v.priority, p_confidentiality: v.confidentiality,
  });
  if (error) return fail(dbMessage(error));
  refresh(docId); return ok("Details updated.");
}
