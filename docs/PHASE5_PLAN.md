# Phase 5 plan (rebased on the re-scoped Phase 3) — aging, reports, notifications, cron, email

## What "aging" means in this hospital
A document **ages while it is outstanding at the Provincial Government**: from *date forwarded* until *date returned* (or today, if it has not come back). The five default categories (0–2 newly forwarded, 3–5 approaching delay, 6–7 delayed, 8–14 overdue, 15+ critical) apply to those **days outstanding**. Documents not yet forwarded are listed separately (days since the hospital received them) but never raise alerts. Aging stops the day the document is returned.

## Principles
1. **SQL is the single source of truth for age** (calendar days in the organization timezone, or working days when that setting is on). Screens, reports and alerts all read one view, so they cannot disagree.
2. **RLS is preserved.** The view and the dashboard/report functions are `security invoker`: users only aggregate documents they may already see.
3. **Atomic and race-safe.** `process_aging_notifications()` is one transaction under an advisory lock; the existing UNIQUE constraint on `aging_notification_logs` is the second guard.
4. **No duplicate tables.** One migration, `…1000_phase5_aging.sql`, which only ALTERs existing tables and adds functions and one view. It **replaces** the earlier unapplied draft `…0800` (which aged every document from the day received and could not run before migration 9). It drops only its own earlier objects, so it is safe whether or not the draft was ever applied.

## Already existed (reused as is)
Tables `aging_threshold_settings`, `aging_notification_logs` (+ unique guard), `notifications`, `notification_preferences`, `document_issues`; settings for thresholds, the 3/5/7/8/15 schedule, working days and email, with their editors; permissions `aging.view / view_all / configure`; the cron path exemption in middleware; `CRON_SECRET`; libraries for CSV, email template/sender/queue, cron authentication and the processing runner; the cron and CSV routes; `vercel.json`.

## Incomplete or missing → what Phase 5 delivers
| Gap | Delivery |
|---|---|
| Age basis wrong for the new workflow | `document_aging_v`: days outstanding, total age, stage age, category |
| No aging dashboard / monitor | `/aging-monitor`: counts by category, charts, by office, by person, longest waiting, recently overdue, not-yet-forwarded, filterable sortable table, "run check now" |
| No department / employee reports | `/reports/aging`: by Provincial office and by hospital employee who forwarded; period filter; CSV; print |
| No threshold alerts | `process_aging_notifications()`: highest due step per document; recipients per schedule; dedupe; "superseded" rows when a run is late; audit entries |
| Log cannot record a skipped step | `aging_notification_logs.delivery` (`sent` / `superseded`) |
| No email | `notifications.email_status/attempts/…`; Resend sender with retries; opt-in; confidential titles never emailed |
| No preference UI | In-app / email toggles on the Notifications page |
| Alert recipients named for an internal workflow ("assigned employee") | Re-mapped: *person who forwarded it*, *head of the originating hospital department*, *administrators* |

## Recipients (mapping of the existing schedule keys)
`assignee` → the user who forwarded the document (fallback: who recorded it; fallback: the department head) · `department_head` → head of the originating hospital department · `admins` → Super Administrators and Administrators of that department.

## Decisions to confirm
1. Categories and alerts are driven by **days outstanding at the Provincial Government**, not by days since receipt.
2. The "department report" is **by receiving Provincial office**; the "employee report" is **by hospital staff who forwarded**. Internal department/assignee aging was dropped with the internal workflow.
3. Late runs send only the highest due step (lower ones are recorded as superseded) to avoid flooding.
4. Email is opt-in per user and also needs the organization-wide email setting.

## Verification stance
Built here: static checks, unit tests of pure logic, a model test of the age and step algorithm. **Cannot be executed here** (no network, no Postgres): the SQL, cron, email delivery and every screen. They stay "not verified" until the owner runs them.
