import type { Permission } from "@/lib/permissions/keys";

export type ActionResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | { ok: false; error: string };

export const ok = <T = undefined>(message: string, data?: T): ActionResult<T> => ({ ok: true, message, data });
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

type DbError = { code?: string; message: string };

/**
 * Turns a database error into a message that is safe to show. Messages raised by
 * our own SQL functions (P0001 / 42501) are written for users; everything else is
 * logged server-side and replaced with a generic message.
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
    default:
      console.error("[db]", error.code, error.message);
      return "The change could not be saved. Please try again.";
  }
}

export type { Permission };
