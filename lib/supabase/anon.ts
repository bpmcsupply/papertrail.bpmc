import "server-only";
import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { getAppUrl, getPublicEnv } from "@/lib/env";

/** Stateless anon client (no cookies). Used to send password-reset emails on behalf of a user. */
export function createAnonClient() {
  const { url, anonKey } = getPublicEnv();
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" } });
}

/** Where Supabase should send the user after they click a reset link. Must be in the project's Redirect URLs. */
export async function resetRedirectUrl(): Promise<string> {
  const h = await headers();
  return `${getAppUrl(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"))}/auth/callback`;
}
