-- =====================================================================
-- Migration 2 of 5: authorization helpers, audit writer, tracking numbers
-- All SECURITY DEFINER functions pin search_path to avoid hijacking.
-- =====================================================================

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- identity / permission helpers ----------------------------
create or replace function public.is_active_user(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_active from public.profiles p where p.id = uid), false);
$$;

create or replace function public.is_super_admin(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.roles r on r.id = p.role_id
    where p.id = uid and p.is_active and r.key = 'super_admin'
  );
$$;

-- Resolution order: inactive => false; super_admin => true;
-- explicit per-user override wins; otherwise the role's permissions.
create or replace function public.has_permission(uid uuid, perm text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_active   boolean;
  v_role     text;
  v_override boolean;
begin
  select p.is_active, r.key into v_active, v_role
  from public.profiles p
  left join public.roles r on r.id = p.role_id
  where p.id = uid;

  if not coalesce(v_active, false) then return false; end if;
  if v_role = 'super_admin' then return true; end if;

  select o.granted into v_override
  from public.user_permission_overrides o
  join public.permissions pe on pe.id = o.permission_id
  where o.user_id = uid and pe.key = perm;
  if found then return v_override; end if;

  return exists (
    select 1
    from public.profiles p
    join public.role_permissions rp on rp.role_id = p.role_id
    join public.permissions pe on pe.id = rp.permission_id
    where p.id = uid and pe.key = perm
  );
end $$;

-- Effective permission keys for the calling user (one round trip for the app shell)
create or replace function public.my_permissions() returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when public.is_super_admin(auth.uid()) then
      (select coalesce(array_agg(pe.key order by pe.key), '{}'::text[]) from public.permissions pe)
    when not public.is_active_user(auth.uid()) then '{}'::text[]
    else
      (select coalesce(array_agg(pe.key order by pe.key), '{}'::text[])
       from public.permissions pe
       where (
              exists (select 1 from public.profiles p
                      join public.role_permissions rp on rp.role_id = p.role_id
                      where p.id = auth.uid() and rp.permission_id = pe.id)
              and not exists (select 1 from public.user_permission_overrides o
                              where o.user_id = auth.uid() and o.permission_id = pe.id and o.granted = false)
             )
          or exists (select 1 from public.user_permission_overrides o
                     where o.user_id = auth.uid() and o.permission_id = pe.id and o.granted = true))
  end;
$$;

-- ---------- department scope helpers ---------------------------------
create or replace function public.in_department(uid uuid, dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_departments ud where ud.user_id = uid and ud.department_id = dept);
$$;

create or replace function public.shares_department(uid uuid, other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_departments a
    join public.user_departments b on b.department_id = a.department_id
    where a.user_id = uid and b.user_id = other
  );
$$;

-- Super admin, the department's head, or an Administrator-role user assigned to it
create or replace function public.manages_department(uid uuid, dept uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin(uid)
      or exists (select 1 from public.departments d where d.id = dept and d.head_id = uid and public.is_active_user(uid))
      or (exists (select 1 from public.profiles p join public.roles r on r.id = p.role_id
                  where p.id = uid and p.is_active and r.key = 'admin')
          and public.in_department(uid, dept));
$$;

-- ---------- document visibility --------------------------------------
-- Single source of truth for "may this user see this document?".
-- Used by RLS on documents and every child table, and by server code.
create or replace function public.can_access_document(uid uuid, doc_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  d record;
begin
  if uid is null or not public.is_active_user(uid) then return false; end if;

  select id, created_by, current_assignee_id, current_department_id,
         originating_department_id, in_transit_to_department_id, confidentiality
  into d
  from public.documents where id = doc_id;
  if not found then return false; end if;

  if public.has_permission(uid, 'documents.view_all') then return true; end if;
  if d.created_by = uid or d.current_assignee_id = uid then return true; end if;
  if exists (select 1 from public.document_assignments a where a.document_id = doc_id and a.assigned_to = uid) then
    return true;
  end if;

  if d.confidentiality = 'Restricted' then
    return public.has_permission(uid, 'documents.view_restricted')
       and (public.in_department(uid, d.current_department_id)
         or public.in_department(uid, d.originating_department_id)
         or public.in_department(uid, d.in_transit_to_department_id));
  end if;

  if public.has_permission(uid, 'documents.view_registry') then return true; end if;

  return public.has_permission(uid, 'documents.view')
     and (public.in_department(uid, d.current_department_id)
       or public.in_department(uid, d.originating_department_id)
       or public.in_department(uid, d.in_transit_to_department_id));
end $$;

-- ---------- audit writer ---------------------------------------------
-- Not executable by browser roles. Called by server code (service role)
-- and by other SECURITY DEFINER functions / triggers.
create or replace function public.write_audit(
  p_user_id       uuid,
  p_action        text,
  p_module        text,
  p_record_id     text    default null,
  p_previous      jsonb   default null,
  p_new           jsonb   default null,
  p_details       jsonb   default null,
  p_ip            text    default null,
  p_department_id uuid    default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_name      text;
  v_role      text;
  v_dept      uuid := p_department_id;
  v_dept_name text;
  v_id        uuid;
begin
  if p_user_id is not null then
    select p.full_name, r.name into v_name, v_role
    from public.profiles p left join public.roles r on r.id = p.role_id
    where p.id = p_user_id;

    if v_dept is null then
      select ud.department_id into v_dept
      from public.user_departments ud
      where ud.user_id = p_user_id
      order by ud.is_primary desc, ud.created_at
      limit 1;
    end if;
  end if;

  if v_dept is not null then
    select d.name into v_dept_name from public.departments d where d.id = v_dept;
  end if;

  insert into public.audit_logs
    (user_id, user_name, user_role, department_id, department_name,
     action, module, record_id, previous_values, new_values, details, ip_address)
  values
    (p_user_id, v_name, v_role, v_dept, v_dept_name,
     p_action, p_module, p_record_id, p_previous, p_new, p_details, p_ip)
  returning id into v_id;

  return v_id;
end $$;

-- ---------- tracking numbers -----------------------------------------
-- Concurrency-safe: the upsert takes a row lock on the year's counter, so
-- concurrent registrations serialize. It runs inside the caller's
-- transaction, so a rolled-back registration also rolls back its number
-- (no gaps, no duplicates). tracking_number UNIQUE is the second guard.
create or replace function public.next_tracking_number() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_fmt    jsonb;
  v_tz     text;
  v_year   integer;
  v_next   integer;
  v_prefix text;
  v_pad    integer;
begin
  select value into v_fmt from public.system_settings where key = 'tracking.format';
  select value #>> '{}' into v_tz from public.system_settings where key = 'org.timezone';

  v_tz     := coalesce(v_tz, 'UTC');
  v_year   := extract(year from (now() at time zone v_tz))::integer;
  v_prefix := coalesce(v_fmt ->> 'prefix', 'BPMC');
  v_pad    := coalesce((v_fmt ->> 'padding')::integer, 6);

  insert into public.tracking_counters (year, last_value) values (v_year, 1)
  on conflict (year) do update set last_value = public.tracking_counters.last_value + 1
  returning last_value into v_next;

  return v_prefix || '-' || v_year::text || '-' || lpad(v_next::text, v_pad, '0');
end $$;

-- ---------- privileges on functions ----------------------------------
-- Supabase grants EXECUTE to anon/authenticated by default; remove it.
revoke all on function public.write_audit(uuid, text, text, text, jsonb, jsonb, jsonb, text, uuid) from public, anon, authenticated;
grant  execute on function public.write_audit(uuid, text, text, text, jsonb, jsonb, jsonb, text, uuid) to service_role;

revoke all on function public.next_tracking_number() from public, anon, authenticated;
grant  execute on function public.next_tracking_number() to service_role;

-- RLS helpers must stay callable by signed-in users (policies run as the caller)
revoke all on function public.is_active_user(uuid)           from public, anon;
revoke all on function public.is_super_admin(uuid)           from public, anon;
revoke all on function public.has_permission(uuid, text)     from public, anon;
revoke all on function public.my_permissions()               from public, anon;
revoke all on function public.in_department(uuid, uuid)      from public, anon;
revoke all on function public.shares_department(uuid, uuid)  from public, anon;
revoke all on function public.manages_department(uuid, uuid) from public, anon;
revoke all on function public.can_access_document(uuid, uuid) from public, anon;

grant execute on function public.is_active_user(uuid)            to authenticated, service_role;
grant execute on function public.is_super_admin(uuid)            to authenticated, service_role;
grant execute on function public.has_permission(uuid, text)      to authenticated, service_role;
grant execute on function public.my_permissions()                to authenticated, service_role;
grant execute on function public.in_department(uuid, uuid)       to authenticated, service_role;
grant execute on function public.shares_department(uuid, uuid)   to authenticated, service_role;
grant execute on function public.manages_department(uuid, uuid) to authenticated, service_role;
grant execute on function public.can_access_document(uuid, uuid) to authenticated, service_role;
