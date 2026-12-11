import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LOGIN_MAX_PER_EMAIL, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MIN, RESET_MAX_PER_EMAIL, RESET_MAX_PER_IP, RESET_WINDOW_MIN, decide, sinceIso, type Decision } from "./throttle-policy";

/**
 * Throttling is counted from the audit trail (which already records every failed sign-in and reset request), so it
 * works across all serverless instances without another table or an external service. Supabase Auth applies its own
 * limits as well; this is the application-level layer on top.
 *
 * If the count cannot be read (database trouble) the request is ALLOWED and the problem is logged: a throttling fault
 * must not lock every user out. Authentication itself is unaffected.
 */
async function count(admin: SupabaseClient, action: string, since: string, by: { email?: string; ip?: string }): Promise<number | null> {
  let q = admin.from("audit_logs").select("id", { count: "exact", head: true }).eq("module", "auth").eq("action", action).gte("created_at", since);
  if (by.email) q = q.eq("details->>email", by.email);
  if (by.ip) q = q.eq("ip_address", by.ip);
  const { count: n, error } = await q;
  if (error) { console.error("[throttle] count failed:", error.code, error.message); return null; }
  return n ?? 0;
}

export async function loginThrottle(admin: SupabaseClient, email: string, ip: string | null): Promise<Decision> {
  const since = sinceIso(LOGIN_WINDOW_MIN);
  const [e, i] = await Promise.all([count(admin, "auth.login_failed", since, { email }), ip ? count(admin, "auth.login_failed", since, { ip }) : Promise.resolve(0)]);
  return decide(e ?? 0, i ?? 0, LOGIN_MAX_PER_EMAIL, LOGIN_MAX_PER_IP);
}
/** True when a "throttled" notice has already been written in this window (so an attacker cannot flood the audit trail). */
export async function alreadyNoted(admin: SupabaseClient, email: string): Promise<boolean> {
  return ((await count(admin, "auth.login_throttled", sinceIso(LOGIN_WINDOW_MIN), { email })) ?? 0) > 0;
}
export async function resetThrottle(admin: SupabaseClient, email: string, ip: string | null): Promise<Decision> {
  const since = sinceIso(RESET_WINDOW_MIN);
  const [e, i] = await Promise.all([count(admin, "auth.password_reset_requested", since, { email }), ip ? count(admin, "auth.password_reset_requested", since, { ip }) : Promise.resolve(0)]);
  return decide(e ?? 0, i ?? 0, RESET_MAX_PER_EMAIL, RESET_MAX_PER_IP);
}
