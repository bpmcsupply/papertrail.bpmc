import { z } from "zod";

// Validated lazily (at first use) so `next build` works before env vars exist.
// NEXT_PUBLIC_* must be referenced literally so Next can inline them.
const publicSchema = z.object({
  url: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  anonKey: z.string().min(20, "NEXT_PUBLIC_SUPABASE_ANON_KEY is missing"),
});

export function getPublicEnv() {
  const parsed = publicSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and set " +
        "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY. " +
        parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  return parsed.data;
}

export function getServiceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || key.length < 20) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (server-only variable).");
  }
  return key;
}

/** Public base URL of this deployment, used as the redirect target in emailed links. */
export function getAppUrl(requestHost?: string | null, proto?: string | null): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;
  if (requestHost) return `${proto === "http" ? "http" : "https"}://${requestHost}`;
  return "http://localhost:3000";
}
