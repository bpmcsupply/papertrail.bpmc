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
};

type DepartmentLink = {
  is_primary: boolean;
  department: { id: string; name: string; code: string; is_active: boolean } | null;
};

/** Why a session could not be resolved. Mapped to a notice on /login. */
export type SessionFailure = "signed-out" | "lookup-failed" | "no-profile" | "no-role" | "inactive";

type Resolution = { user: SessionUser; failure: null } | { user: null; failure: SessionFailure };

/** Server-side diagnostics only: error code + message, never tokens, keys or user data. */
function logAuthFailure(step: string, error: { code?: string; message?: string } | null, userId?: string) {
  console.error(
    `[auth] ${step} failed` + (userId ? ` for user ${userId}` : "") + `: ${error?.code ?? "no-code"} ${error?.message ?? ""}`.trimEnd(),
  );
}

/**
 * Resolves the current user on the server from the verified JWT + database,
 * and says WHY it failed when it does, so a database/RLS/grant error is never
 * mistaken for "this account has no access".
 */
const resolveSession = cache(async (): Promise<Resolution> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, failure: "signed-out" };

  // 1. Own profile + role (RLS: profiles_select allows id = auth.uid()).
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, username, employee_id, position_title, avatar_path, is_active, " +
        "must_change_password, role:roles!profiles_role_id_fkey(key, name)",
    )
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    logAuthFailure("profile lookup", error, user.id);
    return { user: null, failure: "lookup-failed" };
  }
  if (!data) {
    // No error and no row: either the profile does not exist or RLS hid it.
    logAuthFailure("profile lookup returned no row", null, user.id);
    return { user: null, failure: "no-profile" };
  }
  const profile = data as unknown as ProfileRow;
  if (!profile.is_active) return { user: null, failure: "inactive" };
  if (!profile.role) {
    logAuthFailure("role lookup returned null (roles row hidden or role_id unset)", null, user.id);
    return { user: null, failure: "no-role" };
  }

  // 2. Effective permissions (SECURITY DEFINER rpc; super_admin => every key).
  const { data: perms, error: permsError } = await supabase.rpc("my_permissions");
  if (permsError) {
    logAuthFailure("my_permissions rpc", permsError, user.id);
    return { user: null, failure: "lookup-failed" };
  }
  const permissions = ((perms ?? []) as string[]) as Permission[];

  // 3. Departments are optional context: a failure here must not lock anyone out.
  const { data: links, error: linksError } = await supabase
    .from("user_departments")
    .select("is_primary, department:departments(id, name, code, is_active)")
    .eq("user_id", user.id);
  if (linksError) logAuthFailure("department lookup (non-fatal)", linksError, user.id);

  const departments = ((links ?? []) as unknown as DepartmentLink[])
    .filter((ud) => ud.department?.is_active)
    .map((ud) => ({
      id: ud.department!.id,
      name: ud.department!.name,
      code: ud.department!.code,
      isPrimary: ud.is_primary,
    }));

  return {
    failure: null,
    user: {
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
    },
  };
});

/** The authoritative current user, or null. Memoized per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => (await resolveSession()).user);

const REDIRECT_REASON: Record<SessionFailure, string> = {
  "signed-out": "no-access",
  "lookup-failed": "lookup-failed",
  "no-profile": "no-access",
  "no-role": "no-access",
  inactive: "inactive",
};

/** For pages/layouts: redirect to login when there is no valid active session. */
export async function requireUser(): Promise<SessionUser> {
  const result = await resolveSession();
  if (!result.user) redirect(`/auth/end-session?reason=${REDIRECT_REASON[result.failure]}`);
  return result.user;
}
