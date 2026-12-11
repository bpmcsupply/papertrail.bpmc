// Reproduces the department-save path against YOUR database and shows the real error at each step.
//   npm run db:diagnose
// Uses the service role from .env.local. It creates ONE throwaway department and deletes it again;
// the audit log is append-only, so a few 'diagnostic' audit rows remain (that is expected).

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("\n✖ Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local\n"); process.exit(1); }
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

let failed = 0;
const show = (e) => JSON.stringify({ code: e.code, message: e.message, details: e.details, hint: e.hint }, null, 2).replace(/^/gm, "      ");
async function step(name, fn, hint) {
  try {
    const r = await fn();
    if (r?.error) { failed++; console.log(`  ✖ ${name}\n${show(r.error)}${hint ? `\n      → ${hint}` : ""}`); return null; }
    console.log(`  ✔ ${name}`); return r;
  } catch (e) { failed++; console.log(`  ✖ ${name}\n      ${e.message}\n      → The server could not reach Supabase at all (network, URL or key).`); return null; }
}

console.log("\nDepartment save diagnostics\n");

// 0. Is the service key accepted at all?
await step("service key accepted by the API", () => admin.from("roles").select("id", { head: true, count: "exact" }),
  "Invalid API key: SUPABASE_SERVICE_ROLE_KEY is wrong, or another .env file overrides it.");

// 0b. Can the server key use the tables themselves (not just functions)? Prints the real database error per table.
for (const t of ["roles", "profiles", "departments", "user_departments", "audit_logs", "documents", "document_transactions"]) {
  await step(`service key can read table ${t}`, () => admin.from(t).select("id", { head: true, count: "exact" }).limit(1),
    "permission denied (42501) means service_role has no privileges on this table: apply migration 20261201001200_grant_service_role.sql.");
}

// 1. Pick a real actor: the first active Super Administrator
const { data: role } = await admin.from("roles").select("id").eq("key", "super_admin").maybeSingle();
const { data: actorRow } = role ? await admin.from("profiles").select("id, email").eq("role_id", role.id).eq("is_active", true).limit(1).maybeSingle() : { data: null };
if (!actorRow) { console.log("  ✖ no active super_admin profile found; cannot continue\n"); process.exit(2); }
const actor = actorRow.id;
console.log(`  ✔ acting as ${actorRow.email}`);

// 2. Is the function visible to the API?
await step("admin_save_department is visible to the API", async () => {
  const r = await admin.rpc("admin_save_department", { p_actor: null, p_id: null, p_name: null, p_code: null, p_description: null, p_head_id: null, p_contact_email: null, p_contact_number: null, p_is_active: null });
  return r.error?.code === "PGRST202" ? r : { error: null };
}, "Migration 6 is missing, or the API schema cache is stale. Apply migration 6, then run:  notify pgrst, 'reload schema';");

// 3-5. Each helper the function relies on, called on its own
await step("current_actor() works", () => admin.rpc("current_actor"), "Migration 6 (current_actor) is missing.");
await step("assert_actor_permission(departments.manage) passes", () => admin.rpc("assert_actor_permission", { p_actor: actor, p_perm: "departments.manage" }),
  "The actor lacks the permission, or has_permission() fails.");
await step("write_audit() can write a row", () => admin.rpc("write_audit", { p_user_id: actor, p_action: "diagnostic.department_check", p_module: "diagnostic" }),
  "audit_logs insert fails: check migrations 1-2 and the table's privileges.");

// 6. The real thing  (first remove throwaway departments left by an earlier run)
await admin.from("departments").delete().like("name", "ZZ Diagnostic %");
const tag = String(Date.now()).slice(-6);
const body = { p_actor: actor, p_id: null, p_name: `ZZ Diagnostic ${tag}`, p_code: `ZZ${tag.slice(-4)}`, p_description: "", p_head_id: null, p_contact_email: "", p_contact_number: "", p_is_active: true };
const created = await step("admin_save_department CREATES a department", () => admin.rpc("admin_save_department", body),
  "This is the failing call. The code/message above is the real cause; send it to me.");

if (created?.data) {
  const id = created.data;
  await step("the new department is readable", async () => {
    const r = await admin.from("departments").select("id, name, code, created_by").eq("id", id).maybeSingle();
    if (r.error) return r;   // show the real database error instead of hiding it
    return r.data ? r : { error: { message: "row not found after create" } };
  });
  await step("a duplicate is refused with a clean unique-violation", async () => {
    const r = await admin.rpc("admin_save_department", body);
    return r.error?.code === "23505" ? { error: null } : { error: r.error ?? { message: "duplicate was accepted!" } };
  });
  const { data: audit, error: auditErr } = await admin.from("audit_logs").select("action, user_name, module").eq("record_id", id).order("seq", { ascending: false }).limit(3);
  console.log(`  ${audit?.length ? "✔" : "✖"} audit trail recorded for it: ${auditErr ? "ERROR " + auditErr.code + " " + auditErr.message : JSON.stringify(audit)}`);
  if (!audit?.length) failed++;
  const del = await admin.from("departments").delete().eq("id", id);
  console.log(del.error ? `  ✖ cleanup failed (delete "${body.p_name}" manually): ${del.error.message}` : "  ✔ throwaway department removed");
}
console.log(failed ? `\n✖ ${failed} step(s) failed. The first ✖ above is the root cause.\n` : "\n✔ Department creation works end to end at the database level.\n  If the app still fails, the problem is in the web layer: send me the terminal line starting with [db].\n");
process.exit(failed ? 2 : 0);
