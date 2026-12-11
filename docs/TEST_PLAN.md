# Release test plan

Nothing below has been executed by the author. Record the date, tester and result against each line; only then is it "verified". Use at least these accounts: Super Administrator, Administrator, Department Head, Records Officer, Staff, and one account with **no** role.

## A. Automated (run on a machine with Node 20+)
| # | Command | Expect |
|---|---|---|
| A1 | `npm run typecheck` | no errors |
| A2 | `npm run lint` | no errors |
| A3 | `npm test` | all test files PASS |
| A4 | `npm run audit:security` | `0 problem(s)` |
| A5 | `npm run build` | build succeeds |
| A6 | `npm run db:check` | no missing migration |
| A7 | `supabase/tests/smoke.sql` in the SQL Editor | every row `ok = true` |

## B. Workflow (end to end)
1. Super Admin creates a department and a user, assigns a role; the user must change the password at first sign-in.
2. Records Officer records a document and forwards it to a Provincial office; status, history row (name, department, exact time) and audit entry appear.
3. Mark returned → turnaround days shown; log a problem with follow-up date → appears on the Paper Trail and Aging dashboards.
4. Mark a paper DONE (confirmation text shown); it leaves "waiting" and aging; it shows under *Marked DONE*.
5. QR: generate, print the label, scan with a phone camera; scan appears in the QR Scan Report.
6. Attachment: upload PDF (ok), upload `.exe` and a file over 10 MB (both refused); download works via a link that expires.
7. Admin deletes a paper with a reason; it vanishes from lists, counts, aging, QR page; appears in *Deleted Papers*; restore returns it. Audit shows both.
8. Aging job: call `/api/cron/aging` with the correct bearer secret (works) and without (401/403). Run twice the same day: no duplicate notifications.
9. Reports: each of the 13 reports with a date range, department and employee filter; CSV opens in Excel; PDF opens and is readable; Print preview hides the menu.

## C. Security
1. Not signed in: open `/dashboard`, `/documents/<id>`, `/api/reports/pending`, `/api/audit-trail/export` → redirected or 401.
2. Role-less account: signs in but sees nothing and is told to contact the administrator.
3. Staff opens `/users`, `/roles`, `/audit-trail`, `/deleted-papers` by typing the URL → refused.
4. Records Officer calls delete by crafting the request (browser dev tools) → refused by the server; in SQL, `select public.delete_document(...)` as a signed-in user → permission denied.
5. Change a form's hidden department/role value before submitting → server ignores or rejects it.
6. Five wrong passwords for one account → the sixth attempt (even with the right password) shows the "too many attempts" message; audit shows `auth.login_throttled` once. After 15 minutes it works.
7. Request password reset 4 times → only 3 e-mails arrive; the screen message never changes.
8. A user in department A cannot open a department B paper by URL, QR link, or API (RLS).
9. Audit page: no edit/delete controls; in SQL `update audit_logs ...` fails.
10. Response headers (browser dev tools → Network): CSP(-Report-Only), `X-Frame-Options`, `nosniff`, HSTS present; no `X-Powered-By`.
11. Browser console shows **no CSP violations** on every screen (then enable `CSP_MODE=enforce` and repeat).
12. View page source / network: the service-role key and `CRON_SECRET` appear nowhere.
13. `npm audit` reviewed.

## D. Responsive and accessibility (real devices or browser device emulation)
For each width: **360 px phone, 768 px tablet, 1280 px laptop**, on: sign-in, dashboard, All Documents, Document Details, Register/Forward forms, Paper Trail, Aging Monitor, Reports (table + charts), Audit Trail, QR scanner, Settings.
- No horizontal page scroll (tables scroll inside their own box); buttons reachable; dialogs fit the screen; menu opens from the top bar on phones.
- Keyboard only: every control reachable, visible focus, dialogs trap and release focus, Esc closes.
- Screen reader spot check of the sign-in form, one table, and one confirmation dialog.
- Print preview of a report and the QR label.

## E. Database
1. Apply migrations to an **empty** Supabase project in order: all succeed. Re-apply the later ones: no errors (they are idempotent).
2. Apply to a copy of production data first; compare row counts before/after.
3. `supabase/tests/smoke.sql` passes.
4. Restore a backup into a scratch project to prove backups work.
