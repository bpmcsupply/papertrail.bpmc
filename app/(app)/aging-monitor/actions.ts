"use server";

import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { runAgingProcessing } from "@/lib/aging/run";
import { describeRun } from "@/lib/aging/dashboard";
import { fail, ok, type ActionResult } from "@/lib/actions/result";

/** Manual trigger of the same processing the daily cron job runs. Needs `aging.configure`. */
export async function runAgingNowAction(): Promise<ActionResult> {
  const auth = await authorizeAction("aging.configure");
  if (!auth.ok) return fail(auth.error);

  const result = await runAgingProcessing();
  if (!result.ok) {
    return fail(result.code === "PGRST202"
      ? "The aging function is missing from the database. Apply migration 20261201001000_phase5_aging.sql and try again."
      : `The aging check failed (${result.code ?? "error"}). See the server log.`);
  }
  await writeAudit({ userId: auth.user.id, action: "aging.run_manual", module: "aging", details: { ...result.aging, emails: result.emails } });
  revalidatePath("/aging-monitor");
  revalidatePath("/notifications");
  return ok(describeRun(result.aging, result.emails));
}
