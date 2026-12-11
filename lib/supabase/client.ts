import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv } from "@/lib/env";

/** Browser client. Only used to finish emailed-link sign-in (tokens arrive in the URL fragment). */
export function createBrowserSupabase() {
  const { url, anonKey } = getPublicEnv();
  return createBrowserClient(url, anonKey);
}
