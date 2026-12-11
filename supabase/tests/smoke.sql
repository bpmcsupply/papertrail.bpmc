-- =====================================================================================
-- BPMC database smoke test.  NOT YET EXECUTED by the author (no database was available).
-- Run in Supabase -> SQL Editor AFTER all migrations. It changes nothing permanently:
-- everything happens inside a transaction that is rolled back, and it never deletes or
-- truncates anything. Read the result table at the bottom: every row should say ok = true.
-- =====================================================================================
begin;

create temp table smoke (n serial, area text, what text, ok boolean, detail text) on commit drop;
grant all on smoke to public;
grant usage, select on sequence smoke_n_seq to public;

-- ---- 1. Row Level Security is switched on for every table in public -------------------
insert into smoke (area, what, ok, detail)
select 'RLS', 'every public table has RLS enabled', count(*) = 0, coalesce(string_agg(c.relname, ', '), 'none missing')
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- ---- 2. Anonymous (not signed-in) visitors can read nothing sensitive ------------------
insert into smoke (area, what, ok, detail)
select 'RLS', 'anon has no SELECT on ' || t, not has_table_privilege('anon', 'public.' || t, 'select'), ''
from unnest(array['documents','profiles','audit_logs','document_transactions','document_scan_logs','notifications']) t;

insert into smoke (area, what, ok, detail)
select 'Privileges', 'service_role can use table ' || t, has_table_privilege('service_role', 'public.' || t, 'select,insert,update'), ''
from unnest(array['departments','profiles','audit_logs','documents','document_transactions']) t;

-- ---- 3. Powerful functions cannot be called by signed-in users or visitors -------------
insert into smoke (area, what, ok, detail)
select 'Functions', f || ' is not executable by browsers',
       not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'), ''
from unnest(array['delete_document','restore_document','mark_document_done','list_deleted_documents','write_audit','can_see_user_name','process_aging_notifications']) f
join pg_proc p on p.proname = f and p.pronamespace = 'public'::regnamespace;

insert into smoke (area, what, ok, detail)
select 'Functions', 'all of the above exist', count(distinct proname) = 7, count(distinct proname) || ' of 7 found'
from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('delete_document','restore_document','mark_document_done','list_deleted_documents','write_audit','can_see_user_name','process_aging_notifications');

insert into smoke (area, what, ok, detail)
select 'Functions', 'can_i_see_user_name is callable by signed-in users (fix 1100)', has_function_privilege('authenticated', 'public.can_i_see_user_name(uuid)', 'execute'), '';

-- ---- 4. History cannot be changed or hard-deleted (triggers present) -------------------
insert into smoke (area, what, ok, detail)
select 'Integrity', 'trigger ' || tg || ' exists', exists (select 1 from pg_trigger where tgname = tg and not tgisinternal), ''
from unnest(array['audit_logs_append_only','audit_logs_no_truncate','document_transactions_append_only','document_transactions_no_truncate',
                  'document_scan_logs_append_only','aging_notification_logs_append_only','documents_no_hard_delete','documents_no_truncate']) tg;

-- a real attempt on a real audit row (rolled back with everything else)
do $$
declare v_id uuid; v_blocked boolean := false;
begin
  v_id := public.write_audit(null, 'smoke.test', 'smoke', null, null, null, null, null, null);
  begin update public.audit_logs set action = 'tampered' where id = v_id;
  exception when others then v_blocked := true; end;
  insert into smoke (area, what, ok, detail) values ('Integrity', 'an audit entry cannot be edited', v_blocked, '');
  v_blocked := false;
  begin delete from public.audit_logs where id = v_id;
  exception when others then v_blocked := true; end;
  insert into smoke (area, what, ok, detail) values ('Integrity', 'an audit entry cannot be deleted', v_blocked, '');
end $$;

-- ---- 5. Views obey the caller's permissions --------------------------------------------
insert into smoke (area, what, ok, detail)
select 'RLS', v || ' is security_invoker', coalesce('security_invoker=true' = any (c.reloptions), false), ''
from unnest(array['paper_trail_v','document_aging_v']) v
join pg_class c on c.relname = v and c.relnamespace = 'public'::regnamespace;

-- ---- 6. Storage bucket is private, size- and type-limited -------------------------------
insert into smoke (area, what, ok, detail)
select 'Storage', 'document-attachments bucket is private with limits', b.public = false and b.file_size_limit is not null and b.allowed_mime_types is not null,
       'limit=' || coalesce(b.file_size_limit::text, 'none')
from storage.buckets b where b.id = 'document-attachments';

-- ---- 7. Rules of the DONE / delete feature ----------------------------------------------
insert into smoke (area, what, ok, detail)
select 'Workflow', 'status DONE is allowed', pg_get_constraintdef(oid) like '%DONE%', ''
from pg_constraint where conname = 'documents_status_check';
insert into smoke (area, what, ok, detail)
select 'Workflow', 'transaction actions include marked_done / deleted / restored',
       pg_get_constraintdef(oid) like '%marked_done%' and pg_get_constraintdef(oid) like '%deleted%' and pg_get_constraintdef(oid) like '%restored%', ''
from pg_constraint where conname = 'document_transactions_action_check';
insert into smoke (area, what, ok, detail)
select 'Workflow', 'a random user id is not a document administrator', not public._is_document_admin(gen_random_uuid()), '';

-- ---- 8. What a signed-in stranger sees: nothing ------------------------------------------
do $$
declare d bigint; a bigint; p bigint; ins boolean := false;
begin
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('request.jwt.claim.sub'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- "permission denied" counts as seeing nothing, which is also a pass
  begin select count(*) into d from public.documents;  exception when insufficient_privilege then d := 0; end;
  begin select count(*) into a from public.audit_logs; exception when insufficient_privilege then a := 0; end;
  begin select count(*) into p from public.profiles;   exception when insufficient_privilege then p := 0; end;
  begin
    insert into public.audit_logs (action, module) values ('forged', 'smoke');
    ins := true;
  exception when others then ins := false; end;
  reset role;
  insert into smoke (area, what, ok, detail) values
    ('RLS', 'a signed-in user with no account sees 0 documents', d = 0, d::text),
    ('RLS', 'a signed-in user with no account sees 0 audit entries', a = 0, a::text),
    ('RLS', 'a signed-in user with no account sees 0 profiles', p = 0, p::text),
    ('RLS', 'a browser cannot write to the audit trail', not ins, '');
end $$;

-- ---- 9. Information only (not pass/fail) --------------------------------------------------
insert into smoke (area, what, ok, detail)
select 'Info', 'number of Super Administrator accounts (expect exactly 1)', true, count(*)::text
from public.profiles p join public.roles r on r.id = p.role_id where r.key = 'super_admin';

select n, area, what, ok, detail from smoke order by n;
-- Everything above is undone:
rollback;
