-- =====================================================================
-- Migration 5 of 5: integrity triggers
-- =====================================================================

-- ---------- updated_at -------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','roles','departments','document_types','documents',
                           'system_settings','aging_threshold_settings','notification_preferences']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
                   t || '_set_updated_at', t);
  end loop;
end $$;

-- ---------- append-only tables -----------------------------------------
create or replace function public.prevent_modification() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception '% on % is not allowed: this table is append-only', tg_op, tg_table_name
    using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['audit_logs','document_transactions','document_scan_logs','aging_notification_logs']
  loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function public.prevent_modification()',
                   t || '_append_only', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.prevent_modification()',
                   t || '_no_truncate', t);
  end loop;
end $$;

-- Aging history: the ONLY permitted change is closing an open row (left_at null -> value).
create or replace function public.guard_aging_history() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and old.left_at is null and new.left_at is not null
     and (to_jsonb(new) - 'left_at') = (to_jsonb(old) - 'left_at') then
    return new;
  end if;
  raise exception '% on % is not allowed: rows may only be closed, never edited or removed', tg_op, tg_table_name
    using errcode = '42501';
end $$;

create trigger document_aging_history_guard before update or delete on public.document_aging_history
  for each row execute function public.guard_aging_history();
create trigger document_aging_history_no_truncate before truncate on public.document_aging_history
  for each statement execute function public.prevent_modification();

-- ---------- documents: protect age anchors -------------------------------
-- date_received and tracking_number never change, so total age cannot be reset
-- by forwarding or editing. (Set by register function; corrections need a DBA.)
create or replace function public.guard_document_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.date_received is distinct from old.date_received then
    raise exception 'documents.date_received is immutable' using errcode = '42501';
  end if;
  if new.tracking_number is distinct from old.tracking_number then
    raise exception 'documents.tracking_number is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger documents_guard before update on public.documents
  for each row execute function public.guard_document_update();

-- ---------- profiles: privilege-escalation guard -------------------------
-- auth.uid() is null for service-role/server and migration contexts.
-- For end-user JWTs, role/status/identity changes need authority.
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old_role text;
  v_new_role text;
begin
  if auth.uid() is null then return new; end if;

  if new.role_id is distinct from old.role_id
     or new.is_active is distinct from old.is_active
     or new.email is distinct from old.email
     or new.employee_id is distinct from old.employee_id
     or new.username is distinct from old.username then

    if public.is_super_admin(auth.uid()) then return new; end if;

    if new.id = auth.uid() then
      raise exception 'You cannot change your own role, status or identity fields' using errcode = '42501';
    end if;
    if not public.has_permission(auth.uid(), 'users.manage') then
      raise exception 'Not permitted to change user role or status' using errcode = '42501';
    end if;

    select key into v_old_role from public.roles where id = old.role_id;
    select key into v_new_role from public.roles where id = new.role_id;
    if v_old_role = 'super_admin' or v_new_role = 'super_admin' then
      raise exception 'Only a Super Administrator may grant, remove or modify that role' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ---------- auth.users -> profiles ---------------------------------------
-- New accounts start INACTIVE with NO role. user_metadata is client-controlled,
-- so it is never trusted for role/permission data. An administrator (via the
-- service role) activates the account and assigns the role.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, is_active)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    false
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- automatic audit of administrative tables --------------------
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_old    jsonb;
  v_new    jsonb;
  v_src    jsonb;
  v_record text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new); v_src := v_new;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old); v_new := to_jsonb(new); v_src := v_new;
    -- ignore pure bookkeeping updates
    if (v_old - 'updated_at' - 'updated_by' - 'last_login_at') = (v_new - 'updated_at' - 'updated_by' - 'last_login_at') then
      return null;
    end if;
  else
    v_old := to_jsonb(old); v_src := v_old;
  end if;

  v_record := coalesce(v_src ->> 'id', v_src ->> 'key',
                       concat_ws(':', v_src ->> 'user_id', v_src ->> 'role_id',
                                      v_src ->> 'department_id', v_src ->> 'permission_id'));

  perform public.write_audit(
    v_uid, tg_table_name || '.' || lower(tg_op), tg_table_name, v_record, v_old, v_new,
    jsonb_build_object('source', case when v_uid is null then 'service' else 'user' end),
    null, null);

  if tg_table_name = 'profiles' and tg_op = 'UPDATE' and old.role_id is distinct from new.role_id then
    perform public.write_audit(v_uid, 'user.role_changed', 'profiles', v_record,
      jsonb_build_object('role_id', old.role_id), jsonb_build_object('role_id', new.role_id),
      jsonb_build_object('target_user', new.id), null, null);
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','departments','roles','role_permissions','user_departments',
                           'user_permission_overrides','document_types','system_settings','aging_threshold_settings']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row_change()',
                   t || '_audit', t);
  end loop;
end $$;
