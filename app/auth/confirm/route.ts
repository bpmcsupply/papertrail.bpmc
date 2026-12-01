import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Landing point for emailed links (password recovery). Supports the cross-browser
 * token_hash flow (needed when an administrator triggers the reset) and the PKCE
 * `code` flow. Sets the session cookie, then sends the user to choose a password.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  const supabase = await createClient();
  let success = false;

  if (tokenHash && type === "recovery") {
    success = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  } else if (code) {
    success = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }

  const url = request.nextUrl.clone();
  url.search = "";
  url.pathname = success ? "/change-password" : "/login";
  if (!success) url.search = "?reason=link-invalid";
  return NextResponse.redirect(url);
}
