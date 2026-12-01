"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loginSchema } from "@/lib/validations/auth";
import { writeAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/utils";

export type LoginResult = { error: string } | undefined;

const GENERIC_FAILURE = "Invalid email or password.";

export async function loginAction(input: unknown, next?: string): Promise<LoginResult> {
  // 1. Server-side validation (client validation is only a convenience)
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  const { email, password } = parsed.data;

  const supabase = await createClient();
  const admin = createAdminClient();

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

  // 3. The account must have an active profile with a role
  const { data: profile } = await admin
    .from("profiles")
    .select("id, is_active, role_id")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active || !profile.role_id) {
    await supabase.auth.signOut();
    await writeAudit({
      userId: data.user.id,
      action: "auth.login_denied",
      module: "auth",
      recordId: data.user.id,
      details: { reason: !profile ? "no_profile" : !profile.is_active ? "inactive" : "no_role" },
    });
    return { error: "This account is not active. Contact your system administrator." };
  }

  // 4. Record the login
  await admin.from("profiles").update({ last_login_at: new Date().toISOString() }).eq("id", data.user.id);
  await writeAudit({ userId: data.user.id, action: "auth.login", module: "auth", recordId: data.user.id });

  redirect(safeNextPath(next));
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
