-- =====================================================================
-- Migration 7: Phase 3 (documents, routing, attachments) + Phase 4 (QR)
-- Pattern (same as migration 6): every workflow function takes the verified
-- actor id, re-checks permission AND responsibility in the database, writes the
-- transaction record, maintains aging history, notifies, and audits — atomically.
-- Executable by service_role only; browsers cannot call them.
-- =====================================================================

-- ---------- private storage bucket for attachments ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('document-attachments', 'document-attachments', false, 10485760,
        array['application/pdf','application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- No storage.objects policies are created: browsers can neither read nor write the bucket.
-- Uploads use server-issued signed upload URLs; downloads use short-lived signed URLs.

create index if not exists document_transactions_new_assignee_idx  on public.document_transactions (new_assignee_id);
create index if not exists document_transactions_prev_assignee_idx on public.document_transactions (previous_assignee_id);

-- ---------- names visible across departments ----------
create or replace function public.can_see_user_name(viewer uuid, target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select viewer is not null and public.is_active_user(viewer) and (
    viewer = target
    or public.has_permission(viewer, 'users.view_all')
    or public.shares_department(viewer, target)
    or exists (select 1 from public.document_transactions t
               where (t.performed_by = target or t.new_assignee_id = target or t.previous_assignee_id = target)
                 and public.can_access_document(viewer, t.document_id))
    or exists (select 1 from public.documents d
               where (d.current_assignee_id = target or d.created_by = target)
                 and public.can_access_document(viewer, d.id))
  );
$$;

-- Names only, and only for people the viewer legitimately encounters (shared department
-- or handled a document the viewer may see). Everything else about a profile stays private.
create or replace view public.user_directory as
  select p.id, p.full_name, p.position_title
  from public.profiles p
  where public.can_see_user_name(auth.uid(), p.id);
revoke all on public.user_directory from anon, public;
grant select on public.user_directory to authenticated;

-- ---------- internal helpers ----------
create or replace function public.can_act_on_document(p_actor uuid, p_doc uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare d record;
begin
  if p_actor is null or not public.is_active_user(p_actor) then return false; end if;
  select current_department_id, current_assignee_id, in_transit_to_department_id into d
  from public.documents where id = p_doc;
  if not found then return false; end if;
  if public.is_super_admin(p_actor) then return true; end if;
  if d.in_transit_to_department_id is not null then return false; end if;     -- custody frozen during a transfer
  if not public.in_department(p_actor, d.current_department_id) then return false; end if;
  return d.current_assignee_id is null
      or d.current_assignee_id = p_actor
      or public.has_permission(p_actor, 'documents.assign');
end $$;

create or replace function public._log_tx(
  p_doc uuid, p_action text, p_from_dept uuid, p_to_dept uuid, p_prev uuid, p_new uuid,
  p_from_status text, p_to_status text, p_actor uuid, p_remarks text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ts timestamptz := clock_timestamp();   -- clock_timestamp keeps same-transaction rows ordered
begin
  insert into public.document_transactions
    (document_id, action, from_department_id, to_department_id, previous_assignee_id, new_assignee_id,
     from_status, to_status, performed_by, remarks, created_at)
  values (p_doc, p_action, p_from_dept, p_to_dept, p_prev, p_new, p_from_status, p_to_status,
          p_actor, nullif(btrim(p_remarks), ''), v_ts)
  returning id into v_id;
  update public.documents set last_action = p_action, last_action_at = v_ts, updated_by = p_actor where id = p_doc;
  return v_id;
end $$;

create or replace function public._audit_doc(p_actor uuid, p_action text, p_doc uuid, p_prev jsonb, p_new jsonb, p_details jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare v_dept uuid; v_no text;
begin
  select current_department_id, tracking_number into v_dept, v_no from public.documents where id = p_doc;
  perform public.write_audit(p_actor, p_action, 'documents', p_doc::text, p_prev, p_new,
                             coalesce(p_details, '{}'::jsonb) || jsonb_build_object('tracking_number', v_no), null, v_dept);
end $$;

create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_doc uuid, p_dedupe text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or not public.is_active_user(p_user) then return; end if;
  if exists (select 1 from public.notification_preferences np
             where np.user_id = p_user and (not np.in_app or p_type = any (np.muted_types))) then return; end if;
  insert into public.notifications (user_id, type, title, body, document_id, link, dedupe_key)
  values (p_user, p_type, p_title, p_body, p_doc, '/documents/' || p_doc::text, p_dedupe)
  on conflict (user_id, dedupe_key) do nothing;
end $$;

create or replace function public._notify_dept(p_dept uuid, p_type text, p_title text, p_body text, p_doc uuid, p_except uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in
    select distinct p.id from public.profiles p
    left join public.user_departments ud on ud.user_id = p.id and ud.department_id = p_dept
    left join public.departments d on d.id = p_dept
    where p.is_active and (d.head_id = p.id or (ud.user_id is not null and public.has_permission(p.id, 'documents.receive')))
  loop
    if u is distinct from p_except then perform public._notify(u, p_type, p_title, p_body, p_doc); end if;
  end loop;
end $$;

-- close the open department stay and the open assignment (used by every terminal event)
create or replace function public._close_custody(p_doc uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.document_aging_history set left_at = clock_timestamp() where document_id = p_doc and left_at is null;
  update public.document_assignments  set unassigned_at = clock_timestamp() where document_id = p_doc and unassigned_at is null;
end $$;

create or replace function public._require_acceptance() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::boolean from public.system_settings where key = 'transfers.require_acceptance'), false);
$$;

-- ---------- registration (also creates the QR record: no duplicate document rows) ----------
create or replace function public.register_document(
  p_actor uuid, p_title text, p_subject text, p_type_id uuid, p_reference text, p_direction text,
  p_sender text, p_recipient text, p_origin uuid, p_date_received timestamptz, p_priority text,
  p_confidentiality text, p_description text, p_remarks text, p_assign_to uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_no text; v_status text; v_now timestamptz := clock_timestamp(); v_recv timestamptz;
begin
  perform public.assert_actor_permission(p_actor, 'documents.register');
  if p_direction not in ('incoming', 'outgoing', 'internal') then raise exception 'Invalid document direction.'; end if;
  if not exists (select 1 from public.departments where id = p_origin and is_active) then
    raise exception 'Choose an active originating department.';
  end if;
  if not public.is_super_admin(p_actor) and not public.in_department(p_actor, p_origin) then
    raise exception 'You can only register documents for a department you belong to.' using errcode = '42501';
  end if;
  if p_assign_to is not null and not (public.is_active_user(p_assign_to) and public.in_department(p_assign_to, p_origin)) then
    raise exception 'The assignee must be an active member of the originating department.';
  end if;
  if p_type_id is not null and not exists (select 1 from public.document_types where id = p_type_id and is_active) then
    raise exception 'Choose an active document category.';
  end if;
  v_recv := coalesce(p_date_received, v_now);
  -- tolerate a few minutes of clock difference between the browser and the server, then clamp
  if v_recv > v_now + interval '5 minutes' then raise exception 'The date received cannot be in the future.'; end if;
  v_recv := least(v_recv, v_now);

  v_status := case when p_direction = 'incoming' then 'Received' else 'Registered' end;
  v_no := public.next_tracking_number();

  insert into public.documents
    (tracking_number, title, subject, document_type_id, reference_number, direction, sender, recipient,
     originating_department_id, current_department_id, current_assignee_id, date_received, priority,
     confidentiality, description, status, remarks, custody_started_at, assigned_at, stage_started_at,
     last_action, last_action_at, created_by, updated_by)
  values
    (v_no, btrim(p_title), nullif(btrim(p_subject), ''), p_type_id, nullif(btrim(p_reference), ''), p_direction,
     nullif(btrim(p_sender), ''), nullif(btrim(p_recipient), ''), p_origin, p_origin, p_assign_to, v_recv, p_priority,
     p_confidentiality, nullif(btrim(p_description), ''), v_status, nullif(btrim(p_remarks), ''), v_recv,
     case when p_assign_to is null then null else v_now end, v_recv, 'registered', v_now, p_actor, p_actor)
  returning id into v_id;

  insert into public.document_qr_codes (document_id, created_by) values (v_id, p_actor);
  insert into public.document_aging_history (document_id, department_id, stage, assigned_to, entered_at, entered_by)
    values (v_id, p_origin, v_status, p_assign_to, v_recv, p_actor);

  perform public._log_tx(v_id, 'registered', null, p_origin, null, p_assign_to, null, v_status, p_actor, p_remarks);
  perform public._log_tx(v_id, 'qr_generated', null, null, null, null, null, null, p_actor, 'QR code generated automatically');
  if p_assign_to is not null then
    insert into public.document_assignments (document_id, department_id, assigned_to, assigned_by) values (v_id, p_origin, p_assign_to, p_actor);
    perform public._log_tx(v_id, 'assigned', null, p_origin, null, p_assign_to, v_status, v_status, p_actor, null);
    perform public._notify(p_assign_to, 'document_assigned', 'A document was assigned to you', v_no || ' — ' || btrim(p_title), v_id);
  end if;

  perform public._audit_doc(p_actor, 'document.registered', v_id, null,
    jsonb_build_object('title', btrim(p_title), 'direction', p_direction, 'priority', p_priority, 'status', v_status), null);
  perform public._audit_doc(p_actor, 'qr.generated', v_id, null, null, null);
  return jsonb_build_object('id', v_id, 'tracking_number', v_no);
end $$;

-- ---------- routing ----------
create or replace function public.forward_document(p_actor uuid, p_doc uuid, p_to uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.forward');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is closed and cannot be forwarded.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'This document is already waiting to be received by another department.'; end if;
  if d.status = 'For Approval' then raise exception 'Resolve the pending approval before forwarding.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  if p_to = d.current_department_id then raise exception 'The document is already in that department.'; end if;
  if not exists (select 1 from public.departments where id = p_to and is_active) then raise exception 'Choose an active receiving department.'; end if;

  -- Custody does NOT move yet: the receiving department must confirm (receive_document).
  update public.documents set in_transit_to_department_id = p_to, status = 'Forwarded', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'forwarded', d.current_department_id, p_to, d.current_assignee_id, null, d.status, 'Forwarded', p_actor, p_remarks);
  perform public._notify_dept(p_to, 'document_forwarded', 'A document was forwarded to your department',
                              d.tracking_number || ' — ' || d.title, p_doc, p_actor);
  perform public._audit_doc(p_actor, 'document.forwarded', p_doc, jsonb_build_object('department_id', d.current_department_id),
                            jsonb_build_object('to_department_id', p_to), null);
end $$;

create or replace function public.receive_document(p_actor uuid, p_doc uuid, p_assign_to uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_to uuid; v_now timestamptz := clock_timestamp(); v_accept boolean := public._require_acceptance();
begin
  perform public.assert_actor_permission(p_actor, 'documents.receive');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  v_to := d.in_transit_to_department_id;
  if v_to is null then raise exception 'This document is not waiting to be received.'; end if;
  if not public.is_super_admin(p_actor) and not public.in_department(p_actor, v_to) then
    raise exception 'Only members of the receiving department can receive this document.' using errcode = '42501';
  end if;
  if p_assign_to is not null and not (public.is_active_user(p_assign_to) and public.in_department(p_assign_to, v_to)) then
    raise exception 'The assignee must be an active member of the receiving department.';
  end if;

  -- previous department's stay is preserved; the new department's aging starts NOW, total age is untouched
  update public.document_aging_history set left_at = v_now where document_id = p_doc and left_at is null;
  update public.document_assignments  set unassigned_at = v_now where document_id = p_doc and unassigned_at is null;
  insert into public.document_aging_history (document_id, department_id, stage, assigned_to, entered_at, entered_by)
    values (p_doc, v_to, 'Received', p_assign_to, v_now, p_actor);

  update public.documents set
    current_department_id = v_to, in_transit_to_department_id = null, current_assignee_id = p_assign_to,
    assigned_at = case when p_assign_to is null then null else v_now end,
    custody_started_at = v_now, stage_started_at = v_now, status = 'Received'
  where id = p_doc;

  perform public._log_tx(p_doc, case when v_accept then 'transfer_accepted' else 'received' end,
                         d.current_department_id, v_to, d.current_assignee_id, null, d.status, 'Received', p_actor, p_remarks);
  if p_assign_to is not null then
    insert into public.document_assignments (document_id, department_id, assigned_to, assigned_by) values (p_doc, v_to, p_assign_to, p_actor);
    perform public._log_tx(p_doc, 'assigned', null, v_to, null, p_assign_to, 'Received', 'Received', p_actor, null);
    perform public._notify(p_assign_to, 'document_assigned', 'A document was assigned to you', d.tracking_number || ' — ' || d.title, p_doc);
  else
    perform public._notify_dept(v_to, 'document_received', 'A document was received and needs assignment', d.tracking_number || ' — ' || d.title, p_doc, p_actor);
  end if;
  perform public._audit_doc(p_actor, 'document.received', p_doc, jsonb_build_object('department_id', d.current_department_id),
                            jsonb_build_object('department_id', v_to, 'assignee_id', p_assign_to), null);
end $$;

create or replace function public.reject_transfer(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_to uuid;
begin
  perform public.assert_actor_permission(p_actor, 'documents.receive');
  if not public._require_acceptance() then raise exception 'Rejecting transfers is not enabled. Ask an administrator to turn on transfer acceptance.'; end if;
  if nullif(btrim(p_remarks), '') is null then raise exception 'Give a reason for rejecting the transfer.'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  v_to := d.in_transit_to_department_id;
  if v_to is null then raise exception 'This document is not waiting to be received.'; end if;
  if not public.is_super_admin(p_actor) and not public.in_department(p_actor, v_to) then
    raise exception 'Only members of the receiving department can reject this transfer.' using errcode = '42501';
  end if;
  update public.documents set in_transit_to_department_id = null, status = 'Returned', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'transfer_rejected', v_to, d.current_department_id, null, d.current_assignee_id, d.status, 'Returned', p_actor, p_remarks);
  if d.current_assignee_id is not null then
    perform public._notify(d.current_assignee_id, 'document_returned', 'A transfer was rejected', d.tracking_number || ' — ' || btrim(p_remarks), p_doc);
  else
    perform public._notify_dept(d.current_department_id, 'document_returned', 'A transfer was rejected', d.tracking_number || ' — ' || btrim(p_remarks), p_doc, p_actor);
  end if;
  perform public._audit_doc(p_actor, 'document.transfer_rejected', p_doc, null, jsonb_build_object('rejected_by_department', v_to), jsonb_build_object('reason', p_remarks));
end $$;

create or replace function public.assign_document(p_actor uuid, p_doc uuid, p_assignee uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_now timestamptz := clock_timestamp();
begin
  perform public.assert_actor_permission(p_actor, 'documents.assign');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is closed.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'Receive the transfer before assigning the document.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  if not (public.is_active_user(p_assignee) and public.in_department(p_assignee, d.current_department_id)) then
    raise exception 'The assignee must be an active member of the department that holds the document.';
  end if;
  if d.current_assignee_id = p_assignee then raise exception 'The document is already assigned to that person.'; end if;

  update public.document_assignments set unassigned_at = v_now where document_id = p_doc and unassigned_at is null;
  insert into public.document_assignments (document_id, department_id, assigned_to, assigned_by, note)
    values (p_doc, d.current_department_id, p_assignee, p_actor, nullif(btrim(p_remarks), ''));
  update public.documents set current_assignee_id = p_assignee, assigned_at = v_now where id = p_doc;
  perform public._log_tx(p_doc, case when d.current_assignee_id is null then 'assigned' else 'reassigned' end,
                         null, d.current_department_id, d.current_assignee_id, p_assignee, d.status, d.status, p_actor, p_remarks);
  perform public._notify(p_assignee, 'document_assigned', 'A document was assigned to you', d.tracking_number || ' — ' || d.title, p_doc);
  perform public._audit_doc(p_actor, 'document.assigned', p_doc, jsonb_build_object('assignee_id', d.current_assignee_id), jsonb_build_object('assignee_id', p_assignee), null);
end $$;

create or replace function public.change_document_status(p_actor uuid, p_doc uuid, p_status text, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.update_status');
  if p_status not in ('Pending', 'Under Review') then raise exception 'That status is set through its own action (forward, approval, release, complete, archive).'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is closed.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'Receive the transfer first.'; end if;
  if d.status = 'For Approval' then raise exception 'Resolve the pending approval first.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  if d.status = p_status then raise exception 'The document already has that status.'; end if;
  update public.documents set status = p_status, stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'status_changed', null, d.current_department_id, null, null, d.status, p_status, p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.status_changed', p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', p_status), null);
end $$;

-- ---------- approvals ----------
create or replace function public.request_approval(p_actor uuid, p_doc uuid, p_approver uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_tx uuid;
begin
  perform public.assert_actor_permission(p_actor, 'documents.update_status');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is closed.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'Receive the transfer first.'; end if;
  if d.status = 'For Approval' then raise exception 'An approval is already pending for this document.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  if p_approver = p_actor then raise exception 'You cannot approve a document you submitted. Choose another approver.'; end if;
  if not (public.is_active_user(p_approver) and public.in_department(p_approver, d.current_department_id)
          and public.has_permission(p_approver, 'documents.approve')) then
    raise exception 'The approver must be an active member of this department who is allowed to approve documents.';
  end if;
  update public.documents set status = 'For Approval', stage_started_at = clock_timestamp() where id = p_doc;
  v_tx := public._log_tx(p_doc, 'approval_requested', null, d.current_department_id, null, p_approver, d.status, 'For Approval', p_actor, p_remarks);
  insert into public.document_approvals (document_id, transaction_id, requested_by, approver_id, department_id, remarks)
    values (p_doc, v_tx, p_actor, p_approver, d.current_department_id, nullif(btrim(p_remarks), ''));
  perform public._notify(p_approver, 'approval_requested', 'A document needs your approval', d.tracking_number || ' — ' || d.title, p_doc);
  perform public._audit_doc(p_actor, 'document.approval_requested', p_doc, null, jsonb_build_object('approver_id', p_approver), null);
end $$;

create or replace function public.decide_approval(p_actor uuid, p_doc uuid, p_decision text, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; a public.document_approvals%rowtype; v_status text; v_action text; v_back uuid;
begin
  perform public.assert_actor_permission(p_actor, 'documents.approve');
  if p_decision not in ('approved', 'rejected', 'returned') then raise exception 'Invalid decision.'; end if;
  if p_decision <> 'approved' and nullif(btrim(p_remarks), '') is null then raise exception 'Give a reason for rejecting or returning the document.'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  select * into a from public.document_approvals where document_id = p_doc and decision = 'pending' order by requested_at desc limit 1 for update;
  if not found then raise exception 'There is no pending approval for this document.'; end if;
  if not public.is_super_admin(p_actor) and a.approver_id is distinct from p_actor then
    raise exception 'This approval was requested from someone else.' using errcode = '42501';
  end if;
  if p_actor = a.requested_by and not public.is_super_admin(p_actor) then raise exception 'You cannot decide an approval you requested.'; end if;

  v_status := case p_decision when 'approved' then 'Approved' when 'rejected' then 'Rejected' else 'Returned' end;
  v_action := p_decision;
  update public.document_approvals set decision = p_decision, decided_at = clock_timestamp(), remarks = coalesce(nullif(btrim(p_remarks), ''), remarks) where id = a.id;

  if p_decision = 'returned' and a.requested_by is not null and public.is_active_user(a.requested_by)
     and public.in_department(a.requested_by, d.current_department_id) and d.current_assignee_id is distinct from a.requested_by then
    v_back := a.requested_by;
    update public.document_assignments set unassigned_at = clock_timestamp() where document_id = p_doc and unassigned_at is null;
    insert into public.document_assignments (document_id, department_id, assigned_to, assigned_by, note)
      values (p_doc, d.current_department_id, v_back, p_actor, 'Returned after approval review');
    update public.documents set current_assignee_id = v_back, assigned_at = clock_timestamp() where id = p_doc;
  end if;

  update public.documents set status = v_status, stage_started_at = clock_timestamp(),
         completed_at = case when p_decision = 'rejected' then clock_timestamp() else completed_at end where id = p_doc;
  perform public._log_tx(p_doc, v_action, null, d.current_department_id, d.current_assignee_id, coalesce(v_back, d.current_assignee_id), d.status, v_status, p_actor, p_remarks);
  if p_decision = 'rejected' then perform public._close_custody(p_doc); end if;
  perform public._notify(a.requested_by, case p_decision when 'approved' then 'document_approved' when 'rejected' then 'document_rejected' else 'document_returned' end,
                         'Your document was ' || p_decision, d.tracking_number || ' — ' || d.title, p_doc);
  perform public._audit_doc(p_actor, 'document.' || p_decision, p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', v_status), null);
end $$;

create or replace function public.return_document(p_actor uuid, p_doc uuid, p_assign_to uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_now timestamptz := clock_timestamp();
begin
  perform public.assert_actor_permission(p_actor, 'documents.return');
  if nullif(btrim(p_remarks), '') is null then raise exception 'Explain what needs to be corrected.'; end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is closed.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'Receive the transfer first.'; end if;
  if d.status = 'For Approval' then raise exception 'Resolve the pending approval first.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  if p_assign_to is not null then
    if not (public.is_active_user(p_assign_to) and public.in_department(p_assign_to, d.current_department_id)) then
      raise exception 'The person must be an active member of this department.';
    end if;
    if p_assign_to is distinct from d.current_assignee_id then
      update public.document_assignments set unassigned_at = v_now where document_id = p_doc and unassigned_at is null;
      insert into public.document_assignments (document_id, department_id, assigned_to, assigned_by, note)
        values (p_doc, d.current_department_id, p_assign_to, p_actor, 'Returned for correction');
      update public.documents set current_assignee_id = p_assign_to, assigned_at = v_now where id = p_doc;
    end if;
  end if;
  update public.documents set status = 'Returned', stage_started_at = v_now where id = p_doc;
  perform public._log_tx(p_doc, 'returned', null, d.current_department_id, d.current_assignee_id, coalesce(p_assign_to, d.current_assignee_id), d.status, 'Returned', p_actor, p_remarks);
  perform public._notify(coalesce(p_assign_to, d.current_assignee_id), 'document_returned', 'A document was returned for correction', d.tracking_number || ' — ' || btrim(p_remarks), p_doc);
  perform public._audit_doc(p_actor, 'document.returned', p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', 'Returned'), jsonb_build_object('reason', p_remarks));
end $$;

-- ---------- closing a document: release / complete / archive ----------
create or replace function public._finish_document(p_actor uuid, p_doc uuid, p_perm text, p_status text, p_action text, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, p_perm);
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not d.is_active then raise exception 'This document is already closed.'; end if;
  if d.in_transit_to_department_id is not null then raise exception 'Receive the transfer first.'; end if;
  if d.status = 'For Approval' then raise exception 'Resolve the pending approval first.'; end if;
  if not public.can_act_on_document(p_actor, p_doc) then raise exception 'You are not responsible for this document at the moment.' using errcode = '42501'; end if;
  update public.documents set status = p_status, stage_started_at = clock_timestamp(), completed_at = clock_timestamp() where id = p_doc;
  perform public._close_custody(p_doc);
  perform public._log_tx(p_doc, p_action, null, d.current_department_id, d.current_assignee_id, null, d.status, p_status, p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.' || p_action, p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', p_status), null);
end $$;

create or replace function public.release_document(p_actor uuid, p_doc uuid, p_remarks text) returns void
language sql security definer set search_path = public as $$ select public._finish_document(p_actor, p_doc, 'documents.release', 'Released', 'released', p_remarks); $$;
create or replace function public.complete_document(p_actor uuid, p_doc uuid, p_remarks text) returns void
language sql security definer set search_path = public as $$ select public._finish_document(p_actor, p_doc, 'documents.complete', 'Completed', 'completed', p_remarks); $$;

create or replace function public.archive_document(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.archive');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.status not in ('Completed', 'Released', 'Rejected') then raise exception 'Only completed, released or rejected documents can be archived.'; end if;
  if not public.is_super_admin(p_actor) and not (public.in_department(p_actor, d.current_department_id) or public.has_permission(p_actor, 'documents.view_registry')) then
    raise exception 'You cannot archive this document.' using errcode = '42501';
  end if;
  update public.documents set status = 'Archived', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'archived', null, d.current_department_id, null, null, d.status, 'Archived', p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.archived', p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', 'Archived'), null);
end $$;

-- ---------- remarks, edits, public tracking ----------
create or replace function public.add_remark(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  if nullif(btrim(p_remarks), '') is null then raise exception 'Enter a remark.'; end if;
  if not (public.has_permission(p_actor, 'documents.update_status') or public.has_permission(p_actor, 'documents.edit')
          or public.has_permission(p_actor, 'documents.assign') or public.has_permission(p_actor, 'documents.approve')
          or public.has_permission(p_actor, 'documents.receive')) then
    raise exception 'You do not have permission to add remarks.' using errcode = '42501';
  end if;
  if not public.can_access_document(p_actor, p_doc) then raise exception 'You cannot access this document.' using errcode = '42501'; end if;
  select * into d from public.documents where id = p_doc for update;
  if d.status = 'Archived' then raise exception 'Archived documents cannot be changed.'; end if;
  update public.documents set remarks = btrim(p_remarks) where id = p_doc;
  perform public._log_tx(p_doc, 'remarks_added', null, d.current_department_id, null, null, d.status, d.status, p_actor, p_remarks);
end $$;

create or replace function public.update_document(
  p_actor uuid, p_doc uuid, p_title text, p_subject text, p_type_id uuid, p_reference text, p_sender text,
  p_recipient text, p_priority text, p_confidentiality text, p_description text
) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_old jsonb; v_new jsonb; v_changed text;
begin
  perform public.assert_actor_permission(p_actor, 'documents.edit');
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.status = 'Archived' then raise exception 'Archived documents cannot be edited.'; end if;
  if not public.is_super_admin(p_actor) and not (public.in_department(p_actor, d.current_department_id) or public.in_department(p_actor, d.originating_department_id)) then
    raise exception 'You cannot edit this document.' using errcode = '42501';
  end if;
  if p_type_id is not null and not exists (select 1 from public.document_types where id = p_type_id and (is_active or id = d.document_type_id)) then
    raise exception 'Choose an active document category.';
  end if;
  v_old := jsonb_build_object('title', d.title, 'subject', d.subject, 'document_type_id', d.document_type_id, 'reference_number', d.reference_number,
                              'sender', d.sender, 'recipient', d.recipient, 'priority', d.priority, 'confidentiality', d.confidentiality, 'description', d.description);
  v_new := jsonb_build_object('title', btrim(p_title), 'subject', nullif(btrim(p_subject), ''), 'document_type_id', p_type_id,
                              'reference_number', nullif(btrim(p_reference), ''), 'sender', nullif(btrim(p_sender), ''),
                              'recipient', nullif(btrim(p_recipient), ''), 'priority', p_priority, 'confidentiality', p_confidentiality,
                              'description', nullif(btrim(p_description), ''));
  if v_old = v_new then raise exception 'There are no changes to save.'; end if;
  update public.documents set title = btrim(p_title), subject = nullif(btrim(p_subject), ''), document_type_id = p_type_id,
         reference_number = nullif(btrim(p_reference), ''), sender = nullif(btrim(p_sender), ''), recipient = nullif(btrim(p_recipient), ''),
         priority = p_priority, confidentiality = p_confidentiality, description = nullif(btrim(p_description), '') where id = p_doc;
  select string_agg(k, ', ') into v_changed from jsonb_object_keys(v_new) as k where (v_new -> k) is distinct from (v_old -> k);
  perform public._log_tx(p_doc, 'edited', null, d.current_department_id, null, null, d.status, d.status, p_actor, 'Changed: ' || v_changed);
  perform public._audit_doc(p_actor, 'document.edited', p_doc, v_old, v_new, null);
end $$;

create or replace function public.set_public_tracking(p_actor uuid, p_doc uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'documents.edit');
  if not public.can_access_document(p_actor, p_doc) then raise exception 'You cannot access this document.' using errcode = '42501'; end if;
  select * into d from public.documents where id = p_doc for update;
  if p_enabled and d.confidentiality in ('Confidential', 'Restricted') then raise exception 'Confidential and restricted documents can never be publicly tracked.'; end if;
  update public.documents set public_tracking_enabled = p_enabled where id = p_doc;
  perform public._audit_doc(p_actor, 'document.public_tracking', p_doc, jsonb_build_object('enabled', d.public_tracking_enabled), jsonb_build_object('enabled', p_enabled), null);
end $$;

-- ---------- attachments ----------
create or replace function public.record_attachment(p_actor uuid, p_doc uuid, p_path text, p_name text, p_mime text, p_size bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_id uuid; v_tx uuid;
begin
  perform public.assert_actor_permission(p_actor, 'attachments.upload');
  if p_path not like (p_doc::text || '/%') then raise exception 'Invalid attachment path.'; end if;
  if p_size <= 0 or p_size > 10485760 then raise exception 'Files must be 10 MB or smaller.'; end if;
  if p_mime not in ('application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','image/webp') then
    raise exception 'That file type is not allowed.';
  end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.status = 'Archived' then raise exception 'Archived documents cannot be changed.'; end if;
  if not public.can_access_document(p_actor, p_doc) or not (public.is_super_admin(p_actor) or d.created_by = p_actor or d.current_assignee_id = p_actor
        or public.in_department(p_actor, d.current_department_id) or public.in_department(p_actor, d.originating_department_id)) then
    raise exception 'You cannot attach files to this document.' using errcode = '42501';
  end if;
  v_tx := public._log_tx(p_doc, 'attachment_added', null, d.current_department_id, null, null, d.status, d.status, p_actor, 'Attached: ' || p_name);
  insert into public.document_attachments (document_id, transaction_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
    values (p_doc, v_tx, p_path, left(btrim(p_name), 200), p_mime, p_size, p_actor) returning id into v_id;
  perform public._audit_doc(p_actor, 'attachment.uploaded', p_doc, null, jsonb_build_object('file', p_name, 'size', p_size, 'type', p_mime), null);
  return v_id;
end $$;

create or replace function public.delete_attachment(p_actor uuid, p_attachment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a public.document_attachments%rowtype; d public.documents%rowtype;
begin
  perform public.assert_actor_permission(p_actor, 'attachments.delete');
  select * into a from public.document_attachments where id = p_attachment and deleted_at is null for update;
  if not found then raise exception 'Attachment not found.'; end if;
  select * into d from public.documents where id = a.document_id;
  if d.status = 'Archived' then raise exception 'Archived documents cannot be changed.'; end if;
  if not public.can_access_document(p_actor, d.id) or not (public.is_super_admin(p_actor) or a.uploaded_by = p_actor
        or public.in_department(p_actor, d.current_department_id)) then
    raise exception 'You cannot remove this attachment.' using errcode = '42501';
  end if;
  update public.document_attachments set deleted_at = clock_timestamp(), deleted_by = p_actor where id = p_attachment;
  perform public._log_tx(d.id, 'attachment_removed', null, d.current_department_id, null, null, d.status, d.status, p_actor, 'Removed: ' || a.file_name);
  perform public._audit_doc(p_actor, 'attachment.deleted', d.id, jsonb_build_object('file', a.file_name), null, null);
end $$;

-- ---------- QR scans (Phase 4) ----------
create or replace function public.record_qr_scan(p_actor uuid, p_doc uuid, p_source text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_no text; v_dept uuid; v_id uuid;
begin
  select tracking_number into v_no from public.documents where id = p_doc;
  if not found then raise exception 'Document not found.'; end if;
  if p_actor is not null then
    select ud.department_id into v_dept from public.user_departments ud where ud.user_id = p_actor order by ud.is_primary desc, ud.created_at limit 1;
  end if;
  insert into public.document_scan_logs (document_id, tracking_number, user_id, department_id, source)
    values (p_doc, v_no, p_actor, v_dept, case when p_source in ('camera','link','manual') then p_source else 'unknown' end)
    returning id into v_id;
  perform public.write_audit(p_actor, 'qr.scanned', 'qr', p_doc::text, null, null,
          jsonb_build_object('tracking_number', v_no, 'source', p_source), null, v_dept);
  return v_id;
end $$;

-- ---------- privileges ----------
do $$
declare f text;
begin
  foreach f in array array[
    'can_act_on_document(uuid, uuid)', '_log_tx(uuid, text, uuid, uuid, uuid, uuid, text, text, uuid, text)',
    '_audit_doc(uuid, text, uuid, jsonb, jsonb, jsonb)', '_notify(uuid, text, text, text, uuid, text)',
    '_notify_dept(uuid, text, text, text, uuid, uuid)', '_close_custody(uuid)', '_require_acceptance()',
    '_finish_document(uuid, uuid, text, text, text, text)', 'can_see_user_name(uuid, uuid)',
    'register_document(uuid, text, text, uuid, text, text, text, text, uuid, timestamptz, text, text, text, text, uuid)',
    'forward_document(uuid, uuid, uuid, text)', 'receive_document(uuid, uuid, uuid, text)', 'reject_transfer(uuid, uuid, text)',
    'assign_document(uuid, uuid, uuid, text)', 'change_document_status(uuid, uuid, text, text)',
    'request_approval(uuid, uuid, uuid, text)', 'decide_approval(uuid, uuid, text, text)', 'return_document(uuid, uuid, uuid, text)',
    'release_document(uuid, uuid, text)', 'complete_document(uuid, uuid, text)', 'archive_document(uuid, uuid, text)',
    'add_remark(uuid, uuid, text)',
    'update_document(uuid, uuid, text, text, uuid, text, text, text, text, text, text)',
    'set_public_tracking(uuid, uuid, boolean)', 'record_attachment(uuid, uuid, text, text, text, bigint)',
    'delete_attachment(uuid, uuid)', 'record_qr_scan(uuid, uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
-- the directory view calls can_see_user_name as its owner, so end users do not need EXECUTE on it
