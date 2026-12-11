import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import type { SessionUser } from "@/types";
import type { Permission } from "./keys";

export function can(user: Pick<SessionUser, "permissions">, permission: Permission): boolean {
  return user.permissions.includes(permission);
}

export function canAny(user: Pick<SessionUser, "permissions">, permissions: readonly Permission[]): boolean {
  return permissions.some((p) => user.permissions.includes(p));
}

/** Page guard: user must hold at least one of the permissions. */
export async function requirePermission(...permissions: Permission[]): Promise<SessionUser> {
  const user = await requireUser();
  if (permissions.length > 0 && !canAny(user, permissions)) redirect("/forbidden");
  return user;
}

/**
 * Server Action guard: throws instead of redirecting so the action can return
 * a clean error. Always call at the top of every mutating action — UI hiding
 * is cosmetic; RLS is the second line of defence.
 */
export async function assertPermission(...permissions: Permission[]): Promise<SessionUser> {
  const user = await requireUser();
  if (permissions.length > 0 && !canAny(user, permissions)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return user;
}

/**
 * For Server Actions: never redirects (redirects inside try/catch are awkward);
 * returns an error the action can hand back to the form.
 */
export async function authorizeAction(
  ...permissions: Permission[]
): Promise<{ ok: true; user: SessionUser } | { ok: false; error: string }> {
  const { getSessionState } = await import("@/lib/auth/session");
  const state = await getSessionState();
  if (state.status === "error") return { ok: false, error: "The system database could not be read (configuration problem). Contact your administrator." };
  if (state.status !== "ok") return { ok: false, error: "Your session has ended. Please sign in again." };
  const user = state.user;
  if (permissions.length > 0 && !canAny(user, permissions)) {
    return { ok: false, error: "You do not have permission to perform this action." };
  }
  return { ok: true, user };
}

