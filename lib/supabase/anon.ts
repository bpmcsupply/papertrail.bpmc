import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

/** Stateless anon client (no cookies). Used to send password-reset emails on behalf of a user. */
export function createAnonClient() {
  const { url, anonKey } = getPublicEnv();
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
