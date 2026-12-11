import type { Permission } from "@/lib/permissions/keys";

export type ActionResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | { ok: false; error: string };

export const ok = <T = undefined>(message: string, data?: T): ActionResult<T> => ({ ok: true, message, data });
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

type DbError = { code?: string; message: string; details?: string | null; hint?: string | null };

// Errors that mean "the database is not set up the way this version of the app expects",
// not "the user typed something wrong": missing function / table / column, stale API schema cache.
const SETUP_CODES = new Set(["PGRST202", "PGRST203", "PGRST204", "PGRST205", "42883", "42P01", "42703"]);

/**
 * Turns a database error into a message that is safe to show. Messages raised by our own SQL
 * functions (P0001 / 42501) are written for users. Everything else is logged IN FULL on the server
 * (code, message, details, hint) and replaced with a message that carries a reference code, so a
 * failure can always be traced instead of vanishing behind "could not be saved".
 */
export function dbMessage(error: DbError): string {
  switch (error.code) {
    case "23505":
      return "That value is already in use. Names, codes, emails, usernames and employee IDs must be unique.";
    case "23503":
      return "That record is still referenced elsewhere, so the change cannot be made.";
    case "23514":
      return "One of the values is not allowed.";
    case "P0001":
    case "42501":
      return error.message;
  }
  console.error("[db] unexpected database error", JSON.stringify({ code: error.code, message: error.message, details: error.details, hint: error.hint }));

  if (error.code && SETUP_CODES.has(error.code)) {
    return `The database is not set up for this action (${error.code}). An administrator should run "npm run db:check", apply any missing migrations, and reload the API schema.`;
  }
  if (/invalid api key|jwt|apikey/i.test(error.message)) {
    return "The server's Supabase service key is missing or invalid. Check SUPABASE_SERVICE_ROLE_KEY in .env.local and restart the server.";
  }
  const ref = error.code ? ` (reference ${error.code})` : "";
  // In development show the underlying message; in production never expose database internals.
  return process.env.NODE_ENV !== "production"
    ? `The change could not be saved${ref}. [dev] ${error.message}`
    : `The change could not be saved${ref}. Please try again or contact your administrator.`;
}

export type { Permission };
