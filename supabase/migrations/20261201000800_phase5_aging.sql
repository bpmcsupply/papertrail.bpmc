-- =====================================================================
-- Migration 8: Phase 5 — aging calculations, dashboards, reports,
-- threshold notifications and email state.
-- Only ALTERs existing tables; adds functions and one view. Idempotent.
-- =====================================================================

-- ---------- 0. Hardening: the audit trigger must never touch OLD/NEW outside the operation that has them ----------
-- (PL/pgSQL does not guarantee AND short-circuiting; referencing OLD on INSERT can raise
--  'record "old" is not assigned yet'. Same behaviour as before, but nested.)
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := public.current_actor();
  v_old    jsonb;
  v_new    jsonb;
  v_src    jsonb;
  v_record text;
  v_source text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new); v_src := v_new;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old); v_new := to_jsonb(new); v_src := v_new;
    if (v_old - 'updated_at' - 'updated_by' - 'last_login_at') = (v_new - 'updated_at' - 'updated_by' - 'last_login_at') then
      return null;
    end if;
  else
    v_old := to_jsonb(old); v_src := v_old;
  end if;

  v_record := coalesce(v_src ->> 'id', v_src ->> 'key',
                       concat_ws(':', v_src ->> 'user_id', v_src ->> 'role_id',
                                      v_src ->> 'department_id', v_src ->> 'permission_id'));
  v_source := case when auth.uid() is not null then 'user'
                   when v_uid is not null then 'admin_function'
                   else 'service' end;

  perform public.write_audit(v_uid, tg_table_name::text || '.' || lower(tg_op), tg_table_name::text, v_record,
                             v_old, v_new, jsonb_build_object('source', v_source), null::text, null::uuid);

  if tg_op = 'UPDATE' then
    if tg_table_name = 'profiles' then
      if old.role_id is distinct from new.role_id then
        perform public.write_audit(v_uid, 'user.role_changed', 'profiles', v_record,
          jsonb_build_object('role_id', old.role_id), jsonb_build_object('role_id', new.role_id),
          jsonb_build_object('target_user', new.id), null::text, null::uuid);
      end if;
    end if;
  end if;
  return null;
end $$;

-- ---------- 1. Email state on notifications; 'superseded' rows on the log ----------
alter table public.notifications
  add column if not exists email_status   text check (email_status in ('pending', 'sent', 'failed', 'skipped')),
  add column if not exists email_attempts integer not null default 0,
  add column if not exists email_sent_at  timestamptz,
  add column if not exists email_error    text;
create index if not exists notifications_email_pending_idx on public.notifications (created_at) where email_status = 'pending';

alter table public.aging_notification_logs
  add column if not exists delivery text not null default 'sent' check (delivery in ('sent', 'superseded'));

-- every notification (assignment, transfer, approval, aging…) can now also be emailed, if the
-- organization enabled email AND the recipient opted in
create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_doc uuid, p_dedupe text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare v_email boolean;
begin
  if p_user is null or not public.is_active_user(p_user) then return; end if;
  if exists (select 1 from public.notification_preferences np
             where np.user_id = p_user and (not np.in_app or p_type = any (np.muted_types))) then return; end if;
  v_email := coalesce((select (value #>> '{}')::boolean from public.system_settings where key = 'notifications.email_enabled'), false)
         and coalesce((select np.email from public.notification_preferences np where np.user_id = p_user), false);
  insert into public.notifications (user_id, type, title, body, document_id, link, dedupe_key, email_status)
  values (p_user, p_type, p_title, p_body, p_doc, '/documents/' || p_doc::text, p_dedupe, case when v_email then 'pending' end)
  on conflict (user_id, dedupe_key) do nothing;
end $$;

-- ---------- 2. Age calculation (single source of truth) ----------
create or replace function public._org_tz() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from public.system_settings where key = 'org.timezone'), 'UTC');
$$;

-- NULL = count calendar days; otherwise the ISO weekdays (1=Mon … 7=Sun) that count
create or replace function public._working_days() returns integer[]
language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select (value ->> 'enabled')::boolean from public.system_settings where key = 'aging.working_days'), false)
    then array(select jsonb_array_elements_text(value -> 'days')::integer from public.system_settings where key = 'aging.working_days')
    else null end;
$$;

-- Whole days elapsed between two instants, counted on calendar dates in the organization timezone
-- (received 1 Dec, now 8 Dec => 7). With working days: only the configured weekdays after the start date.
create or replace function public.aging_days_cfg(p_from timestamptz, p_to timestamptz, p_tz text, p_wd integer[]) returns integer
language plpgsql stable set search_path = public as $$
declare d1 date; d2 date;
begin
  if p_from is null then return null; end if;
  d1 := (p_from at time zone p_tz)::date;
  d2 := (coalesce(p_to, now()) at time zone p_tz)::date;
  if d2 <= d1 then return 0; end if;
  if p_wd is null then return d2 - d1; end if;
  return (select count(*)::integer
          from generate_series((d1 + 1)::timestamp, d2::timestamp, interval '1 day') g
          where extract(isodow from g)::integer = any (p_wd));
end $$;

create or replace function public.aging_days(p_from timestamptz, p_to timestamptz default null) returns integer
language sql stable set search_path = public as $$
  select public.aging_days_cfg(p_from, p_to, public._org_tz(), public._working_days());
$$;

-- ---------- 3. One view for every aging screen. security_invoker => RLS on documents still applies ----------
create or replace view public.document_aging_v with (security_invoker = true) as
select d.id, d.tracking_number, d.title, d.status, d.priority, d.confidentiality, d.direction, d.document_type_id,
       d.originating_department_id, d.current_department_id, d.in_transit_to_department_id, d.current_assignee_id,
       d.date_received, d.custody_started_at, d.stage_started_at, d.assigned_at, d.last_action, d.last_action_at,
       d.completed_at, d.is_active,
       a.total_age, a.dept_age, a.stage_age, a.assignee_age,
       t.key as category_key, t.label as category_label, t.color as category_color
from public.documents d
cross join (select public._org_tz() as tz, public._working_days() as wd) cfg
cross join lateral (select
    public.aging_days_cfg(d.date_received,     d.completed_at, cfg.tz, cfg.wd) as total_age,
    public.aging_days_cfg(d.custody_started_at, d.completed_at, cfg.tz, cfg.wd) as dept_age,
    public.aging_days_cfg(d.stage_started_at,   d.completed_at, cfg.tz, cfg.wd) as stage_age,
    public.aging_days_cfg(d.assigned_at,        d.completed_at, cfg.tz, cfg.wd) as assignee_age) a
left join public.aging_threshold_settings t
  on d.is_active and a.total_age >= t.min_days and (t.max_days is null or a.total_age <= t.max_days);

-- ---------- 4. Dashboard (RLS-scoped because it reads the invoker view) ----------
create or replace function public.aging_dashboard() returns jsonb
language sql stable set search_path = public as $$
  with a as (select * from public.document_aging_v where is_active),
  cat as (
    select t.key, t.label, t.color, t.sort_order, count(a.id) as n
    from public.aging_threshold_settings t left join a on a.category_key = t.key
    group by t.key, t.label, t.color, t.sort_order),
  dept as (
    select d.id, d.name,
           count(*) filter (where v.is_active) as active,
           count(*) filter (where v.is_active and v.category_key in ('overdue', 'critical')) as late,
           count(*) filter (where v.status in ('Completed', 'Released', 'Archived')) as completed,
           round(avg(v.total_age) filter (where v.status in ('Completed', 'Released', 'Archived')), 1) as avg_days
    from public.document_aging_v v join public.departments d on d.id = v.current_department_id
    group by d.id, d.name),
  emp as (
    select u.id, u.full_name, count(*) as pending,
           count(*) filter (where a.category_key in ('overdue', 'critical')) as late
    from a join public.user_directory u on u.id = a.current_assignee_id
    group by u.id, u.full_name order by count(*) desc limit 10),
  lng as (
    select id, tracking_number, title, total_age, category_key, category_label, category_color, current_department_id
    from a order by total_age desc, date_received limit 10),
  rec as (
    select a.id, a.tracking_number, a.title, a.total_age, a.category_key, a.category_label, a.category_color, a.current_department_id
    from a join public.aging_threshold_settings o on o.key = 'overdue'
    where a.total_age >= o.min_days and a.total_age <= o.min_days + 2
    order by a.total_age desc limit 10)
  select jsonb_build_object(
    'total_active', (select count(*) from a),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'color', color, 'count', n) order by sort_order) from cat), '[]'::jsonb),
    'departments', coalesce((select jsonb_agg(to_jsonb(dept) order by dept.active desc, dept.name) from dept), '[]'::jsonb),
    'employees', coalesce((select jsonb_agg(to_jsonb(emp) order by emp.pending desc) from emp), '[]'::jsonb),
    'longest', coalesce((select jsonb_agg(to_jsonb(lng) order by lng.total_age desc) from lng), '[]'::jsonb),
    'recently_overdue', coalesce((select jsonb_agg(to_jsonb(rec) order by rec.total_age desc) from rec), '[]'::jsonb));
$$;

-- ---------- 5. Reports. p_to is an EXCLUSIVE upper bound on date received ----------
create or replace function public.aging_report_departments(p_from timestamptz default null, p_to timestamptz default null)
returns table (department_id uuid, department_name text, total_documents bigint, pending bigint, overdue bigint, critical bigint,
               oldest_tracking text, oldest_days integer, completed bigint, completion_pct numeric, avg_processing_days numeric)
language sql stable set search_path = public as $$
  with v as (
    select * from public.document_aging_v
    where (p_from is null or date_received >= p_from) and (p_to is null or date_received < p_to))
  select d.id, d.name,
         count(*),
         count(*) filter (where v.is_active),
         count(*) filter (where v.is_active and v.category_key = 'overdue'),
         count(*) filter (where v.is_active and v.category_key = 'critical'),
         (array_agg(v.tracking_number order by v.total_age desc) filter (where v.is_active))[1],
         max(v.total_age) filter (where v.is_active),
         count(*) filter (where v.status in ('Completed', 'Released', 'Archived')),
         round(100.0 * count(*) filter (where v.status in ('Completed', 'Released', 'Archived')) / nullif(count(*), 0), 1),
         round(avg(v.total_age) filter (where v.status in ('Completed', 'Released', 'Archived')), 1)
  from v join public.departments d on d.id = v.current_department_id
  group by d.id, d.name
  order by d.name;
$$;

create or replace function public.aging_report_employees(p_from timestamptz default null, p_to timestamptz default null, p_dept uuid default null)
returns table (user_id uuid, full_name text, departments text, assigned_documents bigint, pending bigint, overdue bigint,
               critical bigint, completed bigint, avg_processing_days numeric)
language sql stable set search_path = public as $$
  with v as (
    select * from public.document_aging_v
    where (p_from is null or date_received >= p_from) and (p_to is null or date_received < p_to)
      and (p_dept is null or current_department_id = p_dept)),
  ever as (
    select ds.assigned_to as uid, count(distinct ds.document_id) as n
    from public.document_assignments ds join v on v.id = ds.document_id group by ds.assigned_to),
  cur as (
    select v.current_assignee_id as uid,
           count(*) filter (where v.is_active) as pending,
           count(*) filter (where v.is_active and v.category_key = 'overdue') as overdue,
           count(*) filter (where v.is_active and v.category_key = 'critical') as critical,
           count(*) filter (where v.status in ('Completed', 'Released', 'Archived')) as completed,
           round(avg(v.total_age) filter (where v.status in ('Completed', 'Released', 'Archived')), 1) as avg_days,
           string_agg(distinct dp.name, ', ') as depts
    from v left join public.departments dp on dp.id = v.current_department_id
    where v.current_assignee_id is not null
    group by v.current_assignee_id)
  select u.id, u.full_name, coalesce(cur.depts, ''), coalesce(ever.n, 0), coalesce(cur.pending, 0), coalesce(cur.overdue, 0),
         coalesce(cur.critical, 0), coalesce(cur.completed, 0), cur.avg_days
  from public.user_directory u
  left join cur on cur.uid = u.id
  left join ever on ever.uid = u.id
  where cur.uid is not null or ever.uid is not null
  order by cur.pending desc nulls last, u.full_name;
$$;

-- ---------- 6. Threshold notifications (cron). One transaction, one run at a time ----------
create or replace function public.process_aging_notifications() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_steps jsonb;
  v_tz text := public._org_tz();
  v_wd integer[] := public._working_days();
  d record; s record; lo record;
  v_age integer; v_recipients uuid[]; r uuid; v_head uuid; v_dept_name text; v_nid uuid;
  v_title text; v_body text; v_mark text;
  v_checked integer := 0; v_docs integer := 0; v_sent integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('bpmc_aging_notifications')) then
    return jsonb_build_object('skipped', 'another run is in progress');
  end if;
  select value into v_steps from public.system_settings where key = 'aging.notification_schedule';
  if v_steps is null or jsonb_typeof(v_steps) <> 'array' then
    return jsonb_build_object('skipped', 'no notification schedule configured');
  end if;

  for d in
    select id, tracking_number, title, confidentiality, current_department_id, current_assignee_id, date_received
    from public.documents where is_active
  loop
    v_checked := v_checked + 1;
    v_age := public.aging_days_cfg(d.date_received, null, v_tz, v_wd);

    -- the highest schedule step this document has reached
    select (x ->> 'key') as key, (x ->> 'day')::integer as day, x -> 'notify' as notify, x ->> 'mark' as mark
      into s
    from jsonb_array_elements(v_steps) x
    where (x ->> 'day')::integer <= v_age
    order by (x ->> 'day')::integer desc
    limit 1;
    if not found then continue; end if;

    -- already handled (sent, or superseded by a later step)
    if exists (select 1 from public.aging_notification_logs l where l.document_id = d.id and l.threshold_key = s.key) then continue; end if;

    select dp.head_id, dp.name into v_head, v_dept_name from public.departments dp where dp.id = d.current_department_id;

    v_recipients := '{}'::uuid[];
    if s.notify @> '"assignee"'::jsonb then
      if d.current_assignee_id is not null then v_recipients := v_recipients || d.current_assignee_id;
      elsif v_head is not null then v_recipients := v_recipients || v_head;     -- nobody holds it: alert the head instead
      end if;
    end if;
    if s.notify @> '"department_head"'::jsonb and v_head is not null then v_recipients := v_recipients || v_head; end if;
    if s.notify @> '"admins"'::jsonb then
      v_recipients := v_recipients || coalesce((
        select array_agg(distinct p.id) from public.profiles p join public.roles ro on ro.id = p.role_id
        where p.is_active and (ro.key = 'super_admin' or (ro.key = 'admin' and public.in_department(p.id, d.current_department_id)))
      ), '{}'::uuid[]);
    end if;
    select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_recipients
      from unnest(v_recipients) x where public.is_active_user(x);
    if cardinality(v_recipients) = 0 then continue; end if;            -- no one to tell yet: try again next run

    v_mark := s.mark;
    v_title := case when v_mark in ('overdue', 'critical') then 'Document is now ' || v_mark
                    else 'Document pending for ' || v_age::text || ' days' end;
    v_body := d.tracking_number
              || case when d.confidentiality in ('Confidential', 'Restricted') then '' else ' — ' || d.title end
              || ' · ' || v_age::text || ' days old · ' || coalesce(v_dept_name, '');

    foreach r in array v_recipients loop
      perform public._notify(r, 'aging_' || s.key, v_title, v_body, d.id, 'aging:' || d.id::text || ':' || s.key);
      select n.id into v_nid from public.notifications n where n.user_id = r and n.dedupe_key = 'aging:' || d.id::text || ':' || s.key;
      insert into public.aging_notification_logs (document_id, threshold_key, recipient_id, channel, notification_id, delivery)
        values (d.id, s.key, r, 'in_app', v_nid, 'sent')
        on conflict do nothing;
      v_sent := v_sent + 1;
    end loop;

    -- lower steps that were also due but never sent (a late run): record them so they never fire later
    for lo in
      select (x ->> 'key') as key from jsonb_array_elements(v_steps) x
      where (x ->> 'day')::integer < s.day and (x ->> 'day')::integer <= v_age
    loop
      if not exists (select 1 from public.aging_notification_logs l where l.document_id = d.id and l.threshold_key = lo.key) then
        insert into public.aging_notification_logs (document_id, threshold_key, recipient_id, channel, delivery)
          values (d.id, lo.key, v_recipients[1], 'in_app', 'superseded') on conflict do nothing;
      end if;
    end loop;

    v_docs := v_docs + 1;
    perform public._audit_doc(null, 'aging.notified', d.id, null,
      jsonb_build_object('step', s.key, 'age_days', v_age), jsonb_build_object('recipients', cardinality(v_recipients)));
  end loop;

  perform public.write_audit(null, 'aging.run', 'aging', null, null,
    jsonb_build_object('documents_checked', v_checked, 'documents_notified', v_docs, 'notifications', v_sent), null, null, null);
  return jsonb_build_object('documents_checked', v_checked, 'documents_notified', v_docs, 'notifications', v_sent);
end $$;

-- ---------- 7. Privileges ----------
do $$
declare f text;
begin
  foreach f in array array[
    '_org_tz()', '_working_days()', 'aging_days_cfg(timestamptz, timestamptz, text, integer[])',
    'aging_days(timestamptz, timestamptz)', 'aging_dashboard()',
    'aging_report_departments(timestamptz, timestamptz)', 'aging_report_employees(timestamptz, timestamptz, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

revoke all on function public.process_aging_notifications() from public, anon, authenticated;
grant  execute on function public.process_aging_notifications() to service_role;

revoke all on public.document_aging_v from anon, public;
grant select on public.document_aging_v to authenticated, service_role;

-- make the new functions/view visible to the API immediately (also cures a stale schema cache)
notify pgrst, 'reload schema';
