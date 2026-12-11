import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

// "/t/" is the QR landing route: it decides itself between login, full access, basic public status, or denial
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth/", "/t/", "/system-error"];
const PASSTHROUGH_PATHS = ["/api/cron/"]; // authenticated by CRON_SECRET inside the handler

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PASSTHROUGH_PATHS.some((p) => pathname.startsWith(p))) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const { url, anonKey } = getPublicEnv();

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list: CookieToSet[]) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options as never));
      },
    },
  });

  // getUser() revalidates the JWT with Supabase Auth (never trust getSession() on the server).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }
  if (user && pathname === "/login") {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = "/dashboard";
    dashUrl.search = "";
    return NextResponse.redirect(dashUrl);
  }
  return response;
}
