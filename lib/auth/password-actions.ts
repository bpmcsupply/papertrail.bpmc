"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAnonClient, resetRedirectUrl } from "@/lib/supabase/anon";
import { getClientIp, writeAudit } from "@/lib/audit";
import { resetThrottle } from "@/lib/auth/throttle";
import { changePasswordSchema, forgotPasswordSchema } from "@/lib/validations/user";
import { fail, ok, type ActionResult } from "@/lib/actions/result";

/** Always answers the same way, so the form cannot be used to discover which emails exist. */
export async function requestPasswordResetAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Enter a valid email address");
  const { email } = parsed.data;

  // Over the limit: answer exactly as if it had worked, but send nothing (no enumeration, no mail-bombing)
  const limit = await resetThrottle(createAdminClient(), email, await getClientIp());
  if (limit.blocked) return ok("If an account exists for that email, a reset link has been sent.");

  const { error } = await createAnonClient().auth.resetPasswordForEmail(email, { redirectTo: await resetRedirectUrl() });
  if (error) console.error("[auth] reset email failed:", error.message);

  const { data: known } = await createAdminClient().from("profiles").select("id").eq("email", email).maybeSingle();
  await writeAudit({ userId: known?.id ?? null, action: "auth.password_reset_requested", module: "auth", recordId: known?.id ?? null, details: { email } });

  return ok("If an account exists for that email, a reset link has been sent.");
}

/** Sets a new password for the signed-in user (forced first-login change, or after a reset link). */
export async function changePasswordAction(input: unknown): Promise<ActionResult | never> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the password and try again");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Your session has ended. Sign in again, or request a new reset link.");

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return fail(error.code === "same_password" ? "Choose a password you have not used before." : "The password could not be changed. It may be too weak or too common.");
  }

  const admin = createAdminClient();
  await admin.from("profiles").update({ must_change_password: false }).eq("id", user.id);
  await writeAudit({ userId: user.id, action: "auth.password_changed", module: "auth", recordId: user.id });

  redirect("/dashboard");
}
