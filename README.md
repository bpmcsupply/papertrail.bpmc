# BPMC Paper Trail Management System

Document registry, routing, QR tracking, aging monitor, accountability and audit trail.
**Status: Phases 1–7 written (foundation, administration, paper trail, QR tracking, aging, audit and reports, hardening). The code has never been installed, built or run against a database by its author (the build environment had no network or Postgres). `CHECKLIST.md` separates what is built from what is verified. Start with §5 "Release procedure".**

Stack: Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 3 · Supabase (Postgres, Auth, Storage) · Vercel.

## 1. Configure Supabase

1. **Create a project** at https://supabase.com (note the project ref, e.g. `abcdxyz` in `https://abcdxyz.supabase.co`).
2. **Lock down sign-ups.** Authentication → Sign In / Providers → turn **off** "Allow new users to sign up". Accounts are created by administrators only. (Even if left on, new accounts get no role and are inactive, but turn it off.)
3. **Auth URLs.** Authentication → URL Configuration: Site URL `http://localhost:3000` for now; add your Vercel URL later.
4. **Apply the migrations** in `supabase/migrations/`, in order. Either:
   - *CLI:* `npm i -g supabase` (or use `npx supabase`), then `supabase init` (keep existing files), `supabase link --project-ref <ref>`, `supabase db push`.
   - *Dashboard:* open SQL Editor and run the files in filename order: `…0100_core_schema`, `…0200_functions`, `…0300_rls`, `…0400_seed`, `…0500_integrity_triggers`, `…0600_phase2_admin`, `…0700_phase3_4_documents`, `…0900_paper_trail_province`, **`…0950_done_status_and_soft_delete`** (DONE status + administrator soft delete; requires 0700 and 0900), and for Phase 5 `…1000_phase5_aging`, then **`…1100_fix_user_directory_privileges`** (fixes “permission denied for function can_see_user_name”; run it even if you already applied 1000) (requires 0900; it replaces an earlier draft numbered 0800 that is no longer part of the project, and it is safe to run even if that draft was ever applied). Then run **`npm run db:check`**: it lists exactly which migration is missing, if any. (Migration 7 also creates the private `document-attachments` storage bucket.)
5. **Password-reset emails.** Three settings must be right, or the link will not work:
   - **Authentication → URL Configuration → Redirect URLs:** add `http://localhost:3000/**` (and your Vercel URL with `/**` later). If the reset redirect is not on this allow-list, Supabase silently sends users to the Site URL instead.
   - **Site URL:** must equal the address you actually open the app at (`http://localhost:3000` locally).
   - **SMTP:** the built-in mailer allows only a few emails per hour and often lands in spam. Configure custom SMTP (Authentication → Emails → SMTP Settings) for real use. Under Authentication → Policies set the minimum password length to at least 12.
   - *Optional but recommended:* in Emails → Templates → *Reset Password*, change the link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`. This format also survives email programs that pre-open links. The default template works too (handled by `/auth/callback`).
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

-- Seed data present (expect 5 roles, 44 permissions, 5 thresholds, 9 types)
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

## 3c-bis. DONE status and administrator-only Delete Paper (migration `…0950`)

Prerequisites: migrations 1–7, 9 and **9b (`20261201000950_done_status_and_soft_delete.sql`)** applied; `npm run db:check` green. Users: one Records Officer (or Staff), one Admin, one Super Admin.

1. **Mark DONE.** As Records Officer open a forwarded paper → *Mark as DONE* → dialog reads "Are you sure you want to mark this document as DONE?" with optional remarks → confirm. Status becomes DONE; the green banner shows who, department and exact time; the history row shows previous → new status, remarks, name and department. It is never automatic.
2. **DONE leaves "waiting".** The paper no longer counts as waiting at the Province, is not aging, and appears under *Marked DONE* on the dashboard, Paper Trail page and report (status filter + CSV). Try *Mark as DONE* again: refused.
3. **Permission.** Remove `documents.mark_done` from a role: the button disappears and calling the action is refused by the database.
4. **Regular users cannot delete.** As Records Officer: no Administrator card, no *Deleted Papers* menu item; opening `/deleted-papers` redirects. (The database also refuses: `delete_document` checks the role.)
5. **Delete.** As Admin → paper → *Delete paper*: dialog reads "Are you sure you want to delete this paper? This action will remove it from the active document records." A reason of at least 5 characters is required. The paper disappears from All Documents, queues, dashboard counts, the Paper Trail, aging and the public QR page.
6. **Deleted Papers.** Admin sees the paper with who/when/why; opening it shows the preserved history (read-only). *Restore* (reason required) brings it back and is logged. Everything is in the audit log and the paper's history.
7. **Not truly deleted.** In SQL: `delete from documents where id = '<id>'` fails (hard delete blocked); transactions/audit rows remain.
8. **Scope.** An Admin can delete only papers of departments they belong to; a Super Admin any paper.

## 3g. Dashboard (no migration)

Needs migrations 1–12 (it reads `document_aging_v`). Sign in as each role and check: (1) every card number equals the total shown after clicking it; (2) a Department Head / Staff user sees only their own department's papers in cards, charts, lists and the table; (3) search, department, status and date filters, sorting and paging in *Document monitoring*; (4) charts show real data and a sensible empty message on a new database; (5) *Needs attention* lists open the paper; (6) resize to phone width: no horizontal page scroll (the table scrolls inside its box); (7) leave the page open for a minute after recording a document elsewhere: figures refresh by themselves.

## 3f. Phase 6 — Audit Trail and Reports (no new migration)

Phase 6 needs no new SQL: it reads existing tables and views through Row Level Security. Prerequisites: migrations 1–7, 9, 9b and 10 applied, `npm run db:check` green, some activity in the system.

**Audit Trail** (`/audit-trail`, needs `audit.view_all` or `audit.view_department`):
1. Filter by date, module, department, action text, person and record ID; open *View* on a row to see Before / After / Details, audit ID and IP address. Passwords/tokens in details are masked.
2. A Super Admin sees every entry; a department head sees only entries tied to their departments (this is Row Level Security, not just the screen).
3. *Download CSV* appears only with `audit.export`; the download applies the same filters and itself writes an `audit.exported` entry.
4. Try `update audit_logs set action='x'` / `delete from audit_logs` in SQL as the app role: refused (append-only triggers from migration 5).

**Reports** (`/reports`):
5. The hub shows three charts (registered vs DONE per month, documents by status, open documents by department) and the reports you may open.
6. Open each report. Filters: date range, department, employee (Monthly adds a year). The date rule is printed under the form.
7. *PDF* and *CSV* need `reports.export`. The PDF has the organization name, report title, period, filters, generated time and page numbers. The built-in PDF font covers Western characters only; other scripts print as `?` (use CSV for those).
8. *Print* hides the menu and sidebar and prints landscape.
9. Each export writes a `report.exported` audit entry.
10. Reports use at most 10,000 records; beyond that a warning is shown (and an `X-Report-Truncated` header on downloads). Narrow the date range.

**Notes:** the Outgoing report includes everything with direction *outgoing* **or** a forwarded date. Department filters on document reports match the originating **or** current department. Supabase returns at most 1,000 rows per request by default; the reports page through results automatically.

## 3d. Paper Trail test plan (hospital → Provincial Government)

Prerequisites: migrations 1–7 and **9** applied (`20261201000900_paper_trail_province.sql`; migration 8 is Phase 5 and is not needed), `npm run db:check` green, a user with *Records Officer* (or any role holding `documents.register`) assigned to a hospital department.

1. **Record and forward.** Documents → *Record a document*: title, reference number, category, hospital department, "forwarded now" ticked, Provincial office *Provincial Health Office*, receiving person, today's date. Expect `BPMC-<year>-000001`, status *Forwarded to Provincial Government*, a QR code, and a timeline entry "Forwarded to Provincial Health Office … on <date>".
2. **Record without forwarding.** Untick "forwarded now": status *Recorded — not yet forwarded*. Open it → *Forward to Provincial Government* → fill office/date. Status changes; try a date in the future or before the received date: refused.
3. **Autocomplete.** Record a third document and start typing *Prov…* in the office box: earlier offices are suggested; "provincial health office" typed in different capitals is still reported as one office.
4. **Progress and problems.** On a forwarded document: *Update progress* → "Being processed". *Record a problem* → type *Missing document*, a follow-up date. The document shows "1 open problem", appears under **Follow-ups due** (when the date arrives) and **Open problems** in *Document Routing*, and on the Paper Trail dashboard.
5. **Return.** *Record return* with a date before the forwarded date: refused. With a valid date: status *Returned to the hospital*, "Turnaround N days" shown, the document moves to *Incoming Documents*.
6. **Cannot close with an open problem.** *Close* → refused until the problem is resolved (*Mark as resolved* with a note). Then *Close*: status *Completed*.
7. **Re-send.** On another returned document use *Forward to Provincial Government* again: a new forwarding starts and the return date clears; the timeline keeps both.
8. **Correct a mistake.** *Correct the details* → change the date forwarded; the timeline records "Changed: date_forwarded", the audit log keeps before/after values.
9. **Registry, filters, report.** Registry search by reference number and by receiving person; filter by office and by "has an open problem". *Paper Trail Report* → pick a date range → summary, by-office table, CSV downloads, Print.
10. **Visibility.** A user in a different hospital department who is not Records/registry staff must not see these documents (unchanged RLS).
11. **Existing records.** Documents created before this change still appear (statuses from the earlier workflow show as e.g. "Approved (earlier workflow)") and can be given a Provincial office and forwarded date through *Correct the details*.

## 3e. Phase 5 — aging, alerts, cron and email

**What it does.** A document ages while it is outstanding at the Provincial Government: from *date forwarded* until *date returned*. Categories (0–2 newly forwarded, 3–5 approaching delay, 6–7 delayed, 8–14 overdue, 15+ critical) and the alert schedule (days 3, 5, 7, 8, 15, editable under System settings → Aging and alerts) use those days. Days are calendar days in the organization timezone, or weekdays only if you turn on *Count working days only*. Alerts go to: the employee who forwarded the document, the head of the originating hospital department, and administrators, as the schedule says. Each alert is sent once per document and step.

**Scheduled job.** `vercel.json` runs `/api/cron/aging` daily at 23:00 UTC (07:00 in Manila; change the cron expression to taste; Vercel's Hobby plan allows one run a day).
1. Generate a secret: `openssl rand -hex 32`, and set it as `CRON_SECRET` in Vercel (Production). Vercel then sends it automatically as `Authorization: Bearer <secret>`.
2. The endpoint **refuses everything** if the secret is missing or shorter than 16 characters, and compares in constant time.
3. Local test: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/aging` (expect JSON with `documents_checked`). Without the header it must answer 401.
4. Or use **Run the aging check now** on the Aging Monitor page (needs the `aging.configure` permission).

**Email (optional).**
1. Create a key at resend.com and verify your sending domain.
2. Set `RESEND_API_KEY` and `EMAIL_FROM` (for example `BPMC Paper Trail <notifications@your-domain.gov>`).
3. System settings → General → tick *Also send notifications by email*, then each user ticks *Also email me* under Notifications → Preferences (email is **opt-in**).
4. Until configured, emails simply stay queued; failed sends retry up to 3 times. Emails about Confidential/Restricted documents never include the title or details.

**Phase 5 test plan** (needs migrations 1–7, 9 and 10, `npm run db:check` green, and at least one document forwarded):
1. *Aging Monitor*: the totals and the five category cards match what you expect from the dates forwarded; the table lists only documents still waiting.
2. Change a document's *date forwarded* to 9 days ago (Correct the details): it moves to **Overdue**. Record its return: it leaves the monitor and its age stops.
3. A document that is recorded but **not forwarded** appears under "Recorded but not yet forwarded" and never raises alerts.
4. Turn on *Count working days only* for Mon–Fri: a document forwarded last Friday shows 1 day on Monday, not 3.
5. Click **Run the aging check now**: alerts appear in Notifications for the right people. Click it again: **no duplicates**. Run the SQL below to see one row per recipient and step.
6. Run the check on a document already 9 days outstanding that never alerted: only the *day 8* alert is created; days 3, 5 and 7 are recorded as `superseded`.
7. Call the cron URL with the right and wrong secret (see above): 200 and 401.
8. With email configured and opted in: the queued notification is emailed once (`email_status` becomes `sent`). A Confidential document's email must not show its title.
9. *Aging Reports*: office and employee tables for a period; both CSV downloads open in Excel; a cell starting with `=` is neutralized.
10. As a user outside the document's hospital department: the monitor, reports and alerts show nothing about it (RLS).

```sql
select threshold_key, delivery, count(*) from aging_notification_logs group by 1, 2 order by 1;
select action, user_name, created_at from audit_logs where action in ('aging.run','aging.notified','aging.run_manual') order by seq desc limit 20;
```

## 3c. Troubleshooting password-reset links

| What you see | Cause | Fix |
|---|---|---|
| No email arrives | Built-in mailer rate limit (a few per hour) or spam folder | Configure custom SMTP; check Supabase → Logs → Auth |
| Link opens the sign-in page with "invalid or expired" | Link already used, older than 1 hour, or opened automatically by an email scanner | Request a new link; open it yourself, once |
| Link opens the sign-in page with no message | Redirect URL not on the allow-list, so Supabase used the Site URL | Add `http://localhost:3000/**` to Redirect URLs |
| Link opens the app, then "Your session has ended" on the password page | Browser blocked the session cookie (different host, e.g. `127.0.0.1` vs `localhost`) | Use the same host in the browser as `NEXT_PUBLIC_APP_URL` / Site URL |
| Password page says it was rejected | Password too weak or equals the old one | Use 12+ characters with a letter and number |

## 4. Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel (framework preset Next.js, Node 20+). `.gitignore` already excludes `.env.local`; never commit real keys.
2. **Environment variables** (Production and Preview). Names and meaning are in `.env.example`:

| Variable | Required | Server-only | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | no (public by design) | browser and server Supabase client |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **yes** | server-side admin operations; bypasses RLS, so it must never get a `NEXT_PUBLIC_` prefix |
| `NEXT_PUBLIC_APP_URL` | yes (production) | no | links in password-reset e-mails and QR codes |
| `CRON_SECRET` | yes (production) | **yes** | authenticates the daily aging job (`openssl rand -hex 32`) |
| `CSP_MODE` | no | yes | `report-only` (default) or `enforce`, see §5 step 8 |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | **yes** | optional e-mail for aging alerts; off when empty |

3. Add the deployed URL in Supabase → Authentication → URL Configuration (Site URL, and `https://your-domain/**` under Redirect URLs).
4. Deploy. `vercel.json` registers the daily job `/api/cron/aging` (23:00 UTC). Vercel sends `Authorization: Bearer $CRON_SECRET`; without a valid secret the endpoint refuses (fail-closed).
5. Run `npm run db:check` against production once (it only reads).

## 5. Release procedure (do these in order; tick each one only when you have actually seen it work)

1. `npm install`
2. `npm run verify` — runs typecheck, lint, the unit tests, the static security audit, and a production build. **Fix anything it reports before going on.** (The author could not run typecheck, lint or build.)
3. Apply all migrations in order (table below), then `npm run db:check`.
4. Run `supabase/tests/smoke.sql` in the SQL Editor. Every row of its result must say `ok = true`. It changes nothing (it rolls back).
5. `npm run setup:admin` to create the single first Super Administrator; then remove `SUPERADMIN_*` from your environment.
6. Work through `docs/TEST_PLAN.md` (workflow, security, responsive) with real accounts for each role.
7. Deploy to Vercel (§4) and repeat the smoke test and a short sign-in / register / forward / report pass on the live URL.
8. **Content-Security-Policy.** It ships in *report-only* mode (nothing is blocked). Open every screen, including the QR scanner and attachment upload/download, with the browser console open. When there are no `Content-Security-Policy-Report-Only` violations, set `CSP_MODE=enforce` and redeploy.

| # | Migration file | Purpose |
|---|---|---|
| 1 | `20261201000100_core_schema` | tables |
| 2 | `…000200_functions` | permission helpers, audit writer |
| 3 | `…000300_rls` | Row Level Security |
| 4 | `…000400_seed` | roles, permissions, defaults |
| 5 | `…000500_integrity_triggers` | append-only history, guards |
| 6 | `…000600_phase2_admin` | administration functions |
| 7 | `…000700_phase3_4_documents` | documents, QR, attachments, private bucket |
| 8 | `…000900_paper_trail_province` | hospital → Provincial Government workflow |
| 9 | `…000950_done_status_and_soft_delete` | DONE status, administrator soft delete |
| 10 | `…001000_phase5_aging` | aging, alerts, reports functions |
| 11 | `…001100_fix_user_directory_privileges` | names visible in reports |
| 12 | `…001200_grant_service_role` | lets the server key use the tables (fixes `permission denied for table departments` seen in `db:diagnose`) |
| 13 | `…001300_provincial_departments` | new **Provincial Departments** module: managed list + dropdown on the register, forward and correct forms; adds permissions `provincial_departments.view` / `.manage`; copies every office already typed on existing papers into the list |
| 14 | `…001400_auto_return_on_problem` | recording a problem on a paper that is at the Provincial Government now **returns it to the hospital automatically** (replaces `log_issue`; the problem stays open until resolved) |
| 15 | `…001500_move_within_province` | **Update progress → "Passed on to another Provincial department"**: changes the paper's current Provincial office without resetting the date forwarded or the waiting clock; recorded in the timeline and audit trail |

(Migration 8 of the original numbering was a discarded draft and does not exist.)

**Security measures in place** (details and limits in `SECURITY.md`): server-side authorization on every Server Action and API route (checked by `npm run audit:security`), Row Level Security on every table, append-only audit/history tables, soft delete only, private attachment storage with type/size limits and signed URLs, login and password-reset throttling, security headers, and a nonce-based Content-Security-Policy.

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

### 3h. Provincial Departments test plan (needs migrations 1–13; `npm run db:check` green)
1. Sign in as Admin or Super Admin: **Provincial Departments** appears under Administration. Existing offices that were typed on earlier papers are already listed (copied once by migration 13).
2. *Add provincial department*: name only is enough. Adding a duplicate name (any capitalisation) is refused with a clear message.
3. Records Officer: *Record a document* → "Forwarding to the Provincial Government" shows a **dropdown** of active entries only. Deactivate one entry and confirm it disappears from the dropdown (existing papers keep showing its name).
4. A paper's page: *Forward / change office* and *Correct the details* both use the dropdown. A paper whose office is not on the list still shows its current office as the first choice, so editing never blanks it.
5. Rename an entry that no paper uses: allowed. Rename one that papers use: refused ("used by N paper(s)").
6. Staff / Department Head can see the list read-only but have no Add/Edit controls; calling the save action directly is refused by the database.
7. Audit Trail shows `provincial_departments.insert/update` entries with your name.
