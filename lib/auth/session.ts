import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Permission } from "@/lib/permissions/keys";
import type { SessionUser } from "@/types";

type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  username: string | null;
  employee_id: string | null;
  position_title: string | null;
  avatar_path: string | null;
  is_active: boolean;
  must_change_password: boolean;
  role: { key: string; name: string } | null;
  user_departments: {
    is_primary: boolean;
    department: { id: string; name: string; code: string; is_active: boolean } | null;
  }[];
};

/**
 * The authoritative current user, resolved on the server from the verified
 * JWT + database. Returns null when signed out, when the profile is missing,
 * inactive, or has no role. Memoized per request.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, username, employee_id, position_title, avatar_path, is_active, " +
        "must_change_password, role:roles!profiles_role_id_fkey(key, name), " +
        "user_departments!user_departments_user_id_fkey(is_primary, department:departments(id, name, code, is_active))",
    )
    .eq("id", user.id)
    .maybeSingle();

  if (error || !data) return null;
  const profile = data as unknown as ProfileRow;
  if (!profile.is_active || !profile.role) return null;

  const { data: perms } = await supabase.rpc("my_permissions");
  const permissions = ((perms ?? []) as string[]) as Permission[];

  const departments = (profile.user_departments ?? [])
    .filter((ud) => ud.department?.is_active)
    .map((ud) => ({
      id: ud.department!.id,
      name: ud.department!.name,
      code: ud.department!.code,
      isPrimary: ud.is_primary,
    }));

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    username: profile.username,
    employeeId: profile.employee_id,
    positionTitle: profile.position_title,
    avatarPath: profile.avatar_path,
    roleKey: profile.role.key,
    roleName: profile.role.name,
    isSuperAdmin: profile.role.key === "super_admin",
    mustChangePassword: profile.must_change_password,
    departments,
    primaryDepartment: departments.find((d) => d.isPrimary) ?? departments[0] ?? null,
    permissions,
  };
});

/** For pages/layouts: redirect to login when there is no valid active session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/auth/end-session?reason=no-access");
  return user;
}
