-- =====================================================================
-- Migration 9b: status DONE, snapshot of who/where on every history row, and administrator-only SOFT delete.
--
-- Numbered between 9 and 10 on purpose: migration 10 (aging) now needs the new columns. ADDITIVE and
-- idempotent: nothing is dropped except two CHECK constraints that are re-created with more values,
-- and a few functions/one view that are replaced with the SAME signature (patched copies of the originals).
--
-- Findings that shaped this file (from inspecting the project):
--   * documents.status is a TEXT column with a CHECK constraint (not an enum, not a lookup table).
--   * documents.is_active is a STORED GENERATED column used by indexes and views. It is deliberately NOT
--     redefined; DONE is kept out of "waiting"/aging by explicit status checks instead.
--   * document_transactions is append-only and stored only a user id: name/department snapshots are added.
--   * There was no way to delete a document at all; browsers still have no DELETE privilege.
-- =====================================================================

-- ---------- 1. soft-delete columns on documents ----------
alter table public.documents
  add column if not exists deleted_at      timestamptz,
  add column if not exists deleted_by      uuid references public.profiles(id) on delete restrict,
  add column if not exists deleted_by_name text,
  add column if not exists deletion_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'documents_deleted_consistent') then
    alter table public.documents add constraint documents_deleted_consistent check (
      (deleted_at is null and deleted_by is null and deletion_reason is null)
      or (deleted_at is not null and deleted_by is not null and deletion_reason is not null));
  end if;
end $$;
create index if not exists documents_deleted_idx on public.documents (deleted_at) where deleted_at is not null;

-- ---------- 2. status DONE (replace the CHECK; every existing status is kept) ----------
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.documents'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%''Under Review''%'
  loop
    execute format('alter table public.documents drop constraint %I', c.conname);
  end loop;
  alter table public.documents add constraint documents_status_check check (status in ('Received', 'Registered', 'Pending', 'Under Review', 'Forwarded', 'For Approval', 'Approved', 'Rejected', 'Returned', 'Released', 'Completed', 'Archived', 'DONE'));
end $$;

-- ---------- 3. history rows remember WHO (name) and WHERE (department) at that moment ----------
alter table public.document_transactions
  add column if not exists performed_by_name            text,
  add column if not exists performed_by_department_id   uuid,    -- deliberately no FK: history must never be touched by cascades
  add column if not exists performed_by_department_name text;

do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.document_transactions'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%qr_generated%'
  loop
    execute format('alter table public.document_transactions drop constraint %I', c.conname);
  end loop;
  alter table public.document_transactions add constraint document_transactions_action_check check (action in ('registered', 'received', 'forwarded', 'assigned', 'reassigned', 'status_changed', 'approval_requested', 'approved', 'rejected', 'returned', 'released', 'completed', 'archived', 'edited', 'remarks_added', 'attachment_added', 'attachment_removed', 'transfer_accepted', 'transfer_rejected', 'qr_generated', 'marked_done', 'deleted', 'restored'));
end $$;

-- ---------- 4. permission to mark a document DONE (visible and editable in Roles and permissions) ----------
insert into public.permissions (key, module, description)
values ('documents.mark_done', 'documents', 'Mark a document as DONE')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.key = 'documents.mark_done'
where r.key in ('staff', 'department_head', 'records_officer')
on conflict do nothing;

-- ---------- 5. documents are never hard-deleted, not even by the service role ----------
create or replace function public.prevent_document_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Documents are never deleted from the database. An administrator can remove a paper from active records (soft delete) instead.'
    using errcode = '42501';
end $$;
drop trigger if exists documents_no_hard_delete on public.documents;
create trigger documents_no_hard_delete before delete on public.documents
  for each row execute function public.prevent_document_delete();
drop trigger if exists documents_no_truncate on public.documents;
create trigger documents_no_truncate before truncate on public.documents
  for each statement execute function public.prevent_document_delete();

-- ---------- 6. administrator checks (by ROLE, not by the editable permission matrix) ----------
create or replace function public._is_document_admin(p_actor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p join public.roles r on r.id = p.role_id
                 where p.id = p_actor and p.is_active and r.key in ('super_admin', 'admin'));
$$;

-- Super Administrators: any paper. Administrators: papers held or originated by a department they belong to.
create or replace function public._admin_can_manage_doc(p_actor uuid, p_current uuid, p_origin uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin(p_actor)
      or (public._is_document_admin(p_actor)
          and (public.in_department(p_actor, p_current) or public.in_department(p_actor, p_origin)));
$$;

create or replace function public.can_admin_view_deleted(p_actor uuid, p_doc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.documents d
                 where d.id = p_doc and d.deleted_at is not null
                   and public._admin_can_manage_doc(p_actor, d.current_department_id, d.originating_department_id));
$$;

-- ---------- 7. replaced functions (same signatures; patched copies of the originals) ----------
-- can_access_document: a soft-deleted paper is invisible to every normal query.
create or replace function public.can_access_document(uid uuid, doc_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  d record;
begin
  if uid is null or not public.is_active_user(uid) then return false; end if;

  select id, created_by, current_assignee_id, current_department_id,
         originating_department_id, in_transit_to_department_id, confidentiality, deleted_at
  into d
  from public.documents where id = doc_id;
  if not found then return false; end if;
  -- A soft-deleted paper is invisible to everyone through this one function (RLS on documents and every child table use it).
  -- Administrators reach deleted papers only through the dedicated functions below.
  if d.deleted_at is not null then return false; end if;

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

-- _log_tx: also records the actor's name and department as they were at that moment.
create or replace function public._log_tx(
  p_doc uuid, p_action text, p_from_dept uuid, p_to_dept uuid, p_prev uuid, p_new uuid,
  p_from_status text, p_to_status text, p_actor uuid, p_remarks text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ts timestamptz := clock_timestamp();   -- clock_timestamp keeps same-transaction rows ordered
        v_name text; v_dept uuid; v_dept_name text;
begin
  if p_actor is not null then
    select p.full_name into v_name from public.profiles p where p.id = p_actor;
    select ud.department_id, dp.name into v_dept, v_dept_name
    from public.user_departments ud join public.departments dp on dp.id = ud.department_id
    where ud.user_id = p_actor order by ud.is_primary desc, ud.created_at limit 1;
  end if;
  insert into public.document_transactions
    (document_id, action, from_department_id, to_department_id, previous_assignee_id, new_assignee_id,
     from_status, to_status, performed_by, remarks, created_at,
     performed_by_name, performed_by_department_id, performed_by_department_name)
  values (p_doc, p_action, p_from_dept, p_to_dept, p_prev, p_new, p_from_status, p_to_status,
          p_actor, nullif(btrim(p_remarks), ''), v_ts, v_name, v_dept, v_dept_name)
  returning id into v_id;
  update public.documents set last_action = p_action, last_action_at = v_ts, updated_by = p_actor where id = p_doc;
  return v_id;
end $$;

-- archive_document: a DONE paper can be archived too.
create or replace function public.archive_document(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.archive');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.status not in ('Completed', 'Released', 'Rejected', 'DONE') then raise exception 'Only DONE, completed, released or rejected documents can be archived.'; end if;
  if not public.is_super_admin(p_actor) and not (public.in_department(p_actor, d.current_department_id) or public.has_permission(p_actor, 'documents.view_registry')) then
    raise exception 'You cannot archive this document.' using errcode = '42501';
  end if;
  update public.documents set status = 'Archived', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'archived', null, d.current_department_id, null, null, d.status, 'Archived', p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.archived', p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', 'Archived'), null);
end $$;

-- admin_save_department: deleted and DONE papers no longer block deactivating a department.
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
      where d.is_active and d.deleted_at is null and d.status <> 'DONE'
        and (d.current_department_id = v_id or d.in_transit_to_department_id = v_id);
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

-- paper_trail_v: a DONE paper stops showing "days outstanding".
create or replace view public.paper_trail_v with (security_invoker = true) as
select d.id, d.tracking_number, d.title, d.reference_number, d.description, d.document_type_id,
       d.recipient as province_office, d.provincial_contact, d.status, d.priority, d.confidentiality, d.direction,
       d.date_received, d.date_forwarded, d.date_returned, d.remarks, d.is_active,
       d.current_department_id, d.originating_department_id, d.created_by, d.created_at, d.last_action, d.last_action_at,
       d.public_tracking_enabled,
       case when d.date_forwarded is not null and d.date_returned is null and d.status <> 'DONE' then public._today_org() - d.date_forwarded end as days_outstanding,
       case when d.date_forwarded is not null and d.date_returned is not null then d.date_returned - d.date_forwarded end as turnaround_days,
       (select count(*) from public.document_issues i where i.document_id = d.id and i.status = 'Open')::integer as open_issues,
       (select min(i.follow_up_date) from public.document_issues i where i.document_id = d.id and i.status = 'Open') as next_follow_up
from public.documents d;

-- ---------- 8. mark DONE ----------
create or replace function public.mark_document_done(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.mark_done');
  select * into d from public.documents where id = p_doc for update;       -- lock: a double click cannot create two entries
  if not found or d.deleted_at is not null then raise exception 'Document not found.'; end if;
  if not public.can_access_document(p_actor, p_doc) then raise exception 'You cannot access this document.' using errcode = '42501'; end if;
  if d.status = 'DONE' then raise exception 'This document is already marked DONE.'; end if;
  if d.status in ('Archived', 'Completed', 'Released', 'Rejected') then
    raise exception 'A % document cannot be marked DONE.', lower(d.status);
  end if;

  update public.documents set status = 'DONE', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'marked_done', null, null, null, null, d.status, 'DONE', p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.marked_done', p_doc, jsonb_build_object('status', d.status),
                            jsonb_build_object('status', 'DONE'), jsonb_build_object('remarks', nullif(btrim(p_remarks), '')));
end $$;

-- ---------- 9. administrator-only soft delete, list and restore ----------
create or replace function public.delete_document(p_actor uuid, p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_name text;
begin
  if not public._is_document_admin(p_actor) then
    raise exception 'Only an Administrator or Super Administrator can delete a paper.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for the deletion (at least 5 characters).'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.deleted_at is not null then raise exception 'This paper is already deleted.'; end if;
  if not public._admin_can_manage_doc(p_actor, d.current_department_id, d.originating_department_id) then
    raise exception 'You can only delete papers of the departments you administer.' using errcode = '42501';
  end if;

  select full_name into v_name from public.profiles where id = p_actor;
  update public.documents set deleted_at = clock_timestamp(), deleted_by = p_actor, deleted_by_name = v_name,
         deletion_reason = btrim(p_reason) where id = p_doc;
  perform public._log_tx(p_doc, 'deleted', null, null, null, null, d.status, d.status, p_actor, 'Deleted by an administrator. Reason: ' || btrim(p_reason));
  perform public._audit_doc(p_actor, 'document.deleted', p_doc, jsonb_build_object('status', d.status, 'deleted', false),
                            jsonb_build_object('deleted', true), jsonb_build_object('reason', btrim(p_reason)));
end $$;

create or replace function public.restore_document(p_actor uuid, p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  if not public._is_document_admin(p_actor) then
    raise exception 'Only an Administrator or Super Administrator can restore a paper.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for the restoration (at least 5 characters).'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.deleted_at is null then raise exception 'This paper is not deleted.'; end if;
  if not public._admin_can_manage_doc(p_actor, d.current_department_id, d.originating_department_id) then
    raise exception 'You can only restore papers of the departments you administer.' using errcode = '42501';
  end if;

  update public.documents set deleted_at = null, deleted_by = null, deleted_by_name = null, deletion_reason = null where id = p_doc;
  perform public._log_tx(p_doc, 'restored', null, null, null, null, d.status, d.status, p_actor, 'Restored by an administrator. Reason: ' || btrim(p_reason));
  perform public._audit_doc(p_actor, 'document.restored', p_doc,
    jsonb_build_object('deleted', true, 'deleted_at', d.deleted_at, 'deleted_by', d.deleted_by, 'deletion_reason', d.deletion_reason),
    jsonb_build_object('deleted', false), jsonb_build_object('reason', btrim(p_reason)));
end $$;

create or replace function public.list_deleted_documents(p_actor uuid)
returns table (id uuid, tracking_number text, title text, reference_number text, province_office text, status text,
               department_name text, deleted_at timestamptz, deleted_by uuid, deleted_by_name text, deletion_reason text)
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_document_admin(p_actor) then
    raise exception 'Only an Administrator or Super Administrator can view deleted papers.' using errcode = '42501';
  end if;
  return query
    select d.id, d.tracking_number, d.title, d.reference_number, d.recipient, d.status, dp.name,
           d.deleted_at, d.deleted_by, d.deleted_by_name, d.deletion_reason
    from public.documents d
    left join public.departments dp on dp.id = coalesce(d.current_department_id, d.originating_department_id)
    where d.deleted_at is not null
      and public._admin_can_manage_doc(p_actor, d.current_department_id, d.originating_department_id)
    order by d.deleted_at desc
    limit 500;
end $$;

-- ---------- 10. privileges ----------
do $$
declare f text;
begin
  foreach f in array array[
    '_is_document_admin(uuid)', '_admin_can_manage_doc(uuid, uuid, uuid)', 'can_admin_view_deleted(uuid, uuid)',
    'mark_document_done(uuid, uuid, text)', 'delete_document(uuid, uuid, text)', 'restore_document(uuid, uuid, text)',
    'list_deleted_documents(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
