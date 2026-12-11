"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAnonClient, resetRedirectUrl } from "@/lib/supabase/anon";
import { authorizeAction } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { actorCanManageUser } from "@/lib/users/scope";
import { createUserSchema, updateUserSchema } from "@/lib/validations/user";
import { PERMISSIONS } from "@/lib/permissions/keys";
import { dbMessage, fail, ok, type ActionResult } from "@/lib/actions/result";
import type { SessionUser } from "@/types";

const uuid = z.string().uuid();
const ADMIN_ROLES = ["super_admin", "admin"];

async function roleKeyOf(roleId: string): Promise<string | null> {
  const { data } = await createAdminClient().from("roles").select("key").eq("id", roleId).maybeSingle();
  return (data as { key: string } | null)?.key ?? null;
}

/** Friendly pre-checks. The SQL functions repeat them and are the real authority. */
function checkRoleAndDepartments(actor: SessionUser, roleKey: string, departmentIds: string[]): string | null {
  if (!actor.isSuperAdmin && ADMIN_ROLES.includes(roleKey)) return "Only a Super Administrator can assign that role.";
  if (roleKey !== "super_admin" && departmentIds.length === 0) return "Assign at least one department so the user can see documents.";
  if (!actor.isSuperAdmin) {
    const mine = new Set(actor.departments.map((d) => d.id));
    if (departmentIds.some((id) => !mine.has(id))) return "You can only assign departments that you belong to.";
  }
  return null;
}

export async function createUserAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return fail(auth.error);
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const roleKey = await roleKeyOf(v.roleId);
  if (!roleKey) return fail("Choose a valid role.");
  const problem = checkRoleAndDepartments(auth.user, roleKey, v.departmentIds);
  if (problem) return fail(problem);

  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: v.email, password: v.password, email_confirm: true, user_metadata: { full_name: v.fullName },
  });
  if (createError || !created.user) {
    const exists = /already|registered|exists/i.test(createError?.message ?? "");
    return fail(exists ? "An account with that email already exists." : "The account could not be created. Check the password meets the project's password policy.");
  }
  const newId = created.user.id;

  const rollback = async (message: string): Promise<ActionResult<{ id: string }>> => {
    await admin.auth.admin.deleteUser(newId);
    return fail(message);
  };

  const primary = v.primaryDepartmentId || v.departmentIds[0] || null;
  const dept = await admin.rpc("admin_set_user_departments", {
    p_actor: auth.user.id, p_user: newId, p_departments: v.departmentIds, p_primary: primary,
  });
  if (dept.error) return rollback(dbMessage(dept.error));

  const prof = await admin.rpc("admin_update_profile", {
    p_actor: auth.user.id, p_user: newId, p_full_name: v.fullName, p_username: v.username,
    p_employee_id: v.employeeId, p_position_title: v.positionTitle, p_contact_number: v.contactNumber,
    p_role_id: v.roleId, p_is_active: v.isActive, p_must_change_password: true,
  });
  if (prof.error) return rollback(dbMessage(prof.error));

  await writeAudit({
    userId: auth.user.id, action: "user.created", module: "users", recordId: newId,
    next: { email: v.email, full_name: v.fullName, role: roleKey, departments: v.departmentIds, active: v.isActive },
  });
  revalidatePath("/users");
  return ok("User account created.", { id: newId });
}

export async function updateUserAction(userId: string, input: unknown): Promise<ActionResult> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(userId).success) return fail("Invalid user.");
  if (!(await actorCanManageUser(auth.user, userId))) return fail("You cannot manage that user.");

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const v = parsed.data;

  const roleKey = await roleKeyOf(v.roleId);
  if (!roleKey) return fail("Choose a valid role.");
  // locked (unmanaged) departments stay in the list, so only non-super scope is checked in SQL
  if (!auth.user.isSuperAdmin && ADMIN_ROLES.includes(roleKey)) return fail("Only a Super Administrator can assign that role.");
  if (roleKey !== "super_admin" && v.departmentIds.length === 0) return fail("Assign at least one department so the user can see documents.");

  const admin = createAdminClient();
  const prof = await admin.rpc("admin_update_profile", {
    p_actor: auth.user.id, p_user: userId, p_full_name: v.fullName, p_username: v.username,
    p_employee_id: v.employeeId, p_position_title: v.positionTitle, p_contact_number: v.contactNumber,
    p_role_id: v.roleId, p_is_active: v.isActive, p_must_change_password: null,
  });
  if (prof.error) return fail(dbMessage(prof.error));

  const dept = await admin.rpc("admin_set_user_departments", {
    p_actor: auth.user.id, p_user: userId, p_departments: v.departmentIds,
    p_primary: v.primaryDepartmentId || v.departmentIds[0] || null,
  });
  if (dept.error) return fail(`Details were saved, but departments were not: ${dbMessage(dept.error)}`);

  revalidatePath("/users");
  revalidatePath(`/users/${userId}`);
  return ok("User updated.");
}

export async function setUserActiveAction(userId: string, active: boolean): Promise<ActionResult> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(userId).success) return fail("Invalid user.");
  if (!active && userId === auth.user.id) return fail("You cannot deactivate your own account.");
  if (!(await actorCanManageUser(auth.user, userId))) return fail("You cannot manage that user.");

  const admin = createAdminClient();
  // Reactivation: lift the auth-level block first. Deactivation: set the flag first.
  if (active) await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });

  const { error } = await admin.rpc("admin_set_user_active", { p_actor: auth.user.id, p_user: userId, p_active: active });
  if (error) return fail(dbMessage(error));

  if (!active) {
    const ban = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (ban.error) console.error("[users] ban failed (profile is already inactive):", ban.error.message);
  }
  revalidatePath("/users");
  revalidatePath(`/users/${userId}`);
  return ok(active ? "Account activated." : "Account deactivated. The user can no longer sign in.");
}

export async function sendPasswordResetAction(userId: string): Promise<ActionResult> {
  const auth = await authorizeAction("users.reset_password");
  if (!auth.ok) return fail(auth.error);
  if (!uuid.safeParse(userId).success) return fail("Invalid user.");
  if (!(await actorCanManageUser(auth.user, userId))) return fail("You cannot manage that user.");

  const admin = createAdminClient();
  const { data } = await admin.from("profiles").select("email, is_active").eq("id", userId).maybeSingle();
  const target = data as { email: string; is_active: boolean } | null;
  if (!target) return fail("User not found.");

  const { error } = await createAnonClient().auth.resetPasswordForEmail(target.email, { redirectTo: await resetRedirectUrl() });
  if (error) return fail("The reset email could not be sent. Check the project's email (SMTP) settings and rate limits.");

  await writeAudit({ userId: auth.user.id, action: "user.password_reset_sent", module: "users", recordId: userId, details: { email: target.email } });
  return ok(`Password reset link sent to ${target.email}.`);
}

export async function saveOverridesAction(userId: string, grants: string[], revokes: string[]): Promise<ActionResult> {
  const auth = await authorizeAction("permissions.manage");
  if (!auth.ok) return fail(auth.error);
  if (!auth.user.isSuperAdmin) return fail("Only a Super Administrator can change individual permissions.");
  if (!uuid.safeParse(userId).success) return fail("Invalid user.");
  const known = new Set<string>(PERMISSIONS);
  if ([...grants, ...revokes].some((k) => !known.has(k))) return fail("Unknown permission.");

  const { error } = await createAdminClient().rpc("admin_set_user_overrides", {
    p_actor: auth.user.id, p_user: userId, p_grants: grants, p_revokes: revokes,
  });
  if (error) return fail(dbMessage(error));
  revalidatePath(`/users/${userId}`);
  return ok("Individual permissions saved.");
}

