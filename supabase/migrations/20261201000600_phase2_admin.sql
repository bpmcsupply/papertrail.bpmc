-- =====================================================================
-- Migration 6: Phase 2 administration
--  * must_change_password flag
--  * actor attribution for service-role admin operations
--  * atomic, permission-checked admin functions (service_role only)
-- Every admin_* function re-checks the actor's authority IN THE DATABASE,
-- so a bug in server code cannot grant more than the actor may do.
-- =====================================================================

alter table public.profiles add column must_change_password boolean not null default false;

-- The acting user: the JWT user, or the verified actor passed by an admin function.
create or replace function public.current_actor() returns uuid
language sql stable set search_path = public as $$
  select coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid);
$$;

-- Audit trigger now attributes service-role admin operations to the real actor.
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

  perform public.write_audit(v_uid, tg_table_name || '.' || lower(tg_op), tg_table_name, v_record,
                             v_old, v_new, jsonb_build_object('source', v_source), null, null);

  if tg_table_name = 'profiles' and tg_op = 'UPDATE' and old.role_id is distinct from new.role_id then
    perform public.write_audit(v_uid, 'user.role_changed', 'profiles', v_record,
      jsonb_build_object('role_id', old.role_id), jsonb_build_object('role_id', new.role_id),
      jsonb_build_object('target_user', new.id), null, null);
  end if;
  return null;
end $$;

create or replace function public.assert_actor_permission(p_actor uuid, p_perm text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_actor is null or not public.has_permission(p_actor, p_perm) then
    raise exception 'You do not have permission to do that (%).', p_perm using errcode = '42501';
  end if;
end $$;

create or replace function public.assert_actor_super_admin(p_actor uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_actor is null or not public.is_super_admin(p_actor) then
    raise exception 'Only a Super Administrator can do that.' using errcode = '42501';
  end if;
end $$;

-- ---------- departments --------------------------------------------------
create or replace function public.admin_save_department(
  p_actor uuid, p_id uuid, p_name text, p_code text, p_description text, p_head_id uuid,
  p_contact_email text, p_contact_number text, p_is_active boolean
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  v_docs integer;
begin
  perform public.assert_actor_permission(p_actor, 'departments.manage');
  perform set_config('app.actor_id', p_actor::text, true);

  if p_head_id is not null and not public.is_active_user(p_head_id) then
    raise exception 'The department head must be an active user.';
  end if;

  if v_id is null then
    insert into public.departments
      (name, code, description, head_id, contact_email, contact_number, is_active, created_by, updated_by)
    values
      (btrim(p_name), upper(btrim(p_code)), nullif(btrim(p_description), ''), p_head_id,
       nullif(btrim(p_contact_email), ''), nullif(btrim(p_contact_number), ''),
       coalesce(p_is_active, true), p_actor, p_actor)
    returning id into v_id;
  else
    if not coalesce(p_is_active, true) then
      select count(*) into v_docs from public.documents d
      where d.is_active and (d.current_department_id = v_id or d.in_transit_to_department_id = v_id);
      if v_docs > 0 then
        raise exception 'Cannot deactivate: % active document(s) are currently held by this department. Route them first.', v_docs;
      end if;
    end if;
    update public.departments set
      name = btrim(p_name), code = upper(btrim(p_code)), description = nullif(btrim(p_description), ''),
      head_id = p_head_id, contact_email = nullif(btrim(p_contact_email), ''),
      contact_number = nullif(btrim(p_contact_number), ''), is_active = coalesce(p_is_active, true),
      updated_by = p_actor
    where id = v_id;
    if not found then raise exception 'Department not found.'; end if;
  end if;

  -- the head is always a member of the department
  if p_head_id is not null then
    insert into public.user_departments (user_id, department_id, is_primary, created_by)
    values (p_head_id, v_id,
            not exists (select 1 from public.user_departments u where u.user_id = p_head_id and u.is_primary),
            p_actor)
    on conflict (user_id, department_id) do nothing;
  end if;
  return v_id;
end $$;

-- ---------- user <-> department membership -------------------------------
create or replace function public.admin_set_user_departments(
  p_actor uuid, p_user uuid, p_departments uuid[], p_primary uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_cur  uuid[];
  v_deps uuid[] := coalesce(p_departments, '{}'::uuid[]);
  d      uuid;
begin
  perform public.assert_actor_permission(p_actor, 'users.manage');
  perform set_config('app.actor_id', p_actor::text, true);

  select r.key into v_role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = p_user;
  if not found then raise exception 'User not found.'; end if;
  if v_role in ('super_admin', 'admin') and not public.is_super_admin(p_actor) then
    raise exception 'Only a Super Administrator may change the departments of an Administrator account.';
  end if;
  if p_primary is not null and p_primary <> all(v_deps) then
    raise exception 'The primary department must be one of the assigned departments.';
  end if;

  select coalesce(array_agg(department_id), '{}'::uuid[]) into v_cur
  from public.user_departments where user_id = p_user;

  -- every department added or removed must be one the actor manages
  for d in
    select x from unnest(v_deps) x where x <> all(v_cur)
    union all
    select y from unnest(v_cur) y where y <> all(v_deps)
  loop
    if not public.manages_department(p_actor, d) then
      raise exception 'You do not manage one of the selected departments.' using errcode = '42501';
    end if;
    if d = any(v_deps) and not exists (select 1 from public.departments where id = d and is_active) then
      raise exception 'Inactive departments cannot be assigned.';
    end if;
  end loop;

  if exists (select 1 from public.departments dd where dd.head_id = p_user and dd.id <> all(v_deps)) then
    raise exception 'This user is a department head. Assign a new head before removing them from that department.';
  end if;

  delete from public.user_departments where user_id = p_user and department_id <> all(v_deps);
  update public.user_departments set is_primary = false where user_id = p_user and is_primary;
  insert into public.user_departments (user_id, department_id, created_by)
    select p_user, x, p_actor from unnest(v_deps) x on conflict do nothing;
  if cardinality(v_deps) > 0 then
    update public.user_departments set is_primary = true
    where user_id = p_user and department_id = coalesce(p_primary, v_deps[1]);
  end if;
end $$;

create or replace function public.admin_assign_department_member(
  p_actor uuid, p_dept uuid, p_user uuid, p_add boolean
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cur uuid[]; v_new uuid[]; v_primary uuid;
begin
  select coalesce(array_agg(department_id), '{}'::uuid[]) into v_cur from public.user_departments where user_id = p_user;
  v_new := array_remove(v_cur, p_dept);
  if p_add then v_new := array_append(v_new, p_dept); end if;
  select department_id into v_primary from public.user_departments where user_id = p_user and is_primary;
  if v_primary is not null and v_primary <> all(v_new) then v_primary := null; end if;
  perform public.admin_set_user_departments(p_actor, p_user, v_new, v_primary);
end $$;

-- ---------- profiles -------------------------------------------------------
create or replace function public.admin_update_profile(
  p_actor uuid, p_user uuid, p_full_name text, p_username text, p_employee_id text,
  p_position_title text, p_contact_number text, p_role_id uuid, p_is_active boolean,
  p_must_change_password boolean default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old_role text; v_new_role text; v_other integer;
begin
  perform public.assert_actor_permission(p_actor, 'users.manage');
  perform set_config('app.actor_id', p_actor::text, true);

  select r.key into v_old_role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = p_user;
  if not found then raise exception 'User not found.'; end if;
  select key into v_new_role from public.roles where id = p_role_id;
  if v_new_role is null then raise exception 'Role not found.'; end if;

  if not public.is_super_admin(p_actor) then
    if v_new_role in ('super_admin', 'admin') or v_old_role in ('super_admin', 'admin') then
      raise exception 'Only a Super Administrator may assign or modify Administrator accounts.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.user_departments ud
                   where ud.user_id = p_user and public.manages_department(p_actor, ud.department_id)) then
      raise exception 'That user is outside the departments you manage.' using errcode = '42501';
    end if;
  end if;

  if p_actor = p_user and not coalesce(p_is_active, true) then
    raise exception 'You cannot deactivate your own account.';
  end if;
  if v_old_role = 'super_admin' and (v_new_role <> 'super_admin' or not coalesce(p_is_active, true)) then
    select count(*) into v_other from public.profiles p join public.roles r on r.id = p.role_id
    where r.key = 'super_admin' and p.is_active and p.id <> p_user;
    if v_other = 0 then raise exception 'At least one active Super Administrator must remain.'; end if;
  end if;

  update public.profiles set
    full_name = btrim(p_full_name), username = nullif(btrim(p_username), ''),
    employee_id = nullif(btrim(p_employee_id), ''), position_title = nullif(btrim(p_position_title), ''),
    contact_number = nullif(btrim(p_contact_number), ''), role_id = p_role_id,
    is_active = coalesce(p_is_active, true),
    must_change_password = coalesce(p_must_change_password, must_change_password),
    updated_by = p_actor
  where id = p_user;
end $$;

create or replace function public.admin_set_user_active(p_actor uuid, p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text; v_other integer;
begin
  perform public.assert_actor_permission(p_actor, 'users.manage');
  perform set_config('app.actor_id', p_actor::text, true);

  select r.key into v_role from public.profiles p left join public.roles r on r.id = p.role_id where p.id = p_user;
  if not found then raise exception 'User not found.'; end if;
  if v_role is null and p_active then raise exception 'Assign a role before activating this account.'; end if;

  if not public.is_super_admin(p_actor) then
    if v_role in ('super_admin', 'admin') then
      raise exception 'Only a Super Administrator may change Administrator accounts.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.user_departments ud
                   where ud.user_id = p_user and public.manages_department(p_actor, ud.department_id)) then
      raise exception 'That user is outside the departments you manage.' using errcode = '42501';
    end if;
  end if;
  if p_actor = p_user and not p_active then raise exception 'You cannot deactivate your own account.'; end if;
  if v_role = 'super_admin' and not p_active then
    select count(*) into v_other from public.profiles p join public.roles r on r.id = p.role_id
    where r.key = 'super_admin' and p.is_active and p.id <> p_user;
    if v_other = 0 then raise exception 'At least one active Super Administrator must remain.'; end if;
  end if;

  update public.profiles set is_active = p_active, updated_by = p_actor where id = p_user;
end $$;

-- ---------- roles & permissions (Super Administrator only) -----------------
create or replace function public.admin_set_role_permissions(p_actor uuid, p_role uuid, p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_key text; v_keys text[] := coalesce(p_keys, '{}'::text[]);
begin
  perform public.assert_actor_super_admin(p_actor);
  perform set_config('app.actor_id', p_actor::text, true);

  select key into v_key from public.roles where id = p_role;
  if not found then raise exception 'Role not found.'; end if;
  if v_key = 'super_admin' then raise exception 'The Super Administrator role always has every permission.'; end if;
  if exists (select 1 from unnest(v_keys) k where not exists (select 1 from public.permissions where key = k)) then
    raise exception 'Unknown permission key.';
  end if;

  delete from public.role_permissions
  where role_id = p_role and permission_id not in (select id from public.permissions where key = any(v_keys));
  insert into public.role_permissions (role_id, permission_id, created_by)
    select p_role, id, p_actor from public.permissions where key = any(v_keys) on conflict do nothing;
end $$;

create or replace function public.admin_set_user_overrides(
  p_actor uuid, p_user uuid, p_grants text[], p_revokes text[]
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text; g text[] := coalesce(p_grants, '{}'::text[]); r text[] := coalesce(p_revokes, '{}'::text[]);
begin
  perform public.assert_actor_super_admin(p_actor);
  perform set_config('app.actor_id', p_actor::text, true);

  select ro.key into v_role from public.profiles p left join public.roles ro on ro.id = p.role_id where p.id = p_user;
  if not found then raise exception 'User not found.'; end if;
  if v_role = 'super_admin' then raise exception 'Super Administrators always have every permission.'; end if;
  if g && r then raise exception 'A permission cannot be both granted and revoked.'; end if;
  if exists (select 1 from unnest(g || r) k where not exists (select 1 from public.permissions where key = k)) then
    raise exception 'Unknown permission key.';
  end if;

  delete from public.user_permission_overrides where user_id = p_user;
  insert into public.user_permission_overrides (user_id, permission_id, granted, created_by)
    select p_user, id, true, p_actor from public.permissions where key = any(g);
  insert into public.user_permission_overrides (user_id, permission_id, granted, created_by)
    select p_user, id, false, p_actor from public.permissions where key = any(r);
end $$;

-- ---------- aging thresholds (one transaction; ranges must stay contiguous) --
create or replace function public.admin_save_thresholds(p_actor uuid, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record; v_expected integer := 0; v_open boolean := false;
begin
  perform public.assert_actor_permission(p_actor, 'aging.configure');
  perform set_config('app.actor_id', p_actor::text, true);

  update public.aging_threshold_settings t set
    label = btrim(x.label), min_days = x.min_days, max_days = x.max_days, color = x.color, updated_by = p_actor
  from jsonb_to_recordset(p_rows) as x(key text, label text, min_days integer, max_days integer, color text)
  where t.key = x.key;

  for r in select label, min_days, max_days from public.aging_threshold_settings order by sort_order loop
    if v_open then raise exception 'Only the last aging range may have no upper limit.'; end if;
    if r.min_days <> v_expected then
      raise exception 'Aging ranges must be contiguous, starting at day 0 (check "%").', r.label;
    end if;
    if r.max_days is null then v_open := true; else v_expected := r.max_days + 1; end if;
  end loop;
  if not v_open then raise exception 'The last aging range must have no upper limit.'; end if;
end $$;

-- ---------- aging notification schedule ----------------------------------------
create or replace function public.admin_save_schedule(p_actor uuid, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_actor_permission(p_actor, 'aging.configure');
  perform set_config('app.actor_id', p_actor::text, true);
  if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) = 0 then
    raise exception 'The notification schedule must be a non-empty list.';
  end if;
  insert into public.system_settings (key, value, description, updated_by)
  values ('aging.notification_schedule', p_value, 'Automatic aging notification schedule', p_actor)
  on conflict (key) do update set value = excluded.value, updated_by = p_actor;
end $$;

-- ---------- privileges ---------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'assert_actor_permission(uuid, text)', 'assert_actor_super_admin(uuid)',
    'admin_save_department(uuid, uuid, text, text, text, uuid, text, text, boolean)',
    'admin_set_user_departments(uuid, uuid, uuid[], uuid)',
    'admin_assign_department_member(uuid, uuid, uuid, boolean)',
    'admin_update_profile(uuid, uuid, text, text, text, text, text, uuid, boolean, boolean)',
    'admin_set_user_active(uuid, uuid, boolean)',
    'admin_set_role_permissions(uuid, uuid, text[])',
    'admin_set_user_overrides(uuid, uuid, text[], text[])',
    'admin_save_thresholds(uuid, jsonb)',
    'admin_save_schedule(uuid, jsonb)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

revoke all on function public.current_actor() from public, anon;
grant execute on function public.current_actor() to authenticated, service_role;
