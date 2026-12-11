import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const REASONS = new Set(["no-access", "no-role", "no-profile", "signed-out", "inactive"]);

/** Clears the session cookie (Server Components cannot) and returns to /login. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const reason = request.nextUrl.searchParams.get("reason") ?? "";
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = REASONS.has(reason) ? `?reason=${reason}` : "";
  return NextResponse.redirect(url);
}
