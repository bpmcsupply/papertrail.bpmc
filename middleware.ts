import { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { buildCsp, cspHeaderName, cspMode, newNonce } from "@/lib/security/csp";

export async function middleware(request: NextRequest) {
  // API routes (including the cron endpoint) return data, not pages: no CSP needed.
  if (request.nextUrl.pathname.startsWith("/api/")) return updateSession(request);

  const nonce = newNonce();
  const name = cspHeaderName(cspMode(process.env.CSP_MODE));
  const csp = buildCsp({ nonce, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV !== "production" });

  // Next.js reads the nonce from the CSP header on the REQUEST and stamps it on its own scripts.
  const headers = new Headers(request.headers);
  headers.set(name, csp);
  headers.set("x-nonce", nonce);
  const response = await updateSession(new NextRequest(request, { headers }));
  response.headers.set(name, csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
