import type { ActionResult } from "./result";

export const STALE_MESSAGE =
  "The request could not be completed. If the app was just updated or restarted, reload this page (Ctrl+Shift+R) and try again.";

/**
 * Wrap every Server Action call made from a client component. If the request itself fails
 * (network drop, or the page predates a redeploy so the server no longer knows the action,
 * which Next.js reports as a 404), the user sees a clear message instead of a frozen form.
 */
export async function callAction<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (e) {
    console.error("[action] request failed:", e);
    return { ok: false, error: STALE_MESSAGE };
  }
}
