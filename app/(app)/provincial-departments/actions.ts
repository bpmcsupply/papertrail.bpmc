"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeAction } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { provincialDepartmentSchema } from "@/lib/validations/provincial";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

export async function saveProvincialDepartmentAction(id: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAction("provincial_departments.manage");
  if (!auth.ok) return fail(auth.error);
  if (id !== null && !z.string().uuid().safeParse(id).success) return fail("Invalid provincial department.");
  const parsed = provincialDepartmentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  // The SQL function re-verifies the permission, blocks renaming a department that papers already use, and the audit trigger records the change.
  const { data, error } = await createAdminClient().rpc("admin_save_provincial_department", {
    p_actor: auth.user.id, p_id: id, p_name: v.name, p_code: v.code, p_description: v.description,
    p_contact_person: v.contactPerson, p_contact_number: v.contactNumber, p_contact_email: v.contactEmail, p_is_active: v.isActive,
  });
  if (error) return fail(dbMessage(error));
  revalidatePath("/provincial-departments");
  return ok(id ? "Provincial department updated." : "Provincial department added.", { id: data as string });
}

/** "Delete" = archive: the entry is hidden from the dropdowns but kept, so old papers and the audit trail still make sense. Admin and Super Admin only. */
export async function archiveProvincialDepartmentAction(id: string, archive: boolean): Promise<ActionResult> {
  const auth = await authorizeAction("provincial_departments.manage");
  if (!auth.ok) return fail(auth.error);
  if (!isDocumentAdmin(auth.user.roleKey)) return fail("Only an Admin or Super Admin can delete or restore this.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid provincial department.");
  const admin = createAdminClient();
  const { data: row, error: e1 } = await admin.from("provincial_departments").select("name, code, description, contact_person, contact_number, contact_email").eq("id", id).maybeSingle();
  if (e1) return fail(dbMessage(e1));
  if (!row) return fail("Provincial department not found.");
  const r = row as { name: string; code: string | null; description: string | null; contact_person: string | null; contact_number: string | null; contact_email: string | null };
  const { error } = await admin.rpc("admin_save_provincial_department", {
    p_actor: auth.user.id, p_id: id, p_name: r.name, p_code: r.code, p_description: r.description,
    p_contact_person: r.contact_person, p_contact_number: r.contact_number, p_contact_email: r.contact_email, p_is_active: !archive,
  });
  if (error) return fail(dbMessage(error));
  revalidatePath("/provincial-departments");
  return ok(archive ? "Provincial department deleted (archived). It can be restored." : "Provincial department restored.");
}
