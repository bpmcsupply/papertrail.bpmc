# BPMC Paper Trail Management System

Document registry, routing, QR tracking, aging monitor, accountability and audit trail.
**Status: Phase 2 (administration) written; Phases 1–2 not yet built or run by the author (see `CHECKLIST.md`).** See `CHECKLIST.md` for what is built, what was verified, and what is still to do.

Stack: Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 3 · Supabase (Postgres, Auth, Storage) · Vercel.

## 1. Configure Supabase

1. **Create a project** at https://supabase.com (note the project ref, e.g. `abcdxyz` in `https://abcdxyz.supabase.co`).
2. **Lock down sign-ups.** Authentication → Sign In / Providers → turn **off** "Allow new users to sign up". Accounts are created by administrators only. (Even if left on, new accounts get no role and are inactive, but turn it off.)
3. **Auth URLs.** Authentication → URL Configuration: Site URL `http://localhost:3000` for now; add your Vercel URL later.
4. **Apply the migrations** in `supabase/migrations/`, in order. Either:
   - *CLI:* `npm i -g supabase` (or use `npx supabase`), then `supabase init` (keep existing files), `supabase link --project-ref <ref>`, `supabase db push`.
   - *Dashboard:* open SQL Editor and run the six files in filename order (`…0100_core_schema`, `…0200_functions`, `…0300_rls`, `…0400_seed`, `…0500_integrity_triggers`, `…0600_phase2_admin`).
5. **Password-reset emails.** Authentication → Emails → Templates → *Reset Password*: change the link to
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
   (this form works even when an administrator triggers the reset from another browser). Supabase's built-in mailer is heavily rate-limited, so configure **custom SMTP** (Authentication → Emails → SMTP Settings) for real use. Under Authentication → Policies set the minimum password length to at least 12.
6. **Copy keys.** Project Settings → API (or API Keys). You need the project URL, the anon/publishable key, and the service-role/secret key.

## 2. Run locally

```bash
npm install
cp .env.example .env.local        # then fill in the three Supabase values
npm run setup:admin               # one-time: creates the first Super Administrator
npm run dev                       # http://localhost:3000
```

`setup:admin` prompts for email, name and password (min. 12 chars), refuses to run twice, and rolls back if it cannot finish. The service-role key stays in `.env.local` and is only read by this script and by server-only code.

Useful: `npm run typecheck`, `npm run lint`, `npm run build`.

## 3. Verify the database (SQL Editor)

```sql
-- RLS enabled on every table (expect 0 rows)
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;

-- Append-only enforcement (each must fail with "append-only")
update public.audit_logs set action = 'x';
delete from public.document_transactions;

-- Tracking numbers (expect BPMC-<year>-000001, then ...000002), then reset the test counter
select public.next_tracking_number();
select public.next_tracking_number();
delete from public.tracking_counters;

-- Overlapping aging ranges are rejected (must fail)
update public.aging_threshold_settings set max_days = 6 where key = 'approaching_delay';

-- Seed data present (expect 5 roles, 43 permissions, 5 thresholds, 9 types)
select (select count(*) from roles), (select count(*) from permissions),
       (select count(*) from aging_threshold_settings), (select count(*) from document_types);
```

After `setup:admin` and a login, `select action, user_name, created_at from audit_logs order by seq desc;` should show `auth.super_admin_bootstrap` and `auth.login`.

## 3b. Phase 2 test plan (needs a running app + database)

Sign in as the Super Administrator, then:

1. **Departments** → create *Records Office* and *Finance*. Both must appear in the user form immediately.
2. **Users** → create an *Administrator* assigned to Finance, a *Department Staff* in Finance and a *Records Officer* in Records Office. Copy each generated password. First sign-in must force a password change.
3. **Scope (RLS + SQL functions)** — sign in as the Administrator: the directory shows only Finance people; opening the Records Officer by URL returns "not found"; the role list in *New user* has no Administrator / Super Administrator; the roles and settings pages are forbidden.
4. **Last-admin guard** — try deactivating or demoting the only Super Administrator: it must be refused.
5. **Department rules** — try to remove a department head from their department, and to deactivate a department that holds active documents (after Phase 3): both refused with a clear message.
6. **Roles** → remove a permission from *Department Staff*; sign in as that user: the sidebar item disappears and typing the URL redirects to "no access".
7. **Audit** — `select action, user_name, module, details from audit_logs order by seq desc limit 30;` Each action above must show **who** did it (not a blank user), including changes made through the admin functions.
8. **Reset** → *Send password reset* on a user; the emailed link opens the choose-password page.

## 4. Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel (framework preset: Next.js, Node 20+).
2. Add the environment variables from `.env.example` (Production and Preview). `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` must **not** be exposed to the browser (do not prefix with `NEXT_PUBLIC_`).
3. Set `NEXT_PUBLIC_APP_URL` to the deployed URL and add it under Supabase → Authentication → URL Configuration.
4. Deploy. Cron jobs (`vercel.json`) are added in Phase 5, when the endpoint exists.

## Architecture in brief

- **Three authorization layers:** UI hides what you cannot use → every page/Server Action calls `requirePermission` / `assertPermission` → Postgres RLS enforces the same rules through `has_permission()` and `can_access_document()`.
- **Two Supabase clients:** `lib/supabase/server.ts` (user session, RLS applies) and `lib/supabase/admin.ts` (service role, `server-only`, used for audit writes and admin operations after a permission check).
- **Writes to history tables** go through `write_audit()` / SECURITY DEFINER functions; browsers have no write privilege on them, and database triggers block UPDATE/DELETE/TRUNCATE even for privileged roles.
- **Accounts** are created inactive and role-less by a trigger; role data is never read from client-controlled metadata.

## Design assumptions (change by migration if you disagree)

- Statuses, priorities and confidentiality levels are fixed lists (workflow logic depends on them); labels and defaults are configurable in settings.
- Users are deactivated, never deleted (history tables reference them).
- Default timezone `Asia/Manila`, editable in `system_settings` (`org.timezone`).
- Staff do not get `documents.forward` by default; grant it per role or per user.
