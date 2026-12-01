import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SessionUser } from "@/types";

/**
 * Friendly pre-check mirroring the database rule (the SQL admin functions are the
 * authority): Super Administrators manage anyone; everyone else may manage only
 * non-administrator users who belong to a department they manage.
 */
export async function actorCanManageUser(actor: SessionUser, targetId: string): Promise<boolean> {
  if (actor.isSuperAdmin) return true;
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("id, role:roles!profiles_role_id_fkey(key), user_departments!user_departments_user_id_fkey(department_id)")
    .eq("id", targetId)
    .maybeSingle();
  if (!data) return false;
  const t = data as unknown as { role: { key: string } | null; user_departments: { department_id: string }[] };
  if (t.role && ["super_admin", "admin"].includes(t.role.key)) return false;
  for (const ud of t.user_departments ?? []) {
    const { data: manages } = await admin.rpc("manages_department", { uid: actor.id, dept: ud.department_id });
    if (manages === true) return true;
  }
  return false;
}
