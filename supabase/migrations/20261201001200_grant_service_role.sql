-- The server-side "admin" client (the service-role key) must be able to read and write the tables it is used for.
-- On your database it was refused ("permission denied for table departments") although every migration here only
-- ever restricts anon and authenticated, never service_role. Some Supabase projects do not hand new tables to
-- service_role automatically, so this states it explicitly.
--
-- Safe: service_role is the trusted server key and already bypasses Row Level Security. The append-only triggers
-- (audit trail, history, no hard delete of documents) still apply to it. Nothing is changed for anon/authenticated.
-- Idempotent; no data is touched.

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- tables created by later migrations get the same
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;

notify pgrst, 'reload schema';
