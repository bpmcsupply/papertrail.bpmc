"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginSchema } from "@/lib/validations/auth";
import { getClientIp, writeAudit } from "@/lib/audit";
import { alreadyNoted, loginThrottle } from "@/lib/auth/throttle";
import { THROTTLE_MESSAGE } from "@/lib/auth/throttle-policy";
import { safeNextPath } from "@/lib/utils";
import { loadSession } from "@/lib/auth/load-session";

export type LoginResult = { error: string } | { redirectTo: string } | undefined;

const GENERIC_FAILURE = "Invalid email or password.";

export async function loginAction(input: unknown, next?: string): Promise<LoginResult> {
  // 1. Server-side validation (client validation is only a convenience)
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const { email, password } = parsed.data;

  let supabase: Awaited<ReturnType<typeof createClient>>;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    supabase = await createClient();
    admin = createAdminClient();
  } catch (e) {
    // A missing/invalid environment variable. Say so plainly (the message names variables, never values).
    console.error("[login] configuration error:", (e as Error).message);
    return { error: `The system is not configured correctly: ${(e as Error).message}` };
  }

  // 1b. Throttle repeated failures (per account and per address) BEFORE touching the password
  const ip = await getClientIp();
  const throttle = await loginThrottle(admin, email, ip);
  if (throttle.blocked) {
    if (!(await alreadyNoted(admin, email))) await writeAudit({ userId: null, action: "auth.login_throttled", module: "auth", details: { email, reason: throttle.reason } });
    return { error: THROTTLE_MESSAGE };
  }

  // 2. Authenticate
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    const { data: known } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
    await writeAudit({
      userId: known?.id ?? null,
      action: "auth.login_failed",
      module: "auth",
      recordId: known?.id ?? null,
      details: { email, reason: error?.code ?? "unknown" },
    });
    // Same message whether or not the account exists (no user enumeration).
    return { error: GENERIC_FAILURE };
  }

  // 3. Resolve the account exactly the way every page will (RLS-scoped), so any problem is
  //    reported here with its real cause instead of bouncing the user back to the login page.
  const state = await loadSession(supabase);
  if (state.status !== "ok") {
    await supabase.auth.signOut();
    const reason = state.status === "error" ? `system_error:${state.code}` : state.status;
    await writeAudit({ userId: data.user.id, action: "auth.login_denied", module: "auth", recordId: data.user.id, details: { reason } });
    switch (state.status) {
      case "error":
        return { error: `Your password is correct, but the system could not read your account (reference ${state.code}). This is a server configuration problem, not a problem with your sign-in. Contact your administrator.` };
      case "no_role":
        return { error: "Your account has no role assigned yet. Contact your system administrator." };
      case "no_profile":
        return { error: "Your sign-in is valid but no profile exists for it. Contact your system administrator." };
      default:
        return { error: "This account is not active. Contact your system administrator." };
    }
  }

  // 4. Record the login
  await admin.from("profiles").update({ last_login_at: new Date().toISOString() }).eq("id", data.user.id);
  await writeAudit({ userId: data.user.id, action: "auth.login", module: "auth", recordId: data.user.id });

  // The browser performs a full page navigation (instead of a framework-internal redirect fetch), so the new session cookie
  // is always sent with a normal page request.
  return { redirectTo: safeNextPath(next) };
}

export async function logoutAction(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) await writeAudit({ userId: user.id, action: "auth.logout", module: "auth", recordId: user.id });
  await supabase.auth.signOut();
  redirect("/login?reason=signed-out");
}
