"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeAction } from "@/lib/permissions";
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
