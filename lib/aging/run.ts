import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchPendingEmails, type DispatchResult } from "@/lib/email/dispatch";

export type AgingRunResult =
  | { ok: true; aging: Record<string, unknown>; emails: DispatchResult }
  | { ok: false; error: string; code?: string };

/** Threshold notifications (one SQL transaction) followed by email delivery. Used by cron and the manual button. */
export async function runAgingProcessing(): Promise<AgingRunResult> {
  const { data, error } = await createAdminClient().rpc("process_aging_notifications");
  if (error) {
    console.error("[aging] process_aging_notifications failed", JSON.stringify({ code: error.code, message: error.message }));
    return { ok: false, error: error.message, code: error.code };
  }
  const emails = await dispatchPendingEmails();
  return { ok: true, aging: (data ?? {}) as Record<string, unknown>, emails };
}
