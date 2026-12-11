import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export const MIGRATION_FILES: Record<number, string> = {
  6: "20261201000600_phase2_admin.sql", 7: "20261201000700_phase3_4_documents.sql", 8: "20261201000800_phase5_aging.sql",
  9: "20261201000900_paper_trail_province.sql",
};
type Missing = { migration: number; what: string };
let cache: { at: number; missing: Missing[] } | null = null;

/**
 * Which migrations (6-8) this database lacks. Shown to Super Administrators so a half-migrated
 * database is named on the dashboard instead of surfacing as a confusing "could not be saved".
 * Probes only read, or call functions that stop at their permission check; cached for 60 s.
 */
export async function getMissingMigrations(): Promise<Missing[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.missing;
  const admin = createAdminClient();
  const missing: Missing[] = [];
  const table = async (m: number, what: string, q: PromiseLike<{ error: unknown }>) => { if ((await q).error) missing.push({ migration: m, what }); };
  const fn = async (m: number, what: string, q: PromiseLike<{ error: { code?: string } | null }>) => { if ((await q).error?.code === "PGRST202") missing.push({ migration: m, what }); };

  await Promise.all([
    table(6, "column profiles.must_change_password", admin.from("profiles").select("must_change_password").limit(0)),
    fn(6, "function admin_save_department", admin.rpc("admin_save_department", { p_actor: null, p_id: null, p_name: null, p_code: null, p_description: null, p_head_id: null, p_contact_email: null, p_contact_number: null, p_is_active: null })),
    table(7, "view user_directory", admin.from("user_directory").select("id").limit(0)),
    fn(7, "function register_document", admin.rpc("register_document", { p_actor: null, p_title: null, p_subject: null, p_type_id: null, p_reference: null, p_direction: null, p_sender: null, p_recipient: null, p_origin: null, p_date_received: null, p_priority: null, p_confidentiality: null, p_description: null, p_remarks: null, p_assign_to: null })),
    table(9, "table document_issues", admin.from("document_issues").select("id").limit(0)),
    table(9, "view paper_trail_v", admin.from("paper_trail_v").select("id").limit(0)),
    table(8, "view document_aging_v", admin.from("document_aging_v").select("id").limit(0)),
    table(8, "column notifications.email_status", admin.from("notifications").select("email_status").limit(0)),
    fn(8, "function aging_days_cfg", admin.rpc("aging_days_cfg", { p_from: null, p_to: null, p_tz: null, p_wd: null })),
  ]);
  cache = { at: Date.now(), missing };
  return missing;
}
