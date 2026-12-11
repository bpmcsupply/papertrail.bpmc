// One-time bootstrap: creates the first Super Administrator.
//
//   npm run setup:admin
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
// Prompts for the details (or reads SUPERADMIN_EMAIL / SUPERADMIN_NAME /
// SUPERADMIN_PASSWORD for non-interactive use). Refuses to run if a Super
// Administrator already exists. The service-role key never leaves this machine.

import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

if (!url || !serviceKey) {
  fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
    if (hidden) {
      rl._writeToOutput = (s) => rl.output.write(s === "\r\n" || s === "\n" ? s : "*");
    }
  });
}

// 1. Schema present?
const { data: role, error: roleError } = await admin.from("roles").select("id").eq("key", "super_admin").maybeSingle();
if (roleError) fail(`Could not read the roles table (${roleError.message}). Have all seven migrations been applied (npm run db:check tells you which are missing)?`);
if (!role) fail("The super_admin role does not exist. Apply migration 20261201000400_seed.sql first.");

// 2. One-time guard
const { data: existing, error: existingError } = await admin
  .from("profiles").select("id, email").eq("role_id", role.id).limit(1);
if (existingError) fail(`Could not check existing administrators: ${existingError.message}`);
if (existing && existing.length > 0) {
  fail(`A Super Administrator already exists (${existing[0].email}). This script only runs once.\n  Create further accounts from User Management inside the app.`);
}

// 3. Inputs
const email = (process.env.SUPERADMIN_EMAIL ?? (await ask("Super Administrator email: "))).toLowerCase();
const fullName = process.env.SUPERADMIN_NAME ?? (await ask("Full name: "));
const password = process.env.SUPERADMIN_PASSWORD ?? (await ask("Password (min. 12 characters): ", { hidden: true }));

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("That email address is not valid.");
if (fullName.length < 2) fail("Enter the person's full name.");
if (password.length < 12) fail("The password must be at least 12 characters.");
if (password.toLowerCase().includes("password")) fail("Choose a password that does not contain the word 'password'.");

// 4. Create the auth user (the DB trigger creates an inactive, role-less profile)
const { data: created, error: createError } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName },
});
if (createError || !created.user) fail(`Could not create the auth user: ${createError?.message ?? "unknown error"}`);
const userId = created.user.id;

// 5. Activate + assign role. Roll the auth user back on any failure.
const { error: profileError } = await admin
  .from("profiles")
  .update({ role_id: role.id, is_active: true, full_name: fullName, position_title: "System Administrator", email })
  .eq("id", userId);

if (profileError) {
  await admin.auth.admin.deleteUser(userId);
  fail(`Could not activate the profile (${profileError.message}). The auth user was removed; nothing was created.`);
}

// 6. Audit
const { error: auditError } = await admin.rpc("write_audit", {
  p_user_id: userId,
  p_action: "auth.super_admin_bootstrap",
  p_module: "auth",
  p_record_id: userId,
  p_previous: null,
  p_new: { email, role: "super_admin" },
  p_details: { source: "scripts/create-super-admin.mjs" },
  p_ip: null,
  p_department_id: null,
});
if (auditError) console.warn(`⚠ Account created, but the audit entry failed: ${auditError.message}`);

console.log(`\n✔ Super Administrator created: ${email}\n  Start the app with "npm run dev" and sign in at http://localhost:3000/login\n`);
