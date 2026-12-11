import type { SupabaseClient } from "@supabase/supabase-js";

/** Active Provincial Government departments for the dropdowns (RLS: any active user may read the names). */
export async function loadOfficeNames(sb: SupabaseClient): Promise<string[]> {
  const { data } = await sb.from("provincial_departments").select("name").eq("is_active", true).order("name").limit(1000);
  return ((data ?? []) as { name: string }[]).map((r) => r.name);
}

/** Options for a form: the active list, plus the paper's current value if it is no longer in the list (so editing never silently blanks it). */
export function withCurrent(names: string[], current?: string | null): string[] {
  const c = (current ?? "").trim();
  if (!c || names.some((n) => n.toLowerCase() === c.toLowerCase())) return names;
  return [c, ...names];
}

/**
 * Server-side rule behind the dropdown (the browser can be bypassed): the office must be an ACTIVE Provincial
 * Department, or equal the value the paper already has. Returns the canonical spelling from the list.
 */
export async function resolveOffice(sb: SupabaseClient, office: string, current?: string | null): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const want = office.trim();
  if (!want) return { ok: false, error: "Choose the Provincial Government department." };
  if (current && current.trim().toLowerCase() === want.toLowerCase()) return { ok: true, name: current.trim() };
  const { data, error } = await sb.from("provincial_departments").select("name").eq("is_active", true).ilike("name", want.replace(/[%_\\]/g, "\\$&")).limit(1);
  if (error) { console.error("[offices] lookup failed:", error.code, error.message); return { ok: false, error: "The list of Provincial departments could not be checked. Try again." }; }
  const hit = ((data ?? []) as { name: string }[])[0];
  if (!hit || hit.name.toLowerCase() !== want.toLowerCase()) return { ok: false, error: "Choose a department from the list. An administrator can add new ones under Provincial Departments." };
  return { ok: true, name: hit.name };
}
