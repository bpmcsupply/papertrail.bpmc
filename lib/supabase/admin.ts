import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv, getServiceRoleKey } from "@/lib/env";

/**
 * Service-role client. BYPASSES RLS. `server-only` makes the build fail if a
 * client component ever imports this file. Use only after an explicit server
 * side permission check, for: audit writes, admin user creation, cron jobs.
 */
export function createAdminClient() {
  const { url } = getPublicEnv();
  return createClient(url, getServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
