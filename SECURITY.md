# Security overview

Written for the people who will operate and review this system. It states what is implemented, how it is enforced, and what is **not** covered. Nothing here has been penetration-tested; the author had no running environment. Treat it as a design record plus a checklist to verify.

## Who can do what: three independent layers
1. **Screens** hide what a person cannot use (convenience only).
2. **Server code**: every Server Action and API route calls an authorization function (`requirePermission`, `authorizeAction`, `assertPermission`, a session check, or a cron secret). `npm run audit:security` fails the build if one is missing.
3. **Database**: Row Level Security on every table; privileged SQL functions are executable by the server's service role only and re-check the acting user themselves. The browser never submits a trusted role, department or permission.

Administrator-only actions (delete, restore, view deleted papers) check the user's **role** (Super Administrator or Administrator) in SQL, not an editable permission.

## Data protection
- **Audit trail, document history, scan logs, aging logs** are append-only: database triggers reject UPDATE, DELETE and TRUNCATE even for privileged roles.
- **Documents are never hard-deleted.** "Delete paper" is a soft delete with a recorded reason; history is kept; a trigger blocks real deletes.
- **Attachments**: private bucket, 10 MB limit, allowed types PDF/Word/PNG/JPEG/WebP, downloads through short-lived signed URLs after a permission check, every upload/removal audited.
- **Confidential and Restricted documents** never appear in e-mails or on the public QR status page.
- **QR codes** carry a random 128-bit token, never document data. Opening one requires sign-in unless an administrator enabled a basic public status page for that document.
- **Audit and report exports** are permission-gated, limited by the same RLS as the screens, written to the audit trail, and spreadsheet-formula-safe. Credentials that appear in audit details are masked on screen and in exports.

## Sign-in
- Supabase Auth; accounts are created by administrators only (public sign-up must be off). New accounts have no role and are inactive until assigned.
- Throttling: 5 failed sign-ins per account and 20 per IP address in 15 minutes; 3 password-reset e-mails per address and 10 per IP per hour. Counted from the audit trail, so it works across serverless instances. If the counter cannot be read, sign-in is allowed (and the fault is logged) so a database hiccup cannot lock everyone out. **Trade-off:** someone can deliberately lock a known account for 15 minutes by failing five times; an administrator is the remedy.
- Password policy and session lifetime are set in Supabase (Authentication → Policies / Sessions). Recommended: minimum 12 characters, session time-box and inactivity timeout suited to hospital workstations.
- Password-reset answers are identical for known and unknown addresses.

## Browser protections
`X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, strict referrer policy, HSTS, `Cross-Origin-Opener-Policy`, camera permitted only for the app itself (QR scanner), and a **nonce-based Content-Security-Policy** with no `unsafe-inline` or `unsafe-eval` for scripts in production. The policy ships in **report-only** mode until you have confirmed no screen breaks (README §5 step 8).

## Secrets
Only the Supabase URL and anon key are public. The service-role key, cron secret and e-mail key are server-only; the audit script fails if a secret-looking `NEXT_PUBLIC_` variable, a key-looking string, or a real `.env` file is present.

## Not covered / your responsibility
- **Not penetration-tested; no automated dependency scan was possible.** Run `npm audit` and keep dependencies updated.
- The throttle is application-level; Supabase Auth and your hosting provider's DDoS protection are the outer layers.
- Multi-factor authentication is not implemented (enable it in Supabase Auth if required by policy).
- No malware scanning of uploaded files (type and size are validated, content is not scanned).
- IP addresses are recorded in the audit trail when available (from `x-forwarded-for`); check this against your privacy policy.
- Backups, restore drills and Supabase project access control are outside the application.
- PDF export uses built-in fonts (Western characters only).
