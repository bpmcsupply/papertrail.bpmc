# Requirements checklist

Legend: ✅ built · 🔎 verified here (how) · ⚠️ built but **not executable in this environment** · ⬜ not started

> **Nothing in this project has been built or run by the author** (the owner has confirmed Phase 1 login works after applying migration 6). The sandbox has no network and no Postgres, so
> `npm install`, `npm run build`, `typecheck`, `lint`, all SQL and all browser behaviour are unexecuted. Run those first.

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

## Phase 3 — Paper trail  ·  Phase 4 — QR tracking

| Item | Built | Verification here |
|------|:----:|-------------------|
| **Registration** (incoming / outgoing): unique concurrency-safe tracking number, QR record created in the same transaction (no duplicate document rows), initial aging row, audit | ✅ | ⚠️ SQL never executed |
| **Registry** with search (tracking no., title, subject, reference, sender, recipient), filters (status, priority, category, department, assignee, open/closed, date range), sorting, pagination; **Incoming** and **Outgoing** views | ✅ | ⚠️ |
| **Routing**: forward → receiving department confirms → custody moves; optional accept/reject (setting); assign / reassign; status; approvals (requester ≠ approver); return for correction; release / complete / archive; remarks; edits with before/after audit | ✅ | ⚠️ |
| Every transition writes a permanent transaction record, maintains aging history, notifies the right people, and audits — atomically, with the permission **and responsibility** re-checked in SQL | ✅ | ⚠️ |
| **Timeline**, **aging history**, **custody history**, **accountability** panel per document + organization-wide accountability list | ✅ | ⚠️ |
| **Work queues** (waiting to be received, awaiting my approval, assigned to me, department inbox) and Paper Trail hub | ✅ | ⚠️ |
| **Attachments**: private bucket, signed one-time upload (browser → storage, never through the server), size/type validated by the browser, by Storage, and again from Storage's own metadata before recording; signed 60-second downloads; soft delete retained for audit | ✅ | ⚠️ needs bucket from migration 7 |
| Names across departments via `user_directory` (only people the viewer legitimately encounters) | ✅ | ⚠️ |
| **QR**: random 128-bit token (never document data), PNG download, printable A4 tracking sheet and 90×50 mm label, `/t/<token>` route (sign-in → RLS decides → scan logged → open; denial audited), optional public basic-status page (global switch + per-document approval, never confidential/restricted) | ✅ | ⚠️ |
| **Mobile scanner** (camera via html5-qrcode, manual tracking-number fallback) and QR scan history per document + per user | ✅ | ⚠️ camera needs https/localhost |
| `npm run db:check`: lists exactly which migration is missing | ✅ | 🔎 syntax; probe parameters match SQL |

### Checks that were run for Phases 3–4
- 🔎 135 TS/TSX files parse; all `@/` imports resolve.
- 🔎 All 35 `rpc()` calls (18 of them document workflow) pass exactly the parameter names the SQL declares; the `db:check` probe list matches too.
- 🔎 Permission map, validation schema, UI dialogs and page flags cover the same 12 workflow actions.
- 🔎 SQL: balanced `$$`/parentheses in all 7 migrations; all 23 tables have RLS.
- 🔎 28 logic tests pass (aging math incl. the spec's Dec 1 → Dec 8 = 7 days; default thresholds; QR-URL and tracking-number parsing, including rejection of malformed/hostile input).
- 🔎 Total age cannot reset: no function in migration 7 updates `date_received`, and a trigger independently rejects changes to it.
- 🔎 Session login logic: 9 tests including a reproduction of the reported login bug and its fix.

### Deliberately not done yet
- Search *suggestions* (as-you-type) — filters and full-text-style search are in; suggestions deferred.
- Aging **category filter** and the aging dashboard/monitor, notifications at day 3/5/7/8/15, cron → Phase 5 (aging *history* and per-document category badge are in).
- QR Scan **Reports** page → Phase 6 (data and per-document history are in).
- Replacing an attachment is "remove + attach"; no in-place versioning.
- Dates entered on the registration form use the browser's timezone.

## Remaining phases
- ⬜ **Phase 5** Aging calculations, monitor, employee/department reports, cron + notifications, email
- ⬜ **Phase 6** Audit trail UI + exports, reports, charts
- ⬜ **Phase 7** Responsive + security pass, rate limiting, CSP, finalize docs

## Known limitations
- Non-super Administrators' department scope in the UI uses *membership*; the SQL functions use `manages_department()` (head, or Administrator-role member) and are the authority, so a mismatch produces a clear refusal rather than a leak.
- `has_permission(uid, perm)` is callable by any signed-in user for any `uid` (permission probing). Low risk; tighten in Phase 7.
- No login rate limiting beyond Supabase Auth's built-ins; no CSP header yet.
- A user's access token stays valid until it expires (≤ 1 hour) after deactivation, but every request re-checks `is_active` and RLS denies everything, so access ends immediately in practice.
- Dependency versions are caret ranges, never installed together; commit the lockfile after the first install.
