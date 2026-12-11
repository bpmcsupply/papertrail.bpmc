import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadSession, type SessionState } from "./load-session";
import type { SessionUser } from "@/types";

export type { SessionState };

/** Full session state for the current request (memoized). */
export const getSessionState = cache(async (): Promise<SessionState> => loadSession(await createClient()));

/** The authoritative current user, or null. Prefer getSessionState when the reason matters. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const state = await getSessionState();
  return state.status === "ok" ? state.user : null;
}

/** For pages/layouts. Sends each failure to the right place instead of one misleading message. */
export async function requireUser(): Promise<SessionUser> {
  const state = await getSessionState();
  switch (state.status) {
    case "ok": return state.user;
    case "anonymous": redirect("/login");
    case "inactive": redirect("/auth/end-session?reason=inactive");
    case "no_role": redirect("/auth/end-session?reason=no-role");
    case "no_profile": redirect("/auth/end-session?reason=no-profile");
    case "error": redirect(`/system-error?code=${encodeURIComponent(state.code)}`);
  }
}
