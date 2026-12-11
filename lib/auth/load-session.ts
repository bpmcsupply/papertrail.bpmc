import type { SupabaseClient } from "@supabase/supabase-js";
import type { Permission } from "@/lib/permissions/keys";
import type { SessionUser } from "@/types";

/** Why a session could not be established. "error" means the system, not the user, is at fault. */
export type SessionState =
  | { status: "ok"; user: SessionUser }
  | { status: "anonymous" }
  | { status: "no_profile" }
  | { status: "inactive" }
  | { status: "no_role" }
  | { status: "error"; code: string; message: string };

type ProfileRow = {
  id: string; email: string; full_name: string; username: string | null; employee_id: string | null;
  position_title: string | null; avatar_path: string | null; is_active: boolean; must_change_password: boolean;
  role: { key: string; name: string } | null;
  user_departments: { is_primary: boolean; department: { id: string; name: string; code: string; is_active: boolean } | null }[];
};

const PROFILE_SELECT =
  "id, email, full_name, username, employee_id, position_title, avatar_path, is_active, " +
  "must_change_password, role:roles!profiles_role_id_fkey(key, name), " +
  "user_departments!user_departments_user_id_fkey(is_primary, department:departments(id, name, code, is_active))";

/**
 * Resolves the signed-in user using the given (RLS-scoped) client. A database or schema
 * problem is reported as status "error" — it is never confused with "this user has no access".
 */
export async function loadSession(supabase: SupabaseClient): Promise<SessionState> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { status: "anonymous" };

  const { data, error } = await supabase.from("profiles").select(PROFILE_SELECT).eq("id", auth.user.id).maybeSingle();
  if (error) {
    console.error(`[session] profile lookup failed: code=${error.code} message=${error.message} hint=${error.hint ?? "-"}`);
    return { status: "error", code: error.code || "unknown", message: error.message };
  }
  if (!data) return { status: "no_profile" };

  const p = data as unknown as ProfileRow;
  if (!p.is_active) return { status: "inactive" };
  if (!p.role) return { status: "no_role" };

  const { data: perms, error: permError } = await supabase.rpc("my_permissions");
  if (permError) {
    console.error(`[session] my_permissions failed: code=${permError.code} message=${permError.message}`);
    return { status: "error", code: permError.code || "unknown", message: permError.message };
  }

  const departments = (p.user_departments ?? [])
    .filter((ud) => ud.department?.is_active)
    .map((ud) => ({ id: ud.department!.id, name: ud.department!.name, code: ud.department!.code, isPrimary: ud.is_primary }));

  return {
    status: "ok",
    user: {
      id: p.id, email: p.email, fullName: p.full_name, username: p.username, employeeId: p.employee_id,
      positionTitle: p.position_title, avatarPath: p.avatar_path, roleKey: p.role.key, roleName: p.role.name,
      isSuperAdmin: p.role.key === "super_admin", mustChangePassword: p.must_change_password,
      departments, primaryDepartment: departments.find((d) => d.isPrimary) ?? departments[0] ?? null,
      permissions: ((perms ?? []) as string[]) as Permission[],
    },
  };
}
