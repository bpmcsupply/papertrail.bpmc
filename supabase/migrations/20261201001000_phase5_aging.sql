-- =====================================================================
-- Migration 10: Phase 5 — aging of documents outstanding at the Provincial Government,
-- dashboards, reports, threshold alerts and email state.
--
-- Requires migration 9 (date_forwarded / date_returned / document_issues) and 9b (deleted_at, status DONE).
-- Replaces the earlier unapplied draft "…0800_phase5_aging.sql". Only ALTERs existing tables and
-- adds functions and one view. It drops ONLY objects that the draft created, so it is safe to
-- run whether or not the draft was ever applied.
-- =====================================================================

-- ---------- 0. Hardening: the audit trigger must not touch OLD/NEW outside the operation that has them ----------
-- (PL/pgSQL does not guarantee AND short-circuiting; OLD does not exist on INSERT. Behaviour unchanged.)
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

-- ---------- 1. remove objects of the earlier draft (if it was applied) ----------
drop view if exists public.document_aging_v;
drop function if exists public.aging_dashboard();
drop function if exists public.aging_report_departments(timestamptz, timestamptz);
drop function if exists public.aging_report_employees(timestamptz, timestamptz, uuid);
drop function if exists public.aging_report_offices(date, date);
drop function if exists public.aging_report_employees(date, date, text);
drop function if exists public.aging_days(timestamptz, timestamptz);

-- ---------- 2. email state on notifications; 'superseded' rows on the alert log ----------
alter table public.notifications
  add column if not exists email_status   text check (email_status in ('pending', 'sent', 'failed', 'skipped')),
  add column if not exists email_attempts integer not null default 0,
  add column if not exists email_sent_at  timestamptz,
  add column if not exists email_error    text;
create index if not exists notifications_email_pending_idx on public.notifications (created_at) where email_status = 'pending';

alter table public.aging_notification_logs
  add column if not exists delivery text not null default 'sent' check (delivery in ('sent', 'superseded'));

-- every notification can also be emailed, if the organization enabled email AND the recipient opted in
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

-- ---------- 3. age calculation (single source of truth) ----------
-- NULL = count calendar days; otherwise the ISO weekdays (1=Mon … 7=Sun) that count
create or replace function public._working_days() returns integer[]
language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select (value ->> 'enabled')::boolean from public.system_settings where key = 'aging.working_days'), false)
    then array(select jsonb_array_elements_text(value -> 'days')::integer from public.system_settings where key = 'aging.working_days')
    else null end;
$$;

-- Days elapsed between two instants, counted on calendar dates in the organization timezone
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

-- Same, for calendar dates (date forwarded / date returned). NULL end date = today in the organization timezone.
create or replace function public.aging_days_between(p_from date, p_to date, p_wd integer[]) returns integer
language plpgsql stable set search_path = public as $$
declare d2 date;
begin
  if p_from is null then return null; end if;
  d2 := coalesce(p_to, public._today_org());
  if d2 <= p_from then return 0; end if;
  if p_wd is null then return d2 - p_from; end if;
  return (select count(*)::integer
          from generate_series((p_from + 1)::timestamp, d2::timestamp, interval '1 day') g
          where extract(isodow from g)::integer = any (p_wd));
end $$;

-- ---------- 4. one view for every aging screen (security_invoker => RLS on documents still applies) ----------
create view public.document_aging_v with (security_invoker = true) as
select d.id, d.tracking_number, d.title, d.reference_number, d.status, d.priority, d.confidentiality,
       d.recipient as province_office, d.provincial_contact, d.originating_department_id, d.created_by,
       coalesce(f.performed_by, d.created_by) as forwarded_by,
       d.date_received, d.date_forwarded, d.date_returned, d.completed_at, d.last_action, d.last_action_at, d.is_active,
       (d.date_forwarded is not null and d.date_returned is null and d.is_active and d.status <> 'DONE' and d.deleted_at is null) as awaiting,
       a.od as outstanding_days,
       public.aging_days_cfg(d.date_received,
         coalesce(d.completed_at, case when d.date_returned is not null then d.date_returned::timestamp at time zone cfg.tz end),
         cfg.tz, cfg.wd) as total_age,
       public.aging_days_cfg(d.stage_started_at, d.completed_at, cfg.tz, cfg.wd) as stage_age,
       t.key as category_key, t.label as category_label, t.color as category_color,
       (select count(*) from public.document_issues i where i.document_id = d.id and i.status = 'Open')::integer as open_issues,
       (select min(i.follow_up_date) from public.document_issues i where i.document_id = d.id and i.status = 'Open') as next_follow_up
from public.documents d
cross join (select public._org_tz() as tz, public._working_days() as wd) cfg
cross join lateral (select case when d.date_forwarded is not null
                                then public.aging_days_between(d.date_forwarded, d.date_returned, cfg.wd) end as od) a
left join lateral (select tx.performed_by from public.document_transactions tx
                   where tx.document_id = d.id and tx.action = 'forwarded' order by tx.created_at desc limit 1) f on true
left join public.aging_threshold_settings t
  on a.od is not null and d.date_returned is null and d.is_active and d.status <> 'DONE' and d.deleted_at is null
 and a.od >= t.min_days and (t.max_days is null or a.od <= t.max_days);

-- ---------- 5. dashboard (RLS-scoped because it reads the invoker view) ----------
create or replace function public.aging_dashboard() returns jsonb
language sql stable set search_path = public as $$
  with a as (select * from public.document_aging_v where awaiting),
  cat as (
    select t.key, t.label, t.color, t.sort_order, count(a.id) as n
    from public.aging_threshold_settings t left join a on a.category_key = t.key
    group by t.key, t.label, t.color, t.sort_order),
  byoffice as (
    select min(coalesce(nullif(btrim(v.province_office), ''), '(office not recorded)')) as office,
           count(*) filter (where v.awaiting) as awaiting,
           count(*) filter (where v.awaiting and v.category_key in ('overdue', 'critical')) as late,
           max(v.outstanding_days) filter (where v.awaiting) as oldest_days,
           count(*) filter (where v.date_returned is not null) as returned,
           round(avg(v.outstanding_days) filter (where v.date_returned is not null), 1) as avg_turnaround
    from public.document_aging_v v where v.date_forwarded is not null
    group by lower(btrim(coalesce(v.province_office, '')))),
  ppl as (
    select u.id, u.full_name, count(*) as awaiting,
           count(*) filter (where a.category_key in ('overdue', 'critical')) as late
    from a join public.user_directory u on u.id = a.forwarded_by
    group by u.id, u.full_name order by count(*) desc limit 10),
  lng as (
    select id, tracking_number, title, province_office, outstanding_days, category_key, category_label, category_color
    from a order by outstanding_days desc, date_forwarded limit 10),
  rec as (
    select a.id, a.tracking_number, a.title, a.province_office, a.outstanding_days, a.category_key, a.category_label, a.category_color
    from a join public.aging_threshold_settings o on o.key = 'overdue'
    where a.outstanding_days between o.min_days and o.min_days + 2
    order by a.outstanding_days desc limit 10),
  nf as (
    select id, tracking_number, title, total_age from public.document_aging_v
    where date_forwarded is null and is_active and status in ('Registered', 'Received')
    order by total_age desc limit 5)
  select jsonb_build_object(
    'total_awaiting', (select count(*) from a),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'color', color, 'count', n) order by sort_order) from cat), '[]'::jsonb),
    'offices', coalesce((select jsonb_agg(to_jsonb(byoffice) order by byoffice.awaiting desc, byoffice.office) from byoffice), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(to_jsonb(ppl) order by ppl.awaiting desc) from ppl), '[]'::jsonb),
    'longest', coalesce((select jsonb_agg(to_jsonb(lng) order by lng.outstanding_days desc) from lng), '[]'::jsonb),
    'recently_overdue', coalesce((select jsonb_agg(to_jsonb(rec) order by rec.outstanding_days desc) from rec), '[]'::jsonb),
    'not_forwarded_count', (select count(*) from public.document_aging_v where date_forwarded is null and is_active and status in ('Registered', 'Received')),
    'not_forwarded_oldest', coalesce((select jsonb_agg(to_jsonb(nf) order by nf.total_age desc) from nf), '[]'::jsonb));
$$;

-- ---------- 6. reports. Date range filters on DATE FORWARDED, both ends inclusive ----------
create or replace function public.aging_report_offices(p_from date default null, p_to date default null)
returns table (province_office text, forwarded bigint, awaiting bigint, overdue bigint, critical bigint,
               oldest_tracking text, oldest_days integer, returned bigint, return_rate_pct numeric,
               avg_turnaround_days numeric, open_problems bigint)
language sql stable set search_path = public as $$
  with v as (
    select * from public.document_aging_v
    where date_forwarded is not null
      and (p_from is null or date_forwarded >= p_from) and (p_to is null or date_forwarded <= p_to))
  select min(coalesce(nullif(btrim(v.province_office), ''), '(office not recorded)')),
         count(*),
         count(*) filter (where v.awaiting),
         count(*) filter (where v.awaiting and v.category_key = 'overdue'),
         count(*) filter (where v.awaiting and v.category_key = 'critical'),
         (array_agg(v.tracking_number order by v.outstanding_days desc) filter (where v.awaiting))[1],
         max(v.outstanding_days) filter (where v.awaiting),
         count(*) filter (where v.date_returned is not null),
         round(100.0 * count(*) filter (where v.date_returned is not null) / nullif(count(*), 0), 1),
         round(avg(v.outstanding_days) filter (where v.date_returned is not null), 1),
         coalesce(sum(v.open_issues), 0)
  from v
  group by lower(btrim(coalesce(v.province_office, '')))
  order by 3 desc, 1;
$$;

create or replace function public.aging_report_employees(p_from date default null, p_to date default null, p_office text default null)
returns table (user_id uuid, full_name text, forwarded bigint, awaiting bigint, overdue bigint, critical bigint,
               returned bigint, avg_turnaround_days numeric)
language sql stable set search_path = public as $$
  with v as (
    select * from public.document_aging_v
    where date_forwarded is not null
      and (p_from is null or date_forwarded >= p_from) and (p_to is null or date_forwarded <= p_to)
      and (p_office is null or lower(btrim(coalesce(province_office, ''))) = lower(btrim(p_office))))
  select u.id, u.full_name,
         count(*),
         count(*) filter (where v.awaiting),
         count(*) filter (where v.awaiting and v.category_key = 'overdue'),
         count(*) filter (where v.awaiting and v.category_key = 'critical'),
         count(*) filter (where v.date_returned is not null),
         round(avg(v.outstanding_days) filter (where v.date_returned is not null), 1)
  from v join public.user_directory u on u.id = v.forwarded_by
  group by u.id, u.full_name
  order by 4 desc, u.full_name;
$$;

-- ---------- 7. threshold alerts (cron). One transaction, one run at a time ----------
-- Candidates: documents forwarded to the Provincial Government and not yet returned.
create or replace function public.process_aging_notifications() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_steps jsonb;
  v_wd integer[] := public._working_days();
  d record; s record; lo record;
  v_age integer; v_recipients uuid[]; r uuid; v_head uuid; v_nid uuid; v_dept uuid;
  v_title text; v_body text;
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
    select doc.id, doc.tracking_number, doc.title, doc.confidentiality, doc.recipient as office, doc.date_forwarded,
           coalesce(doc.originating_department_id, doc.current_department_id) as dept_id,
           coalesce(f.performed_by, doc.created_by) as forwarded_by
    from public.documents doc
    left join lateral (select tx.performed_by from public.document_transactions tx
                       where tx.document_id = doc.id and tx.action = 'forwarded' order by tx.created_at desc limit 1) f on true
    where doc.date_forwarded is not null and doc.date_returned is null and doc.is_active
      and doc.status <> 'DONE' and doc.deleted_at is null     -- DONE or deleted papers never raise alerts
  loop
    v_checked := v_checked + 1;
    v_age := public.aging_days_between(d.date_forwarded, null, v_wd);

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

    select dp.head_id into v_head from public.departments dp where dp.id = d.dept_id;

    v_recipients := '{}'::uuid[];
    if s.notify @> '"assignee"'::jsonb then                      -- = the person who forwarded the document
      if d.forwarded_by is not null and public.is_active_user(d.forwarded_by) then v_recipients := v_recipients || d.forwarded_by;
      elsif v_head is not null then v_recipients := v_recipients || v_head;
      end if;
    end if;
    if s.notify @> '"department_head"'::jsonb and v_head is not null then v_recipients := v_recipients || v_head; end if;
    if s.notify @> '"admins"'::jsonb then
      v_recipients := v_recipients || coalesce((
        select array_agg(distinct p.id) from public.profiles p join public.roles ro on ro.id = p.role_id
        where p.is_active and (ro.key = 'super_admin' or (ro.key = 'admin' and d.dept_id is not null and public.in_department(p.id, d.dept_id)))
      ), '{}'::uuid[]);
    end if;
    select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_recipients
      from unnest(v_recipients) x where public.is_active_user(x);
    if cardinality(v_recipients) = 0 then continue; end if;            -- no one to tell yet: try again next run

    v_title := case when s.mark in ('overdue', 'critical') then 'Document is now ' || s.mark || ' at the Provincial Government'
                    else 'Waiting ' || v_age::text || ' days at the Provincial Government' end;
    v_body := d.tracking_number
              || case when d.confidentiality in ('Confidential', 'Restricted') then '' else ' — ' || d.title end
              || ' · ' || coalesce(nullif(btrim(d.office), ''), 'office not recorded') || ' · ' || v_age::text || ' days';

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
      jsonb_build_object('step', s.key, 'days_outstanding', v_age), jsonb_build_object('recipients', cardinality(v_recipients)));
  end loop;

  perform public.write_audit(null, 'aging.run', 'aging', null, null,
    jsonb_build_object('documents_checked', v_checked, 'documents_notified', v_docs, 'notifications', v_sent), null, null, null);
  return jsonb_build_object('documents_checked', v_checked, 'documents_notified', v_docs, 'notifications', v_sent);
end $$;

-- ---------- 8. privileges ----------
do $$
declare f text;
begin
  foreach f in array array[
    '_working_days()', 'aging_days_cfg(timestamptz, timestamptz, text, integer[])', 'aging_days_between(date, date, integer[])',
    'aging_dashboard()', 'aging_report_offices(date, date)', 'aging_report_employees(date, date, text)'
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
