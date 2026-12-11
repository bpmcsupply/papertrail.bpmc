-- =====================================================================
-- Migration 8: Phase 3 "Paper Trail" = documents the hospital forwards to
-- the Provincial Government and waits to get back.
--
-- ADDITIVE ONLY. Nothing is dropped, renamed, reset or rewritten; existing
-- documents, history and policies are untouched. The existing `documents`
-- and `document_transactions` tables are reused:
--   title / description / reference_number / document_type_id  (as is)
--   recipient          -> receiving Provincial Government office/department
--   remarks            -> latest problem / follow-up note
--   status             -> Registered   = prepared, not yet forwarded
--                         Forwarded    = forwarded to the Provincial Government
--                         Under Review = in process at the Provincial Government
--                         Returned     = sent back for compliance / needs action
--                         Completed    = finished document returned to hospital
--                         Rejected     = not approved / denied
--                         Archived     = filed away
--   document_transactions = the timeline (registered, forwarded, returned...)
-- New columns hold only what the old schema could not express.
-- Writes go through service_role-only functions (same pattern as migration 6),
-- which re-check the actor's permission AND document visibility in the database.
-- =====================================================================

alter table public.documents
  add column if not exists date_forwarded    date,
  add column if not exists date_returned     date,
  add column if not exists receiving_contact text,
  add column if not exists has_issue         boolean not null default false,
  add column if not exists issue_type        text;

comment on column public.documents.date_forwarded    is 'Paper Trail: date the document was forwarded to the Provincial Government.';
comment on column public.documents.date_returned     is 'Paper Trail: date the finished document came back to the hospital.';
comment on column public.documents.receiving_contact is 'Paper Trail: person or office at the Provincial Government who received it, if known.';
comment on column public.documents.has_issue         is 'Paper Trail: a problem, delay or missing item needs follow-up.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'documents_issue_type_check' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_issue_type_check check (issue_type is null or issue_type in
      ('Delay','Missing document','Incomplete requirements','Lost or cannot be located','Returned for compliance','Other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_returned_after_forwarded' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_returned_after_forwarded
      check (date_returned is null or date_forwarded is null or date_returned >= date_forwarded);
  end if;
end $$;

create index if not exists documents_forwarded_idx on public.documents (date_forwarded desc) where direction = 'outgoing';
create index if not exists documents_issue_idx     on public.documents (has_issue) where has_issue;

-- ---------- create / edit ------------------------------------------------
create or replace function public.pt_save_document(
  p_actor uuid, p_id uuid, p_title text, p_description text, p_reference text,
  p_type_id uuid, p_office_id uuid, p_recipient text, p_contact text,
  p_date_forwarded date, p_remarks text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid := p_id;
  v_office uuid := p_office_id;
  v_status text;
  d        public.documents%rowtype;
begin
  if p_id is null then
    perform public.assert_actor_permission(p_actor, 'documents.register');
  else
    perform public.assert_actor_permission(p_actor, 'documents.edit');
    if not public.can_access_document(p_actor, p_id) then raise exception 'Document not found.'; end if;
  end if;
  perform set_config('app.actor_id', p_actor::text, true);

  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Enter the document title or description.';
  end if;
  if btrim(coalesce(p_recipient, '')) = '' then
    raise exception 'Enter the Provincial Government office or department that received it.';
  end if;
  if p_date_forwarded is not null and p_date_forwarded > current_date + 1 then
    raise exception 'The date forwarded cannot be in the future.';
  end if;
  if p_office_id is not null and not exists (select 1 from public.departments x where x.id = p_office_id and x.is_active) then
    raise exception 'Choose an active hospital office.';
  end if;

  if v_id is null then
    if v_office is null then
      select ud.department_id into v_office from public.user_departments ud
      where ud.user_id = p_actor order by ud.is_primary desc, ud.created_at limit 1;
    end if;
    v_status := case when p_date_forwarded is not null then 'Forwarded' else 'Registered' end;

    insert into public.documents
      (tracking_number, title, description, reference_number, document_type_id, direction, recipient, receiving_contact,
       originating_department_id, current_department_id, date_forwarded, status, remarks,
       last_action, last_action_at, created_by, updated_by)
    values
      (public.next_tracking_number(), btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
       nullif(btrim(coalesce(p_reference, '')), ''), p_type_id, 'outgoing', btrim(p_recipient),
       nullif(btrim(coalesce(p_contact, '')), ''), v_office, v_office, p_date_forwarded, v_status,
       nullif(btrim(coalesce(p_remarks, '')), ''), v_status, now(), p_actor, p_actor)
    returning id into v_id;

    insert into public.document_transactions (document_id, action, from_status, to_status, performed_by, remarks)
    values (v_id, 'registered', null, 'Registered', p_actor, 'Recorded in the Paper Trail');
    if p_date_forwarded is not null then
      insert into public.document_transactions (document_id, action, from_status, to_status, performed_by, remarks)
      values (v_id, 'forwarded', 'Registered', 'Forwarded', p_actor,
              format('Forwarded to %s on %s', btrim(p_recipient), p_date_forwarded));
    end if;

    perform public.write_audit(p_actor, 'paper_trail.created', 'paper-trail', v_id::text, null,
      jsonb_build_object('title', btrim(p_title), 'recipient', btrim(p_recipient), 'status', v_status), null, null, v_office);
  else
    select * into d from public.documents where id = v_id and direction = 'outgoing' for update;
    if not found then raise exception 'Document not found.'; end if;
    if p_date_forwarded is not null and d.date_returned is not null and d.date_returned < p_date_forwarded then
      raise exception 'The date forwarded cannot be after the date returned.';
    end if;

    update public.documents set
      title = btrim(p_title),
      description = nullif(btrim(coalesce(p_description, '')), ''),
      reference_number = nullif(btrim(coalesce(p_reference, '')), ''),
      document_type_id = p_type_id,
      recipient = btrim(p_recipient),
      receiving_contact = nullif(btrim(coalesce(p_contact, '')), ''),
      originating_department_id = coalesce(p_office_id, originating_department_id),
      current_department_id = coalesce(p_office_id, current_department_id),
      -- A not-yet-forwarded document is forwarded through "Update status", never silently here.
      date_forwarded = case when d.status = 'Registered' then d.date_forwarded else coalesce(p_date_forwarded, d.date_forwarded) end,
      remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
      last_action = 'Edited', last_action_at = now(), updated_by = p_actor
    where id = v_id;

    insert into public.document_transactions (document_id, action, from_status, to_status, performed_by, remarks)
    values (v_id, 'edited', d.status, d.status, p_actor, 'Details updated');

    perform public.write_audit(p_actor, 'paper_trail.updated', 'paper-trail', v_id::text, null, null, null, null, d.originating_department_id);
  end if;
  return v_id;
end $$;

-- ---------- status changes ----------------------------------------------
create or replace function public.pt_set_status(
  p_actor uuid, p_id uuid, p_status text, p_date date, p_note text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  d       public.documents%rowtype;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_date  date := coalesce(p_date, current_date);
  v_action text;
begin
  if p_status = 'Archived' then
    perform public.assert_actor_permission(p_actor, 'documents.archive');
  elsif p_status = 'Forwarded' then
    perform public.assert_actor_permission(p_actor, 'documents.forward');
  elsif p_status in ('Returned', 'Completed', 'Rejected') then
    perform public.assert_actor_permission(p_actor, 'documents.receive');
  elsif p_status = 'Under Review' then
    if not (public.has_permission(p_actor, 'documents.update_status')
         or public.has_permission(p_actor, 'documents.forward')
         or public.has_permission(p_actor, 'documents.receive')) then
      raise exception 'You do not have permission to do that (documents.update_status).' using errcode = '42501';
    end if;
  else
    raise exception 'That status cannot be set from the Paper Trail.';
  end if;
  if not public.can_access_document(p_actor, p_id) then raise exception 'Document not found.'; end if;
  perform set_config('app.actor_id', p_actor::text, true);

  select * into d from public.documents where id = p_id and direction = 'outgoing' for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.status = p_status then raise exception 'The document is already marked as "%".', p_status; end if;

  if not (
       (d.status = 'Registered'   and p_status in ('Forwarded', 'Archived'))
    or (d.status = 'Forwarded'    and p_status in ('Under Review', 'Returned', 'Completed', 'Rejected'))
    or (d.status = 'Under Review' and p_status in ('Returned', 'Completed', 'Rejected'))
    or (d.status = 'Returned'     and p_status in ('Forwarded', 'Under Review', 'Completed', 'Rejected'))
    or (d.status in ('Completed', 'Rejected') and p_status = 'Archived')
  ) then
    raise exception 'A document that is "%" cannot be changed to "%".', d.status, p_status;
  end if;

  if p_status in ('Returned', 'Rejected') and v_note is null then
    raise exception 'Add a note explaining why it was returned or not approved.';
  end if;
  if p_status in ('Forwarded', 'Completed') and v_date > current_date + 1 then
    raise exception 'The date cannot be in the future.';
  end if;
  if p_status = 'Completed' and d.date_forwarded is not null and v_date < d.date_forwarded then
    raise exception 'The date returned cannot be before the date forwarded.';
  end if;

  update public.documents set
    status = p_status,
    date_forwarded = case when p_status = 'Forwarded' then v_date else date_forwarded end,
    date_returned  = case when p_status = 'Completed' then v_date else date_returned end,
    completed_at   = case when p_status = 'Completed' then v_date::timestamptz else completed_at end,
    has_issue      = case when p_status = 'Returned' then true
                          when p_status in ('Completed', 'Rejected') then false else has_issue end,
    issue_type     = case when p_status = 'Returned' then 'Returned for compliance'
                          when p_status in ('Completed', 'Rejected') then null else issue_type end,
    remarks        = coalesce(v_note, remarks),
    last_action    = p_status, last_action_at = now(), stage_started_at = now(), updated_by = p_actor
  where id = p_id;

  v_action := case p_status when 'Forwarded' then 'forwarded' when 'Returned' then 'returned'
                            when 'Completed' then 'completed' when 'Rejected' then 'rejected'
                            when 'Archived' then 'archived' else 'status_changed' end;
  insert into public.document_transactions (document_id, action, from_status, to_status, performed_by, remarks)
  values (p_id, v_action, d.status, p_status, p_actor,
          concat_ws(' - ',
            case when p_status in ('Forwarded', 'Completed') then format('Date: %s', v_date) end,
            case when p_status = 'Forwarded' and d.status = 'Returned' and d.date_forwarded is not null
                 then format('Re-forwarded (previously forwarded %s)', d.date_forwarded) end,
            v_note));

  perform public.write_audit(p_actor, 'paper_trail.status_changed', 'paper-trail', p_id::text,
    jsonb_build_object('status', d.status), jsonb_build_object('status', p_status), null, null, d.originating_department_id);
end $$;

-- ---------- problems / follow-up notes -----------------------------------
create or replace function public.pt_add_note(
  p_actor uuid, p_id uuid, p_note text, p_has_issue boolean, p_issue_type text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  d       public.documents%rowtype;
  v_note  text := btrim(coalesce(p_note, ''));
  v_issue boolean := coalesce(p_has_issue, false);
begin
  if not (public.has_permission(p_actor, 'documents.update_status') or public.has_permission(p_actor, 'documents.edit')) then
    raise exception 'You do not have permission to do that (documents.update_status).' using errcode = '42501';
  end if;
  if not public.can_access_document(p_actor, p_id) then raise exception 'Document not found.'; end if;
  perform set_config('app.actor_id', p_actor::text, true);

  if length(v_note) < 3 then raise exception 'Enter the remark or follow-up note.'; end if;
  if v_issue and (p_issue_type is null or p_issue_type not in
      ('Delay','Missing document','Incomplete requirements','Lost or cannot be located','Returned for compliance','Other')) then
    raise exception 'Choose the type of problem.';
  end if;

  select * into d from public.documents where id = p_id and direction = 'outgoing' for update;
  if not found then raise exception 'Document not found.'; end if;

  update public.documents set
    remarks = v_note,
    has_issue = v_issue,
    issue_type = case when v_issue then p_issue_type else null end,
    last_action = 'Note added', last_action_at = now(), updated_by = p_actor
  where id = p_id;

  insert into public.document_transactions (document_id, action, from_status, to_status, performed_by, remarks)
  values (p_id, 'remarks_added', d.status, d.status, p_actor,
          case when v_issue then format('[Problem: %s] %s', p_issue_type, v_note) else v_note end);

  perform public.write_audit(p_actor, 'paper_trail.note_added', 'paper-trail', p_id::text, null,
    jsonb_build_object('has_issue', v_issue, 'issue_type', p_issue_type), null, null, d.originating_department_id);
end $$;

-- ---------- privileges: server (service_role) only ------------------------
revoke all on function public.pt_save_document(uuid, uuid, text, text, text, uuid, uuid, text, text, date, text) from public, anon, authenticated;
revoke all on function public.pt_set_status(uuid, uuid, text, date, text)                                       from public, anon, authenticated;
revoke all on function public.pt_add_note(uuid, uuid, text, boolean, text)                                      from public, anon, authenticated;
grant execute on function public.pt_save_document(uuid, uuid, text, text, text, uuid, uuid, text, text, date, text) to service_role;
grant execute on function public.pt_set_status(uuid, uuid, text, date, text)                                       to service_role;
grant execute on function public.pt_add_note(uuid, uuid, text, boolean, text)                                      to service_role;
