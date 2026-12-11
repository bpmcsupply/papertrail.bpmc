import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicEnv } from "@/lib/env";

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

/** Per-request client carrying the signed-in user's session. RLS applies. */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = getPublicEnv();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(list: CookieToSet[]) {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options as never));
        } catch {
          // Called from a Server Component: cookie refresh is handled by middleware.
        }
      },
    },
  });
}
