-- Provincial Departments: a managed list of the Provincial Government offices/departments the hospital forwards papers to.
-- Feeds the dropdown on the register / forward / correct forms. documents.recipient keeps storing the office NAME,
-- so every existing report, aging view and filter keeps working unchanged.
-- Additive only: no existing table, policy, function or record is modified or deleted.

-- ---------- permissions -------------------------------------------------------
insert into public.permissions (key, module, description) values
  ('provincial_departments.view',   'provincial_departments', 'View the list of Provincial Government departments'),
  ('provincial_departments.manage', 'provincial_departments', 'Add, edit and deactivate Provincial Government departments')
on conflict (key) do nothing;

-- admin: manage + view; everyone who records papers or supervises them: view (the dropdown itself is open to any active user)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = any(array['provincial_departments.view','provincial_departments.manage'])
where r.key = 'admin' on conflict do nothing;
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = 'provincial_departments.view'
where r.key in ('department_head','records_officer','staff') on conflict do nothing;

-- ---------- table -------------------------------------------------------------
create table public.provincial_departments (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  code           text,
  description    text,
  contact_person text,
  contact_number text,
  contact_email  text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references public.profiles(id) on delete set null,
  updated_by     uuid references public.profiles(id) on delete set null,
  constraint provincial_departments_name_nonblank check (length(btrim(name)) between 2 and 200),
  constraint provincial_departments_code_format check (code is null or code ~ '^[A-Za-z0-9_-]{2,12}$')
);
create unique index provincial_departments_name_key on public.provincial_departments (lower(btrim(name)));
create unique index provincial_departments_code_key on public.provincial_departments (upper(code)) where code is not null;
create index provincial_departments_active_idx on public.provincial_departments (is_active, name);

create trigger provincial_departments_set_updated_at before update on public.provincial_departments
  for each row execute function public.set_updated_at();
create trigger provincial_departments_audit after insert or update or delete on public.provincial_departments
  for each row execute function public.audit_row_change();

-- ---------- row level security --------------------------------------------------
alter table public.provincial_departments enable row level security;
-- names are needed by every form's dropdown
create policy provincial_departments_select on public.provincial_departments for select to authenticated
  using (public.is_active_user(auth.uid()));
create policy provincial_departments_write on public.provincial_departments for all to authenticated
  using      (public.has_permission(auth.uid(), 'provincial_departments.manage'))
  with check (public.has_permission(auth.uid(), 'provincial_departments.manage'));

-- ---------- one-time backfill: keep every office already typed on existing papers ----------
insert into public.provincial_departments (name)
select distinct on (lower(btrim(recipient))) btrim(recipient)
from public.documents
where recipient is not null and length(btrim(recipient)) between 2 and 200
order by lower(btrim(recipient)), btrim(recipient)
on conflict do nothing;

-- ---------- save (one transaction, attributed, rename-safe) -------------------------
create or replace function public.admin_save_provincial_department(
  p_actor uuid, p_id uuid, p_name text, p_code text, p_description text,
  p_contact_person text, p_contact_number text, p_contact_email text, p_is_active boolean
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id; v_old text; v_used integer;
begin
  perform public.assert_actor_permission(p_actor, 'provincial_departments.manage');
  perform set_config('app.actor_id', p_actor::text, true);

  if v_id is null then
    insert into public.provincial_departments (name, code, description, contact_person, contact_number, contact_email, is_active, created_by, updated_by)
    values (btrim(p_name), nullif(upper(btrim(p_code)), ''), nullif(btrim(p_description), ''), nullif(btrim(p_contact_person), ''),
            nullif(btrim(p_contact_number), ''), nullif(btrim(p_contact_email), ''), coalesce(p_is_active, true), p_actor, p_actor)
    returning id into v_id;
  else
    select name into v_old from public.provincial_departments where id = v_id for update;
    if not found then raise exception 'Provincial department not found.'; end if;
    -- documents store the NAME. Renaming a department that papers already reference would split their history.
    if lower(btrim(v_old)) <> lower(btrim(p_name)) then
      select count(*) into v_used from public.documents where lower(btrim(recipient)) = lower(btrim(v_old));
      if v_used > 0 then
        raise exception 'This department is used by % paper(s), so its name cannot be changed. Deactivate it and add the new name instead.', v_used;
      end if;
    end if;
    update public.provincial_departments set
      name = btrim(p_name), code = nullif(upper(btrim(p_code)), ''), description = nullif(btrim(p_description), ''),
      contact_person = nullif(btrim(p_contact_person), ''), contact_number = nullif(btrim(p_contact_number), ''),
      contact_email = nullif(btrim(p_contact_email), ''), is_active = coalesce(p_is_active, true), updated_by = p_actor
    where id = v_id;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'A provincial department with that name or code already exists.';
end $$;

revoke all on function public.admin_save_provincial_department(uuid, uuid, text, text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_save_provincial_department(uuid, uuid, text, text, text, text, text, text, boolean) to service_role;

grant select, insert, update, delete on public.provincial_departments to authenticated, service_role;
notify pgrst, 'reload schema';
