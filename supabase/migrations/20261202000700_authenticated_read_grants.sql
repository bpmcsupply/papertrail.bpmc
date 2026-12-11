-- =====================================================================
-- Migration 7: explicit read privileges for signed-in users
--
-- RLS decides WHICH ROWS a user may read, but PostgreSQL first checks the
-- table PRIVILEGE. Migrations 1-6 rely on Supabase's default privileges to
-- give `authenticated` SELECT on public tables. If a project does not apply
-- those defaults (newer Supabase projects can require explicit grants for
-- the Data API), every user-scoped query fails with
--   42501 permission denied for table profiles
-- while the service-role client (used by the login action) still works.
--
-- Run this ONLY if `npm run diagnose:auth` reports 42501 / "permission denied".
-- It is idempotent, grants SELECT only (writes stay governed by migrations
-- 3 and 6), never touches `anon`, and RLS stays enabled on every table.
-- =====================================================================

grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;

-- Tables added by later migrations inherit the same read privilege.
alter default privileges in schema public grant select on tables to authenticated;
