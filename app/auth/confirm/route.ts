import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Landing point for emailed links when the project's Reset Password email template uses
 * {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery (cross-browser safe),
 * or for a PKCE `code`. Sets the session cookie, then sends the user to choose a password.
 * The default template (tokens in the URL fragment) is handled by /auth/callback instead.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  const supabase = await createClient();
  let success = false;
  if (tokenHash && type === "recovery") {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    success = !error;
    if (error) console.error("[auth] verifyOtp failed:", error.message);
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    success = !error;
    if (error) console.error("[auth] exchangeCodeForSession failed:", error.message);
  }
  redirect(success ? "/change-password" : "/login?reason=link-invalid");
}
