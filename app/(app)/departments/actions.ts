"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeAction } from "@/lib/permissions";
import { isDocumentAdmin } from "@/lib/permissions/roles";
import { departmentSchema } from "@/lib/validations/department";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";

export async function saveDepartmentAction(id: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAction("departments.manage");
  if (!auth.ok) return fail(auth.error);
  if (id !== null && !z.string().uuid().safeParse(id).success) return fail("Invalid department.");

  const parsed = departmentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  // The SQL function re-verifies the actor's permission, validates the head,
  // blocks deactivation while documents are held, and attributes the audit entry.
  const { data, error } = await createAdminClient().rpc("admin_save_department", {
    p_actor: auth.user.id,
    p_id: id,
    p_name: v.name,
    p_code: v.code,
    p_description: v.description,
    p_head_id: v.headId || null,
    p_contact_email: v.contactEmail,
    p_contact_number: v.contactNumber,
    p_is_active: v.isActive,
  });
  if (error) return fail(dbMessage(error));

  revalidatePath("/departments");
  return ok(id ? "Department updated." : "Department created.", { id: data as string });
}

export async function setDepartmentMemberAction(deptId: string, userId: string, add: boolean): Promise<ActionResult> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return fail(auth.error);
  if (!z.string().uuid().safeParse(deptId).success || !z.string().uuid().safeParse(userId).success) return fail("Invalid request.");

  const { error } = await createAdminClient().rpc("admin_assign_department_member", {
    p_actor: auth.user.id, p_dept: deptId, p_user: userId, p_add: add,
  });
  if (error) return fail(dbMessage(error));

  revalidatePath(`/departments/${deptId}`);
  return ok(add ? "Member added to the department." : "Member removed from the department.");
}

/** "Delete" = archive: hidden from new work but kept with its history. Blocked by the database while the department still holds open papers. Admin and Super Admin only. */
export async function archiveDepartmentAction(id: string, archive: boolean): Promise<ActionResult> {
  const auth = await authorizeAction("departments.manage");
  if (!auth.ok) return fail(auth.error);
  if (!isDocumentAdmin(auth.user.roleKey)) return fail("Only an Admin or Super Admin can delete or restore this.");
  if (!z.string().uuid().safeParse(id).success) return fail("Invalid department.");
  const admin = createAdminClient();
  const { data: row, error: e1 } = await admin.from("departments").select("name, code, description, head_id, contact_email, contact_number").eq("id", id).maybeSingle();
  if (e1) return fail(dbMessage(e1));
  if (!row) return fail("Department not found.");
  const r = row as { name: string; code: string; description: string | null; head_id: string | null; contact_email: string | null; contact_number: string | null };
  const { error } = await admin.rpc("admin_save_department", {
    p_actor: auth.user.id, p_id: id, p_name: r.name, p_code: r.code, p_description: r.description,
    p_head_id: r.head_id, p_contact_email: r.contact_email, p_contact_number: r.contact_number, p_is_active: !archive,
  });
  if (error) return fail(dbMessage(error));
  revalidatePath("/departments");
  revalidatePath(`/departments/${id}`);
  return ok(archive ? "Department deleted (archived). It can be restored." : "Department restored.");
}
