import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export type DeptInfo = { id: string; name: string; code: string; is_active: boolean };

export async function loadDepartments(supabase: SupabaseClient): Promise<Map<string, DeptInfo>> {
  const { data } = await supabase.from("departments").select("id, name, code, is_active");
  return new Map(((data ?? []) as DeptInfo[]).map((d) => [d.id, d]));
}

export async function loadTypes(supabase: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await supabase.from("document_types").select("id, name");
  return new Map(((data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
}

/** Names of people the viewer may legitimately see (the user_directory view enforces this in SQL). */
export async function loadNames(supabase: SupabaseClient, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return new Map();
  const { data } = await supabase.from("user_directory").select("id, full_name").in("id", unique);
  return new Map(((data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
}

/**
 * Active members of one department, for assignment pickers. Uses the service role, so callers MUST
 * have verified on the server that the signed-in user belongs to (or administers) that department.
 */
export async function loadDeptMembers(deptId: string): Promise<{ id: string; name: string }[]> {
  const admin = createAdminClient();
  const { data: links } = await admin.from("user_departments").select("user_id").eq("department_id", deptId);
  const ids = ((links ?? []) as { user_id: string }[]).map((l) => l.user_id);
  if (ids.length === 0) return [];
  const { data } = await admin.from("profiles").select("id, full_name").in("id", ids).eq("is_active", true).order("full_name");
  return ((data ?? []) as { id: string; full_name: string }[]).map((p) => ({ id: p.id, name: p.full_name }));
}

export async function filterApprovers(members: { id: string; name: string }[]): Promise<{ id: string; name: string }[]> {
  const admin = createAdminClient();
  const checks = await Promise.all(members.map(async (m) => {
    const { data } = await admin.rpc("has_permission", { uid: m.id, perm: "documents.approve" });
    return data === true ? m : null;
  }));
  return checks.filter((m): m is { id: string; name: string } => m !== null);
}
