"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { authorizeAction } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

const uuid = z.string().uuid();
const remarksSchema = z.object({ remarks: z.string().trim().max(1000) });
const reasonSchema = z.object({ reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(1000) });

function refresh(docId: string) {
  for (const p of ["/paper-trail", "/document-registry", "/document-routing", "/accountability", "/incoming-documents", "/outgoing-documents", "/dashboard", "/deleted-papers", "/aging-monitor"]) revalidatePath(p);
  revalidatePath(`/documents/${docId}`);
}

/**
 * Mark a document DONE. The signed-in user does it deliberately (the UI asks for confirmation first); nothing
 * ever sets DONE automatically. The database re-checks the permission and that the user can see the document,
 * and records who, which department, when, the previous status and the remarks, in one transaction.
 */
export async function markDoneAction(docId: string, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("documents.mark_done");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const p = remarksSchema.safeParse(input);
  if (!p.success) return fail("The remarks are too long.");

  const supabase = await createClient(); // RLS: the user must be able to see the document
  const { data } = await supabase.from("documents").select("id").eq("id", docId).maybeSingle();
  if (!data) return fail("You cannot access this document.");

  const { error } = await createAdminClient().rpc("mark_document_done", { p_actor: auth.user.id, p_doc: docId, p_remarks: p.data.remarks || null });
  if (error) return fail(dbMessage(error));
  refresh(docId);
  return ok("The document was marked DONE and recorded in the Paper Trail.");
}

/** Administrator / Super Administrator only. Checked here AND inside the database function. Soft delete. */
export async function deleteDocumentAction(docId: string, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return fail(auth.error);
  if (!isDocumentAdmin(auth.user.roleKey)) return fail("Only an Administrator or Super Administrator can delete a paper.");
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const p = reasonSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Give a reason.");

  const { error } = await createAdminClient().rpc("delete_document", { p_actor: auth.user.id, p_doc: docId, p_reason: p.data.reason });
  if (error) return fail(dbMessage(error));
  refresh(docId);
  return ok("The paper was removed from active records. Its history is preserved.");
}

export async function restoreDocumentAction(docId: string, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return fail(auth.error);
  if (!isDocumentAdmin(auth.user.roleKey)) return fail("Only an Administrator or Super Administrator can restore a paper.");
  if (!uuid.safeParse(docId).success) return fail("Invalid document.");
  const p = reasonSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Give a reason.");

  const { error } = await createAdminClient().rpc("restore_document", { p_actor: auth.user.id, p_doc: docId, p_reason: p.data.reason });
  if (error) return fail(dbMessage(error));
  refresh(docId);
  return ok("The paper was restored to active records.");
}
