# Requirements checklist

Legend: ✅ built · 🔎 verified here (how) · ⚠️ built but **not executable in this environment** · ⬜ not started

**Two separate questions are tracked, and they are never merged:**
- **Status** = is the work implemented? Values: **Done** (implemented and closed by the owner) · **Built** (implemented, not yet closed) · **Superseded** (replaced by a later decision; the database objects remain) · **Deferred** (consciously postponed) · **On hold** · **Not started**.
- **Verification** = has it been *run*? Static checks and unit tests are recorded as such. Nothing is called verified unless it was actually executed: SQL against a real database and anything in a browser are **not verified** until the owner runs them.

> **Nothing in this project has been built or run by the author** (the owner has confirmed Phase 1 login works after applying migration 6). The sandbox has no network and no Postgres, so
> `npm install`, `npm run build`, `typecheck`, `lint`, all SQL and all browser behaviour are unexecuted. Run those first.

## Phase summary

| Phase | Status | Verification | Notes |
|-------|--------|--------------|-------|
| 1 — Foundation | Built | Partly: static checks + login-logic tests. Owner reports login works after migration 6. SQL/browser not verified. | Phases are marked **Done** only when the owner closes them. |
| 2 — Administration | Built — one open defect | Static checks only. SQL/browser not verified. | Department creation failure: owner's `db:diagnose` (11 Dec 2026) shows the database function now CREATES a department; the remaining failures were the server key being refused on tables (`permission denied for table departments`). Fix written (migration 12), **not yet confirmed by a re-run**. Whether the in-app form now saves is also unconfirmed. |
| **3 — Paper Trail** | **Done** (re-scoped to hospital → Provincial Government, closed 6 Dec 2026) | **Partly verified:** static checks + 20 unit tests passed. **Not verified:** migration 9 and all SQL against a live database; every screen in a browser; build/typecheck/lint. | See the Phase 3 section for scope, exceptions and the separate verification table. |
| 4 — QR tracking | Built | Static checks + parsing tests only. SQL/camera/browser not verified. | Not part of this update. |
| 5 — Aging, reports, cron, email | Built — awaiting owner acceptance (rebased on the re-scoped Phase 3) | **Partly verified:** static checks, 58 unit/model tests, a SQL-to-TypeScript field-consistency check, a badge-contrast check. **Not verified:** migration 10 and all SQL on a live database; the cron job; email delivery; every screen in a browser; build/typecheck/lint. | Not marked Done: only the owner closes a phase. See the Phase 5 section. |
| DONE status + admin soft delete (migration 9b) | Built — awaiting owner acceptance | **Partly verified:** static checks (162 files) + 7 new unit tests. **Not verified:** migration 9b and all SQL against a database, RLS per role, browser. | Added after Phase 5; see section below. |
| 6 — Audit trail UI, reports, charts | Built — awaiting owner acceptance | **Partly verified:** static checks (173 files), 47 unit tests, and the PDF writer was checked with `qpdf --check` and `pdftotext`. **Not verified:** every screen in a browser, all queries against a live database, RLS per role, `npm install/typecheck/lint/build`. | See Phase 6 section. No new migration. |
| 7 — Hardening and release | Built — awaiting owner acceptance | **Partly verified:** static security audit (788 checks, and shown to fail on 8 planted defects), 57 unit tests, SQL smoke test written. **Not verified:** `npm install/typecheck/lint/build`, CSP in a browser, throttling against a database, the smoke test, responsive and security testing on a running system. | Release files that were missing were added (see Phase 7 section). |

## Phase 1 — Foundation  (built; 1 defect found and fixed during Phase 2)

| Item | Status |
|------|--------|
| Project scaffold, config, `.env.example`, Vercel-compatible setup | ✅ ⚠️ build not run |
| 23-table schema, constraints, indexes (migrations 1) | ✅ ⚠️ SQL never executed |
| Auth helpers, RLS on every table, column grants, append-only + guard triggers, audit writer, tracking numbers (migrations 2–5) | ✅ ⚠️ SQL never executed |
| Login, middleware protection, super-admin bootstrap script, responsive shell, dashboard, notifications, profile | ✅ ⚠️ not rendered; **no 320/375/768/1024/1440px testing** |
| **Defect fixed:** the session query embedded `roles` and `user_departments` without naming the foreign key. Both tables have several relationships to `profiles`, so PostgREST would have rejected it and every login would have failed. | ✅ fixed (explicit `!constraint` hints) |

## Phase 2 — Administration

| Item | Built | Verification here |
|------|:----:|-------------------|
| **Departments**: list (search, status filter, pagination), create, edit, activate/deactivate, assign head, add/remove members, personnel list, document statistics (live counts) | ✅ | ⚠️ not run |
| Department rules in SQL: unique name/code, head must be active and becomes a member, cannot deactivate while holding active documents, head cannot be removed from their department | ✅ | ⚠️ |
| **Users**: directory (search, role/department/status filters, pagination), create (initial password generator, forced change at first sign-in), edit, multi-department + primary, activate/deactivate (also blocks sign-in at the auth layer), detail page with login history, activity, assigned/handled document counts | ✅ | ⚠️ |
| Scope rules in SQL: only Super Admins touch Administrator accounts; others manage only users in departments they manage; no self-deactivation; last active Super Admin protected; admin_* functions re-check the actor's permission in the database | ✅ | ⚠️ |
| Secure password reset: forgot-password page (no account enumeration), admin-triggered reset, emailed-link handler, choose-password page, forced first-login change | ✅ | ⚠️ needs SMTP + email template (README §1) |
| **Roles & permissions**: role list, per-role permission matrix (sensitive permissions flagged), per-user overrides editor; Super Administrator only, enforced in SQL | ✅ | ⚠️ |
| **System settings**: organization, timezone, tracking prefix/length with live example, default priority, transfer acceptance, working days, email toggle; document categories CRUD; aging thresholds (ranges derived so they can't overlap or leave gaps); notification schedule | ✅ | ⚠️ |
| Own-profile editing (name, contact) restricted by RLS + column grant | ✅ | ⚠️ |
| Audit attribution: service-role admin operations are recorded against the real actor (`app.actor_id` + `current_actor()`) | ✅ | ⚠️ |
| Confirmation dialogs for destructive actions, toasts, loading/empty/error states, server-side Zod validation on every action | ✅ | 🔎 syntax only |

### Fix after first report: password-reset link did not work
- The reset request carried no redirect URL and used a flow whose tokens arrive in the URL **fragment**, which server code cannot read, so the default Supabase email could not complete. Added `/auth/callback` plus a fragment handler (also mounted on the login page for links that land on the Site URL), explicit `redirectTo` on both reset senders, readable messages for expired/used links, and a more reliable cookie hand-off in `/auth/confirm`. ⚠️ Not testable here: requires a live Supabase project and a delivered email.

### Checks that were run
- 🔎 107 TS/TSX files: syntax parses; every `@/` import resolves.
- 🔎 All 3 PostgREST foreign-key hints used in code match constraints defined in the migrations; no ambiguous embeds remain.
- 🔎 All 14 `rpc()` calls pass exactly the parameter names their SQL functions declare.
- 🔎 Every `"use server"` module exports only async functions.
- 🔎 SQL structure: balanced parentheses and `$$` blocks in all 6 migrations; all 23 tables have RLS enabled.
- 🔎 Permission catalog: SQL seed (43) and `lib/permissions/keys.ts` match exactly.

### Deliberately deferred
- **Profile photo and organization logo** → Phase 3 (they need Supabase Storage, which is set up with attachments).
- **Custom (extra) roles** — the five spec'd roles are fixed; their permissions are configurable.
- **Email change** for existing users — email is immutable after creation (safer; avoids auth/profile drift).
- **Department "performance"** metrics → Phase 5 (needs aging data).

## Phase 3 — Paper Trail, RE-SCOPED: documents forwarded to the Provincial Government  ·  Status: DONE

| | |
|---|---|
| **Overall status** | **Done** — implemented as re-scoped; marked complete 6 Dec 2026 |
| **Verification status** | **Partly verified** (static checks and unit tests only). **Not verified:** live database, browser, build. |
| **Exceptions to "Done"** | (1) The earlier internal-routing requirements (assign, approve, department-to-department transfers, custody history, work queues for those) are **Superseded** by the owner's clarification, not built on. (2) As-you-type search *suggestions* remain **Deferred** (optional in the original spec). (3) Registry filters from the earlier build that make no sense for this process (assignee, department custody) were dropped; the filters in the table below replace them. |

The owner clarified that this is a **hospital**, and the Paper Trail tracks documents the hospital **forwards to the Provincial Government** and waits to get back. It is not an internal routing / approval / task system. Phase 3 was adjusted accordingly (other phases untouched).

**Kept (no data or structure removed):** every table, column, migration (1–7) and existing record; the tracking number, QR code, attachments, audit trail and RLS visibility rules; the earlier internal-routing SQL functions (they remain in the database, unused by the screens).
**Reused for the new fields:** `title`, `description`, `reference_number`, `recipient` (= receiving Provincial Government office), `status`, `remarks`, `date_received`, and the transaction log (`forwarded`, `returned`, `status_changed`, `remarks_added`, `edited`, `completed`).
**Added (migration 9, additive only, all nullable):** `documents.date_forwarded`, `documents.date_returned`, `documents.provincial_contact`; table `document_issues` (problems / follow-ups, resolved never deleted); view `paper_trail_v`; eight service-role functions.
**Removed from the screens:** forward-between-departments, receive/accept/reject transfers, assign to employee, approval requests and decisions, return-for-correction, department custody history. Existing statuses from that workflow are still displayed and labelled "(earlier workflow)".

| Status | Item | Built | Verification here |
|--------|------|:----:|-------------------|
| Done | Record a document, optionally forwarding it in the same step (title/description, reference no., category, hospital department, Provincial office with suggestions, receiving person, date forwarded, remarks) | ✅ | ⚠️ SQL never executed |
| Done | Forward / re-forward, record return (date returned), progress note, close (blocked while a problem is open), correct details with before/after audit | ✅ | ⚠️ |
| Done | Problems and follow-ups: record, follow-up date, resolve with a note | ✅ | ⚠️ |
| Done | Dashboard: waiting at the Province (oldest), returned, not yet forwarded, open problems, follow-ups due, completed | ✅ | 🔎 summary logic unit-tested |
| Done | Registry / Incoming (returned) / Outgoing (still with the Province): search, office, status, date and problem filters, sorting, pagination | ✅ | ⚠️ |
| Done | Document Routing = follow-up queue; Accountability = per-office summary | ✅ | 🔎 summary logic unit-tested |
| Done | Paper Trail Report: period, summary, by office, document list, CSV (documents / offices), print | ✅ | 🔎 CSV escaping tested; ⚠️ pages not rendered |
| Done | Clear message instead of a blank page if migration 9 is missing | ✅ | ⚠️ |

**Checks run for this change:** 🔎 152 TS/TSX files parse and every import resolves (after removing the unused UI); 🔎 all 8 new database calls match the SQL signatures and the `db:check` probes match too; 🔎 every column the screens select exists in `paper_trail_v`; 🔎 the new functions only set statuses/actions the existing CHECK constraints already allow (so no old constraint was touched); 🔎 migration 9 contains no destructive statements; 🔎 20 unit tests of status labels, dashboard counts, per-office grouping and timezone-correct "today" (plus 27 earlier tests covering the CSV export used by the report). **Not run:** the SQL itself, `npm install/typecheck/lint/build`, any browser test.

**Decisions to confirm:** (1) "Incoming" = documents *returned* by the Province and "Outgoing" = documents *still with* the Province (sidebar names unchanged). (2) Anyone holding `documents.register`, `edit`, `forward` or `update_status` and able to see the document may update its trail; there is no assignment or approval gate. (3) Provincial offices are free text with suggestions, not a managed list.

### Phase 3 verification status (kept separate from the implementation status above)

| Verification | Result |
|--------------|--------|
| Static: all TypeScript parses; every import resolves | 🔎 Passed (152 files) |
| Static: database calls match SQL signatures; screens use only columns that exist in `paper_trail_v`; no destructive SQL in migration 9; no old CHECK constraint touched | 🔎 Passed |
| Unit tests: status labels, dashboard counts, per-office grouping, timezone-correct "today" | 🔎 20 passed |
| Migration 9 and all new SQL functions executed against a real database | ⚠️ **Not verified** |
| Row Level Security / permissions behave as intended for each role | ⚠️ **Not verified** |
| Screens rendered and exercised in a browser (forms, dialogs, filters, report, CSV, print) | ⚠️ **Not verified** |
| `npm install`, `typecheck`, `lint`, `build` | ⚠️ **Not run** (sandbox has no network) |
| Owner acceptance using the 11-step plan in README §3d | ⬜ Pending |

### Open items outside this change
- **Department creation / server key privileges** (owner's diagnostic, 11 Dec 2026): `admin_save_department` works; reading, deleting and auditing through the server key failed with permission denied. Migration `20261201001200_grant_service_role.sql` grants the server key table access. **Open until you apply it, re-run `npm run db:diagnose` (all ✔) and create a department in the app.** Side effect while unfixed: the login/reset throttle (which reads the audit trail with the server key) fails open, i.e. is effectively off.
- **Phase 5 (aging)** *(updated)*: at the time of the Phase 3 re-scope this was on hold. It has since been rebased on this workflow (age from *date forwarded*, stopping at *date returned*); see the Phase 5 section. Nothing in Phase 3's own code or migration 9 was changed by that.

## Phase 5 — Aging, reports, alerts, cron, email  ·  Status: BUILT (awaiting owner acceptance)

Rebased on the re-scoped Phase 3: a document ages while it is **outstanding at the Provincial Government** (date forwarded → date returned). Plan: `docs/PHASE5_PLAN.md`. Replaces an earlier unapplied draft (migration "0800", which aged every document from the day received); the new migration is `…1000_phase5_aging.sql` and depends on migration 9.

| | |
|---|---|
| **Overall status** | **Built** — not marked Done (only the owner closes a phase) |
| **Verification status** | **Partly verified** (static checks and unit/model tests only). **Not verified:** live database, cron, email delivery, browser, build. |

| Status | Item | Built | Verification here |
|--------|------|:----:|-------------------|
| Built | **Aging calculations** in SQL: days outstanding at the Province, total age, time in current stage, category from the configured thresholds; calendar days in the organization timezone or working days; stops at the date returned | ✅ | 🔎 model test of the rules (17); ⚠️ SQL never executed |
| Built | **Aging dashboard and monitor** (`/aging-monitor`): totals and five category cards, distribution and by-office charts, longest waiting, recently overdue, by office, by employee who forwarded, recorded-but-not-forwarded list, filterable/sortable/paginated table, last-run line | ✅ | 🔎 payload shaping tests (14); 🔎 every field the page reads is produced by the SQL (checked); ⚠️ not rendered |
| Built | **Reports** (`/reports/aging`): by Provincial office and by hospital employee who forwarded, period filter, CSV export, print | ✅ | 🔎 CSV escaping tests; 🔎 report columns match the SQL; ⚠️ not rendered |
| Built | **Threshold alerts**: `process_aging_notifications()` — one transaction under an advisory lock; highest due step per document; recipients per schedule; once per document/step/recipient; late runs record lower steps as `superseded`; confidential titles masked; audit entries | ✅ | 🔎 model test of step and recipient rules; ⚠️ SQL never executed |
| Built | **Scheduled processing**: `vercel.json` daily cron → `/api/cron/aging`, bearer `CRON_SECRET`, fails closed, constant-time compare | ✅ | 🔎 auth tests (fail-closed, wrong/short/missing secret); ⚠️ cron never run |
| Built | **Email notifications**: queue on `notifications`, Resend sender, 3 retries, opt-in per user plus organization switch, no title for Confidential/Restricted, HTML and header injection escaped | ✅ | 🔎 template/escaping tests; ⚠️ no email was sent |
| Built | **Notification preferences** (in-app / email) on the Notifications page | ✅ | ⚠️ not rendered |
| Built | **Manual "Run the aging check now"** (needs `aging.configure`) | ✅ | ⚠️ not run |
| Built | `npm run db:check` extended for migration 10 | ✅ | 🔎 syntax; probe parameters match the SQL |
| Built | Alert-recipient labels in the aging settings reworded for this workflow (text only; schedule keys unchanged) | ✅ | 🔎 syntax |

### Phase 5 verification status (kept separate)

| Verification | Result |
|--------------|--------|
| TypeScript parses; all imports resolve | 🔎 Passed (157 files) |
| SQL ↔ TypeScript consistency: view columns, dashboard JSON fields, report columns, CSV columns, all `rpc()` parameter names, `db:check` probes | 🔎 Passed (17 checks) |
| Unit and model tests: dashboard shaping (14), CSV/cron/email (27), age/step/recipient model (17) | 🔎 58 passed |
| Category badge text contrast (default colours and any administrator-chosen colour) | 🔎 Passed (found and fixed a 2.8:1 defect in my first helper) |
| Migration 10 executed against a real database | ⚠️ **Not verified** |
| Row Level Security of the new view/functions for each role | ⚠️ **Not verified** |
| Cron endpoint called with the real secret; email sent through Resend | ⚠️ **Not verified** |
| Screens rendered and used in a browser | ⚠️ **Not verified** |
| `npm install`, `typecheck`, `lint`, `build` | ⚠️ **Not run** (sandbox has no network) |
| Owner acceptance using the 10-step plan in README §3e | ⬜ Pending |

### Decisions to confirm
1. Categories and alerts use **days outstanding at the Provincial Government**, not days since receipt.
2. The "department report" is by **receiving Provincial office**; the "employee report" is by **hospital staff who forwarded**. Internal department and assignee aging ended with the internal workflow.
3. A late first run sends only the **highest** due step (lower ones are recorded as superseded) instead of flooding people.
4. Email is **opt-in** per user and also needs the organization-wide email setting.
5. Alert recipients: schedule key `assignee` = the employee who forwarded it; `department_head` = head of the originating hospital department; `admins` = Super Administrators and Administrators of that department.

### Not done
- **Deferred:** reminders when a *problem's follow-up date* arrives (the date is shown on the dashboards and queue, but no alert is sent); an aging-category badge on the document page (Phase 3's page was deliberately left untouched); PDF export of the aging reports (Phase 6); a holiday calendar for working days; per-type muting in the preferences.
- **If you had already applied the earlier migration "0800"**, run `…1000` anyway: it drops and recreates only that draft's own objects.

## Phase 3 (original internal-routing build) · Phase 4 — QR tracking

> The Phase 3 rows below describe the earlier internal-routing implementation and are **superseded** by the section above (their UI was replaced; their database objects remain). The Phase 4 (QR) rows are unchanged and still apply.


| Status | Item | Built | Verification here |
|--------|------|:----:|-------------------|
| Done — reused (tracking number, QR record and audit now come through `register_provincial_document`, which calls `register_document` unchanged) | **Registration** (incoming / outgoing): unique concurrency-safe tracking number, QR record created in the same transaction (no duplicate document rows), initial aging row, audit | ✅ | ⚠️ SQL never executed |
| Superseded — replaced by the registry / Incoming / Outgoing lists in the table above | **Registry** with search (tracking no., title, subject, reference, sender, recipient), filters (status, priority, category, department, assignee, open/closed, date range), sorting, pagination; **Incoming** and **Outgoing** views | ✅ | ⚠️ |
| Superseded — internal forwarding, receiving, assigning and approvals were removed from the screens (database functions kept) | **Routing**: forward → receiving department confirms → custody moves; optional accept/reject (setting); assign / reassign; status; approvals (requester ≠ approver); return for correction; release / complete / archive; remarks; edits with before/after audit | ✅ | ⚠️ |
| Superseded — the same guarantees apply to the new functions (transaction record, audit, atomic), but without notifications, aging history or responsibility checks | Every transition writes a permanent transaction record, maintains aging history, notifies the right people, and audits — atomically, with the permission **and responsibility** re-checked in SQL | ✅ | ⚠️ |
| Superseded — replaced by the simpler timeline; aging history, custody history and the per-document accountability panel were removed from the screen | **Timeline**, **aging history**, **custody history**, **accountability** panel per document + organization-wide accountability list | ✅ | ⚠️ |
| Superseded — replaced by the follow-up queue (Document Routing) | **Work queues** (waiting to be received, awaiting my approval, assigned to me, department inbox) and Paper Trail hub | ✅ | ⚠️ |
| Done — unchanged and used by the re-scoped document page | **Attachments**: private bucket, signed one-time upload (browser → storage, never through the server), size/type validated by the browser, by Storage, and again from Storage's own metadata before recording; signed 60-second downloads; soft delete retained for audit | ✅ | ⚠️ needs bucket from migration 7 |
| Done — still used (`loadNames`) to show who recorded each step | Names across departments via `user_directory` (only people the viewer legitimately encounters) | ✅ | ⚠️ |
| Phase 4 — not part of this update | **QR**: random 128-bit token (never document data), PNG download, printable A4 tracking sheet and 90×50 mm label, `/t/<token>` route (sign-in → RLS decides → scan logged → open; denial audited), optional public basic-status page (global switch + per-document approval, never confidential/restricted) | ✅ | ⚠️ |
| Phase 4 — not part of this update | **Mobile scanner** (camera via html5-qrcode, manual tracking-number fallback) and QR scan history per document + per user | ✅ | ⚠️ camera needs https/localhost |
| Done — tooling (extended for migration 9) | `npm run db:check`: lists exactly which migration is missing | ✅ | 🔎 syntax; probe parameters match SQL |

### Checks that were run for Phases 3–4
- 🔎 135 TS/TSX files parse; all `@/` imports resolve.
- 🔎 All 35 `rpc()` calls (18 of them document workflow) pass exactly the parameter names the SQL declares; the `db:check` probe list matches too.
- 🔎 Permission map, validation schema, UI dialogs and page flags cover the same 12 workflow actions.
- 🔎 SQL: balanced `$$`/parentheses in all 7 migrations; all 23 tables have RLS.
- 🔎 28 logic tests pass (aging math incl. the spec's Dec 1 → Dec 8 = 7 days; default thresholds; QR-URL and tracking-number parsing, including rejection of malformed/hostile input).
- 🔎 Total age cannot reset: no function in migration 7 updates `date_received`, and a trigger independently rejects changes to it.
- 🔎 Session login logic: 9 tests including a reproduction of the reported login bug and its fix.

### Deliberately not done yet
- **Deferred** — Search *suggestions* (as-you-type) — filters and full-text-style search are in; suggestions deferred.
- **Deferred to Phase 5** — Aging **category filter** and the aging dashboard/monitor, notifications at day 3/5/7/8/15, cron → Phase 5 (aging *history* and per-document category badge are in).
- ~~Deferred to Phase 6~~ — QR Scan Report page: now built (Phase 6).
- **Deferred** — Replacing an attachment is "remove + attach"; no in-place versioning.
- **Known limitation** — Dates entered on the registration form use the browser's timezone.

## DONE status and administrator-only Delete Paper  ·  Status: BUILT (awaiting owner acceptance)

| Requirement | Implementation | Verification |
|---|---|---|
| Status DONE in status options, All Documents, Details, Dashboard, Paper Trail, reports/filters | ✅ constraint + labels + badge + counts + report status filter + CSV | 🔎 static + unit; ⚠️ not run |
| Manual only; never automatic | ✅ only `mark_document_done` sets it | ⚠️ not run |
| Confirmation text "Are you sure you want to mark this document as DONE?" | ✅ | ⚠️ not seen in browser |
| Records doc ID, previous/new status, user name, department, timestamp, remarks | ✅ `document_transactions` snapshot columns (+ audit log) | ⚠️ not run |
| Regular users cannot delete; enforced in backend/API/database | ✅ server action role check + SQL role check; hard DELETE blocked by trigger; no RLS delete path | ⚠️ not run against a database |
| Delete confirmation text as specified; reason required; soft delete with admin id, name, time | ✅ | ⚠️ not seen in browser |
| History/audit kept, no cascade; deleted excluded from lists and counts | ✅ `can_access_document` false for deleted; QR page excludes | ⚠️ not run |
| Deleted Papers section for admins; admin-only logged restore | ✅ `/deleted-papers` | ⚠️ not run |
| Migration `20261201000950_…sql` executed | ⬜ **Not executed** | ⚠️ |

## Phase 6 — Audit trail UI, reports, analytics  ·  Status: BUILT (awaiting owner acceptance)

| Requirement | Implementation | Verification |
|---|---|---|
| Audit Trail screen: filters (date, module, department, action, person, record), pagination, before/after values, IP | ✅ `/audit-trail` | 🔎 filter logic unit-tested; ⚠️ screen not seen |
| Audit visibility by permission; append-only | ✅ existing RLS `audit_select` + triggers (unchanged) | ⚠️ not run against a database |
| Audit export (CSV), permission-gated, itself audited, credentials masked | ✅ | 🔎 redaction tested; ⚠️ route not run |
| Reports: Incoming, Outgoing, Department, Pending, Completed, Overdue, Critical, User Activity, Routing, Accountability, QR Scan, Monthly, Annual | ✅ 13 reports in `lib/reports/catalog.ts` | 🔎 loaders tested against a fake client (filters, tz, paging, tallies); ⚠️ not against real data |
| Document Aging, Paper Trail and Audit Trail reports | ✅ existing screens linked from the hub | as before |
| Filters: date range, department, employee | ✅ | 🔎 query construction tested |
| CSV export | ✅ formula-injection-safe, BOM | 🔎 |
| PDF export (org name, period, filters, generated time, page numbers) | ✅ own writer, no dependency | ✅ file structure checked with `qpdf --check`; text read back with `pdftotext` ✅. No logo (text header only). Western characters only |
| Print-friendly | ✅ print CSS hides menus, landscape | ⚠️ not seen in a browser |
| Analytics charts | ✅ server-rendered SVG with text alternatives | ⚠️ not seen |
| Logo in report header | ⬜ not done (no logo is stored in settings) | — |
| Rendered in a browser; run against a live database; RLS per role | ⬜ | ⚠️ **Not verified** |

## Phase 7 — Hardening and release  ·  Status: BUILT (awaiting owner acceptance)

| Item | Implementation | Verification |
|---|---|---|
| **Defect found:** `.env.example`, `.gitignore`, ESLint config were missing from the delivered project (README told you to copy `.env.example`) | ✅ created; `.gitignore` excludes `.env.local` | 🔎 checked by the audit script |
| Global error screen | ✅ `app/global-error.tsx` | ⚠️ not seen |
| Login throttle (5/account, 20/IP per 15 min) and reset throttle (3/address, 10/IP per hour) | ✅ counted from the audit trail; fails open if the count fails | 🔎 rules unit-tested; ⚠️ database counting not run |
| Content-Security-Policy (nonce; no inline/eval scripts in production) | ✅ ships **report-only**; `CSP_MODE=enforce` after a clean browser pass | 🔎 policy builder unit-tested; ⚠️ **middleware wiring and every screen unverified in a browser** |
| Extra headers (COOP, cross-domain policy) | ✅ | ⚠️ not seen |
| Static security audit `npm run audit:security` (Server Actions and routes authorize; no secret in client code or `NEXT_PUBLIC_`; every table has RLS; SECURITY DEFINER sets search_path; no `.env` shipped) | ✅ | ✅ run: 788 checks, 0 problems; ✅ proven to catch 8 planted defects |
| `npm test` (57 tests shipped in `tests/`), `npm run verify` | ✅ | ✅ tests run here; ⚠️ `verify` (typecheck/lint/build) not run |
| Database smoke test `supabase/tests/smoke.sql` (RLS on, anon blocked, history tamper-proof, functions locked, bucket private, stranger sees nothing) | ✅ written, rolls back | ⚠️ **not executed** |
| Release docs: README §4–5, `SECURITY.md`, `docs/TEST_PLAN.md` | ✅ | n/a |
| Responsive testing | ⬜ plan written (`docs/TEST_PLAN.md` D) | ⚠️ **not performed** |
| Security testing (penetration, dependency scan) | ⬜ checklist written (C) | ⚠️ **not performed** |
| Build verification, Vercel deployment | ⬜ procedure written (README §5) | ⚠️ **not performed** |

## Dashboard redesign (owner request, 11 Dec 2026)  ·  Status: BUILT (awaiting owner acceptance)

No migration and no new table: everything reads the existing view `document_aging_v` (Phase 5), `departments` and `document_transactions`, through the signed-in user's client (RLS applies). The short-lived Cards/List toggle from earlier the same day is replaced by this dashboard.

| Requirement | Implementation | Verification |
|---|---|---|
| 6 summary cards with real counts that open the matching filtered list | ✅ Total, Pending, In progress, Done/completed, Returned/with issues, Overdue; one rule per card in `lib/dashboard/groups.ts` (hover text states it) | ✅ test proves each card's database filter selects exactly the same rows as its row rule; ✅ card count = filtered-list total (against a fake database) |
| Monitoring table: tracking no., title, originating department, date forwarded, status, last update, age/days pending, actions; search, department/status/date filters, sorting, pagination, view details | ✅ `components/dashboard/monitor-table.tsx` | ✅ filters/sort/paging tested against a fake database; ⚠️ not seen in a browser |
| Charts: status doughnut, forwarded per month, by department, pending vs completed | ✅ from database rows (first 10,000 documents; a notice appears beyond that) | ✅ aggregation unit-tested; ⚠️ drawing not seen |
| Recent activity from document history (action, tracking no., user, time) | ✅ | ✅ logic tested; ⚠️ not seen |
| Aging and follow-up: approaching, follow-up due, overdue, unresolved issues | ✅ uses the Phase 5 aging bands (`approaching_delay`, `delayed`, `overdue`, `critical`); nothing hardcoded about days | ✅ tested; ⚠️ not run on real aging data |
| Role-based; never exposes unauthorized data | ✅ no service-role client on this page; RLS only; `dashboard.view` permission unchanged | ⚠️ RLS per role **not tested** |
| Loading, empty, error states; refresh | ✅ `loading.tsx`, `error.tsx`, in-page warnings, empty messages, auto-refresh every 60 s while the tab is visible | ⚠️ not seen |
| Responsive desktop/tablet/mobile | ✅ grid breakpoints, table scrolls inside its card | ⚠️ **not tested on any screen** |
| `npm run typecheck`, `lint`, `build` | ⬜ | ⚠️ **not run** (no network to install dependencies). A partial TypeScript check of the new data/logic modules (`lib/dashboard/*`) found no type errors; the React components and pages were not type-checked |

Definitions (also shown on each card): **Pending** = Registered, Received, Forwarded or Pending; **In progress** = Under Review; **Done/completed** = DONE or Completed; **Returned/with issues** = Returned or has an open problem (open papers only); **Overdue** = waiting at the Province in the Overdue or Critical band. Cards overlap on purpose (a paper can be pending and have an issue); only Total counts everything.

## MySQL conversion — CANCELLED by owner (12 Dec 2026): staying on Supabase. Phase M1 work archived outside the project.

## Remaining phases
- ◼ **Phase 5 — Built, awaiting owner acceptance** Aging calculations, monitor, employee/department reports, cron + notifications, email (see the Phase 5 section)
- ◼ **Phase 6 — Built, awaiting owner acceptance** Audit trail UI + CSV, 13 reports with CSV/PDF/print, charts (see the Phase 6 section)
- ◼ **Phase 7 — Built, awaiting owner acceptance** Rate limiting, CSP, security audit, tests, release docs. The testing the spec lists for Phase 7 (responsive, security, database, workflow, build, deployment) is **written as a plan but has not been performed**.

## Defect found by the owner: "permission denied for function can_see_user_name" (Aging reports)
- **Status:** fix written as migration `20261201001100_fix_user_directory_privileges.sql` (a caller-only wrapper `can_i_see_user_name` + the `user_directory` view recreated on it). **Verification:** ⚠️ not executed; the owner must run the migration and reopen the Aging reports. The other functions used by `document_aging_v` / `paper_trail_v` were checked in the SQL and are already executable by signed-in users.

## Known limitations
- Non-super Administrators' department scope in the UI uses *membership*; the SQL functions use `manages_department()` (head, or Administrator-role member) and are the authority, so a mismatch produces a clear refusal rather than a leak.
- `has_permission(uid, perm)` is callable by any signed-in user for any `uid` (permission probing). Low risk; tighten in Phase 7.
- No login rate limiting beyond Supabase Auth's built-ins; no CSP header yet.
- A user's access token stays valid until it expires (≤ 1 hour) after deactivation, but every request re-checks `is_active` and RLS denies everything, so access ends immediately in practice.
- Dependency versions are caret ranges, never installed together; commit the lockfile after the first install.
