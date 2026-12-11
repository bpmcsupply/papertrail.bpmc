// Verifies that the database matches what this version of the app expects, and says exactly
// which migration is missing.   npm run db:check
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local. Changes nothing.

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("\n✖ Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local\n"); process.exit(1); }
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const MIGRATIONS = {
  1: "20261201000100_core_schema.sql", 2: "20261201000200_functions.sql", 3: "20261201000300_rls.sql",
  4: "20261201000400_seed.sql", 5: "20261201000500_integrity_triggers.sql", 6: "20261201000600_phase2_admin.sql",
  7: "20261201000700_phase3_4_documents.sql", 9: "20261201000900_paper_trail_province.sql", 9.5: "20261201000950_done_status_and_soft_delete.sql", 10: "20261201001000_phase5_aging.sql", 11: "20261201001100_fix_user_directory_privileges.sql", 12: "20261201001200_grant_service_role.sql", 13: "20261201001300_provincial_departments.sql", 14: "20261201001400_auto_return_on_problem.sql", 15: "20261201001500_move_within_province.sql",
};
const missing = new Map();
const note = (n, what) => missing.set(n, [...(missing.get(n) ?? []), what]);
let ok = 0;
const pass = () => { ok++; };

// ---- tables (migration 1) ----
const tables = ["profiles","roles","permissions","role_permissions","user_permission_overrides","departments","user_departments","system_settings",
  "tracking_counters","document_types","aging_threshold_settings","documents","document_attachments","document_assignments","document_transactions",
  "document_approvals","document_qr_codes","document_scan_logs","document_aging_history","notifications","notification_preferences","aging_notification_logs","audit_logs"];
for (const t of tables) {
  const { error } = await admin.from(t).select("*", { head: true, count: "exact" });
  error ? note(1, `table ${t} (${error.code})`) : pass();
}

// ---- columns / views ----
{ const { error } = await admin.from("profiles").select("must_change_password").limit(0); error ? note(6, `column profiles.must_change_password (${error.code})`) : pass(); }
{ const { error } = await admin.from("documents").select("date_forwarded, date_returned, provincial_contact").limit(0); error ? note(9, `columns documents.date_forwarded / date_returned / provincial_contact (${error.code})`) : pass(); }
{ const { error } = await admin.from("document_issues").select("id", { head: true, count: "exact" }); error ? note(9, `table document_issues (${error.code})`) : pass(); }
{ const { error } = await admin.from("paper_trail_v").select("id").limit(0); error ? note(9, `view paper_trail_v (${error.code})`) : pass(); }
{ const { error } = await admin.from("user_directory").select("id").limit(0); error ? note(7, `view user_directory (${error.code})`) : pass(); }

// ---- functions: call with null arguments; a missing function answers PGRST202, an existing one fails inside its own checks ----
const probe = {
  1: { my_permissions: [], has_permission: ["uid", "perm"], can_access_document: ["uid", "doc_id"], write_audit: ["p_user_id", "p_action", "p_module"] },
  6: {
    admin_save_department: ["p_actor","p_id","p_name","p_code","p_description","p_head_id","p_contact_email","p_contact_number","p_is_active"],
    admin_set_user_departments: ["p_actor","p_user","p_departments","p_primary"], admin_assign_department_member: ["p_actor","p_dept","p_user","p_add"],
    admin_update_profile: ["p_actor","p_user","p_full_name","p_username","p_employee_id","p_position_title","p_contact_number","p_role_id","p_is_active","p_must_change_password"],
    admin_set_user_active: ["p_actor","p_user","p_active"], admin_set_role_permissions: ["p_actor","p_role","p_keys"],
    admin_set_user_overrides: ["p_actor","p_user","p_grants","p_revokes"], admin_save_thresholds: ["p_actor","p_rows"], admin_save_schedule: ["p_actor","p_value"],
  },
  7: {
    register_document: ["p_actor","p_title","p_subject","p_type_id","p_reference","p_direction","p_sender","p_recipient","p_origin","p_date_received","p_priority","p_confidentiality","p_description","p_remarks","p_assign_to"],
    forward_document: ["p_actor","p_doc","p_to","p_remarks"], receive_document: ["p_actor","p_doc","p_assign_to","p_remarks"], reject_transfer: ["p_actor","p_doc","p_remarks"],
    assign_document: ["p_actor","p_doc","p_assignee","p_remarks"], change_document_status: ["p_actor","p_doc","p_status","p_remarks"],
    request_approval: ["p_actor","p_doc","p_approver","p_remarks"], decide_approval: ["p_actor","p_doc","p_decision","p_remarks"],
    return_document: ["p_actor","p_doc","p_assign_to","p_remarks"], release_document: ["p_actor","p_doc","p_remarks"], complete_document: ["p_actor","p_doc","p_remarks"],
    archive_document: ["p_actor","p_doc","p_remarks"], add_remark: ["p_actor","p_doc","p_remarks"],
    update_document: ["p_actor","p_doc","p_title","p_subject","p_type_id","p_reference","p_sender","p_recipient","p_priority","p_confidentiality","p_description"],
    set_public_tracking: ["p_actor","p_doc","p_enabled"], record_attachment: ["p_actor","p_doc","p_path","p_name","p_mime","p_size"],
    delete_attachment: ["p_actor","p_attachment"], record_qr_scan: ["p_actor","p_doc","p_source"],
  },
};
for (const [n, fns] of Object.entries(probe)) {
  for (const [name, params] of Object.entries(fns)) {
    const { error } = await admin.rpc(name, Object.fromEntries(params.map((p) => [p, null])));
    error?.code === "PGRST202" ? note(Number(n), `function ${name}()`) : pass();
  }
}

for (const [name, params] of Object.entries({
  register_provincial_document: ["p_actor","p_title","p_reference","p_description","p_type_id","p_origin","p_date_received","p_priority","p_confidentiality","p_office","p_contact","p_date_forwarded","p_remarks"],
  forward_to_province: ["p_actor","p_doc","p_office","p_contact","p_date_forwarded","p_remarks"], mark_returned: ["p_actor","p_doc","p_date_returned","p_remarks"],
  update_trail_status: ["p_actor","p_doc","p_status","p_remarks"], close_trail_document: ["p_actor","p_doc","p_remarks"],
  log_issue: ["p_actor","p_doc","p_type","p_description","p_follow_up"], resolve_issue: ["p_actor","p_issue","p_resolution"],
  update_trail_details: ["p_actor","p_doc","p_title","p_reference","p_description","p_type_id","p_office","p_contact","p_date_forwarded","p_date_returned","p_priority","p_confidentiality"],
})) { const { error } = await admin.rpc(name, Object.fromEntries(params.map((p) => [p, null]))); error?.code === "PGRST202" ? note(9, `function ${name}()`) : pass(); }

// ---- provincial departments (migration 13) ----
{ const { error } = await admin.from("provincial_departments").select("id", { head: true, count: "exact" }); error ? note(13, `table provincial_departments (${error.code})`) : pass(); }
{ const { data } = await admin.from("permissions").select("key").in("key", ["provincial_departments.view", "provincial_departments.manage"]); (data?.length ?? 0) === 2 ? pass() : note(13, "permissions provincial_departments.view / .manage"); }
{ const { error } = await admin.rpc("admin_save_provincial_department", { p_actor: null, p_id: null, p_name: null, p_code: null, p_description: null, p_contact_person: null, p_contact_number: null, p_contact_email: null, p_is_active: null }); error?.code === "PGRST202" ? note(13, "function admin_save_provincial_department()") : pass(); }

// ---- status DONE and administrator soft delete (migration 9b) ----
{ const { error } = await admin.from("documents").select("deleted_at, deleted_by, deleted_by_name, deletion_reason").limit(0); error ? note(9.5, `columns documents.deleted_at / deleted_by / deletion_reason (${error.code})`) : pass(); }
{ const { error } = await admin.from("document_transactions").select("performed_by_name, performed_by_department_name").limit(0); error ? note(9.5, `columns document_transactions.performed_by_name / performed_by_department_name (${error.code})`) : pass(); }
{ const { data } = await admin.from("permissions").select("key").eq("key", "documents.mark_done"); data?.length ? pass() : note(9.5, "permission documents.mark_done"); }
for (const [name, args] of Object.entries({
  mark_document_done: { p_actor: null, p_doc: null, p_remarks: null }, delete_document: { p_actor: null, p_doc: null, p_reason: null },
  restore_document: { p_actor: null, p_doc: null, p_reason: null }, list_deleted_documents: { p_actor: null }, can_admin_view_deleted: { p_actor: null, p_doc: null },
})) { const { error } = await admin.rpc(name, args); error?.code === "PGRST202" ? note(9.5, `function ${name}()`) : pass(); }

// ---- Phase 5 (migration 10) ----
{ const { error } = await admin.from("departments").select("id", { head: true }).limit(1); error?.code === "42501" ? note(12, "service_role has no privileges on public tables (permission denied)") : pass(); }
{ const { error } = await admin.rpc("can_i_see_user_name", { target: "00000000-0000-0000-0000-000000000000" }); error ? note(11, `function can_i_see_user_name (${error.code})`) : pass(); }
{ const { error } = await admin.from("document_aging_v").select("id").limit(0); error ? note(10, `view document_aging_v (${error.code})`) : pass(); }
{ const { error } = await admin.from("notifications").select("email_status, email_attempts").limit(0); error ? note(10, `columns notifications.email_status/email_attempts (${error.code})`) : pass(); }
{ const { error } = await admin.from("aging_notification_logs").select("delivery").limit(0); error ? note(10, `column aging_notification_logs.delivery (${error.code})`) : pass(); }
for (const [name, args] of Object.entries({
  aging_days_between: { p_from: null, p_to: null, p_wd: null },
  aging_dashboard: {},
  aging_report_offices: { p_from: null, p_to: null },
  aging_report_employees: { p_from: null, p_to: null, p_office: null },
})) { const { error } = await admin.rpc(name, args); error?.code === "PGRST202" ? note(10, `function ${name}()`) : pass(); }

// ---- storage bucket (migration 7) ----
{ const { data, error } = await admin.storage.getBucket("document-attachments");
  if (error || !data) note(7, "storage bucket document-attachments");
  else if (data.public) { note(7, "storage bucket document-attachments is PUBLIC (must be private)"); } else pass(); }

// ---- seed data (migration 4) ----
{ const { data } = await admin.from("roles").select("key"); const keys = new Set((data ?? []).map((r) => r.key));
  ["super_admin","admin","department_head","staff","records_officer"].every((k) => keys.has(k)) ? pass() : note(4, "seed roles"); }

console.log("");
if (missing.size === 0) { console.log(`✔ Database matches this version of the app (${ok} checks passed).\n`); process.exit(0); }
console.log(`✖ The database is out of date (${ok} checks passed). Apply, in order, in the Supabase SQL Editor or with "supabase db push":\n`);
for (const n of [...missing.keys()].sort((a, b) => a - b)) {
  console.log(`  Migration ${n}: supabase/migrations/${MIGRATIONS[n]}`);
  for (const w of missing.get(n)) console.log(`     missing: ${w}`);
}
console.log("\nThen run this check again.\n");
process.exit(2);
