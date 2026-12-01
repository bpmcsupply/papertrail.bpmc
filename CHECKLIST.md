# Requirements checklist

Legend: ✅ built · 🔎 verified here (how) · ⚠️ built but **not executable in this environment** · ⬜ not started

> **Nothing in this project has been built or run by the author.** The sandbox has no network and no Postgres, so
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

## Remaining phases
- ⬜ **Phase 3** Registration, registry, incoming/outgoing, routing/assignment/approval functions, timeline, accountability, attachments (Storage), `user_directory` view so names display across departments
- ⬜ **Phase 4** QR generation/print/labels, scanner, scan logging, `/t/<token>`
- ⬜ **Phase 5** Aging calculations, monitor, employee/department reports, cron + notifications, email
- ⬜ **Phase 6** Audit trail UI + exports, reports, charts
- ⬜ **Phase 7** Responsive + security pass, rate limiting, CSP, finalize docs

## Known limitations
- Non-super Administrators' department scope in the UI uses *membership*; the SQL functions use `manages_department()` (head, or Administrator-role member) and are the authority, so a mismatch produces a clear refusal rather than a leak.
- `has_permission(uid, perm)` is callable by any signed-in user for any `uid` (permission probing). Low risk; tighten in Phase 7.
- No login rate limiting beyond Supabase Auth's built-ins; no CSP header yet.
- A user's access token stays valid until it expires (≤ 1 hour) after deactivation, but every request re-checks `is_active` and RLS denies everything, so access ends immediately in practice.
- Dependency versions are caret ranges, never installed together; commit the lockfile after the first install.
