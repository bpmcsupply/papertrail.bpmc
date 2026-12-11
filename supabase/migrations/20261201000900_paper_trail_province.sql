-- =====================================================================
-- Migration 9: Paper Trail for documents forwarded to the Provincial Government
--
-- ADDITIVE ONLY. Nothing is dropped, renamed or rewritten; existing documents, statuses,
-- transactions and the earlier internal-routing functions are left exactly as they are.
-- Reused as-is:  title, description, reference_number, recipient (= receiving Provincial
-- Government office), status, remarks, date_received, document_transactions, attachments, QR.
-- Added:         date_forwarded, date_returned, provincial_contact (all nullable),
--                document_issues (problems / follow-ups), view paper_trail_v, and the
--                functions below (service-role only, same actor pattern as migrations 6-7).
-- =====================================================================

-- ---------- 1. new nullable columns on documents ----------
alter table public.documents
  add column if not exists date_forwarded    date,
  add column if not exists date_returned     date,
  add column if not exists provincial_contact text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'documents_return_after_forward') then
    alter table public.documents add constraint documents_return_after_forward
      check (date_returned is null or (date_forwarded is not null and date_returned >= date_forwarded));
  end if;
end $$;

create index if not exists documents_forwarded_idx on public.documents (date_forwarded) where date_forwarded is not null;
create index if not exists documents_office_idx    on public.documents (lower(btrim(recipient)));

-- ---------- 2. problems / follow-ups ----------
create table if not exists public.document_issues (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references public.documents(id) on delete restrict,
  issue_type    text not null check (issue_type in ('Delay', 'Missing document', 'Incomplete or needs correction', 'Cannot be located', 'Other')),
  description   text not null check (length(btrim(description)) > 0),
  follow_up_date date,
  status        text not null default 'Open' check (status in ('Open', 'Resolved')),
  resolution    text,
  created_by    uuid not null references public.profiles(id) on delete restrict,
  created_at    timestamptz not null default now(),
  resolved_by   uuid references public.profiles(id) on delete restrict,
  resolved_at   timestamptz,
  constraint document_issues_resolved_consistent check ((status = 'Open' and resolved_at is null) or (status = 'Resolved' and resolved_at is not null))
);
create index if not exists document_issues_doc_idx  on public.document_issues (document_id);
create index if not exists document_issues_open_idx on public.document_issues (follow_up_date) where status = 'Open';

alter table public.document_issues enable row level security;
revoke all on public.document_issues from anon;
revoke insert, update, delete, truncate on public.document_issues from authenticated;   -- written only by the functions below
drop policy if exists issues_select on public.document_issues;
create policy issues_select on public.document_issues for select to authenticated
  using (public.can_access_document(auth.uid(), document_id));

-- problems are resolved, never deleted
drop trigger if exists document_issues_no_delete on public.document_issues;
create trigger document_issues_no_delete before delete on public.document_issues
  for each row execute function public.prevent_modification();
drop trigger if exists document_issues_no_truncate on public.document_issues;
create trigger document_issues_no_truncate before truncate on public.document_issues
  for each statement execute function public.prevent_modification();

-- ---------- 3. helpers ----------
create or replace function public._org_tz() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from public.system_settings where key = 'org.timezone'), 'UTC');
$$;

create or replace function public._today_org() returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone public._org_tz())::date;
$$;

-- who may update the paper trail: anyone who can SEE the document and holds a record-keeping permission.
-- There is deliberately no assignment / approval / "responsible employee" check here.
create or replace function public._trail_guard(p_actor uuid, p_doc uuid) returns public.documents
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  if p_actor is null or not public.is_active_user(p_actor) then
    raise exception 'Your session is not valid.' using errcode = '42501';
  end if;
  if not (public.has_permission(p_actor, 'documents.register') or public.has_permission(p_actor, 'documents.edit')
          or public.has_permission(p_actor, 'documents.forward') or public.has_permission(p_actor, 'documents.update_status')) then
    raise exception 'You do not have permission to update the paper trail.' using errcode = '42501';
  end if;
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if not public.can_access_document(p_actor, p_doc) then raise exception 'You cannot access this document.' using errcode = '42501'; end if;
  if d.status = 'Archived' then raise exception 'Archived documents cannot be changed.'; end if;
  return d;
end $$;

-- ---------- 4. record a document and (optionally) forward it in one step ----------
-- Reuses register_document (tracking number, QR code, first aging row, audit) unchanged.
create or replace function public.register_provincial_document(
  p_actor uuid, p_title text, p_reference text, p_description text, p_type_id uuid, p_origin uuid,
  p_date_received timestamptz, p_priority text, p_confidentiality text, p_office text, p_contact text,
  p_date_forwarded date, p_remarks text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; v_id uuid; v_today date; v_recv date; v_office text := nullif(btrim(p_office), '');
begin
  perform public.assert_actor_permission(p_actor, 'documents.register');
  v_today := public._today_org();
  if p_date_forwarded is not null then
    if v_office is null then raise exception 'Enter the Provincial Government office the document is forwarded to.'; end if;
    if p_date_forwarded > v_today + 1 then raise exception 'The date forwarded cannot be in the future.'; end if;
    if p_date_forwarded < ((coalesce(p_date_received, now())) at time zone public._org_tz())::date then
      raise exception 'The date forwarded cannot be before the date the document was received.';
    end if;
  end if;

  v := public.register_document(p_actor, p_title, null, p_type_id, p_reference, 'outgoing', null, v_office, p_origin,
                                p_date_received, p_priority, p_confidentiality, p_description, p_remarks, null);
  v_id := (v ->> 'id')::uuid;
  update public.documents set provincial_contact = nullif(btrim(p_contact), '') where id = v_id;

  if p_date_forwarded is not null then
    update public.documents set date_forwarded = p_date_forwarded, status = 'Forwarded', stage_started_at = clock_timestamp() where id = v_id;
    perform public._log_tx(v_id, 'forwarded', null, null, null, null, 'Registered', 'Forwarded', p_actor,
      'Forwarded to ' || v_office || coalesce(' (attention: ' || nullif(btrim(p_contact), '') || ')', '') || ' on ' || p_date_forwarded::text);
    perform public._audit_doc(p_actor, 'document.forwarded_to_province', v_id, null,
      jsonb_build_object('office', v_office, 'date_forwarded', p_date_forwarded), null);
  end if;
  return v;
end $$;

-- ---------- 5. forward (or re-forward after a return) ----------
create or replace function public.forward_to_province(p_actor uuid, p_doc uuid, p_office text, p_contact text, p_date_forwarded date, p_remarks text)
returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_office text := nullif(btrim(p_office), ''); v_today date;
begin
  d := public._trail_guard(p_actor, p_doc);
  v_today := public._today_org();
  if d.status in ('Completed', 'Released', 'Rejected') then raise exception 'This document is closed.'; end if;
  if d.date_forwarded is not null and d.date_returned is null then
    raise exception 'This document is already with the Provincial Government. Record its return first, or edit its details.';
  end if;
  if v_office is null then raise exception 'Enter the Provincial Government office the document is forwarded to.'; end if;
  if p_date_forwarded is null then raise exception 'Enter the date forwarded.'; end if;
  if p_date_forwarded > v_today + 1 then raise exception 'The date forwarded cannot be in the future.'; end if;
  if p_date_forwarded < (d.date_received at time zone public._org_tz())::date then raise exception 'The date forwarded cannot be before the date received.'; end if;

  update public.documents set recipient = v_office, provincial_contact = nullif(btrim(p_contact), ''),
         date_forwarded = p_date_forwarded, date_returned = null, status = 'Forwarded', stage_started_at = clock_timestamp()
  where id = p_doc;
  perform public._log_tx(p_doc, 'forwarded', null, null, null, null, d.status, 'Forwarded', p_actor,
    'Forwarded to ' || v_office || coalesce(' (attention: ' || nullif(btrim(p_contact), '') || ')', '') || ' on ' || p_date_forwarded::text
    || coalesce('. ' || nullif(btrim(p_remarks), ''), ''));
  perform public._audit_doc(p_actor, 'document.forwarded_to_province', p_doc,
    jsonb_build_object('status', d.status, 'office', d.recipient, 'date_forwarded', d.date_forwarded),
    jsonb_build_object('status', 'Forwarded', 'office', v_office, 'date_forwarded', p_date_forwarded), null);
end $$;

-- ---------- 6. the finished / processed document came back ----------
create or replace function public.mark_returned(p_actor uuid, p_doc uuid, p_date_returned date, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_today date;
begin
  d := public._trail_guard(p_actor, p_doc);
  v_today := public._today_org();
  if d.date_forwarded is null then raise exception 'This document has not been forwarded yet.'; end if;
  if d.date_returned is not null then raise exception 'This document is already recorded as returned.'; end if;
  if p_date_returned is null then raise exception 'Enter the date the document was returned.'; end if;
  if p_date_returned > v_today + 1 then raise exception 'The date returned cannot be in the future.'; end if;
  if p_date_returned < d.date_forwarded then raise exception 'The date returned cannot be before the date forwarded.'; end if;

  update public.documents set date_returned = p_date_returned, status = 'Returned', stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'returned', null, null, null, null, d.status, 'Returned', p_actor,
    'Returned to the hospital on ' || p_date_returned::text || ' (' || (p_date_returned - d.date_forwarded)::text || ' days after forwarding)'
    || coalesce('. ' || nullif(btrim(p_remarks), ''), ''));
  perform public._audit_doc(p_actor, 'document.returned_from_province', p_doc, jsonb_build_object('status', d.status),
    jsonb_build_object('status', 'Returned', 'date_returned', p_date_returned), null);
end $$;

-- ---------- 7. progress note while it is at the Provincial Government ----------
create or replace function public.update_trail_status(p_actor uuid, p_doc uuid, p_status text, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  d := public._trail_guard(p_actor, p_doc);
  if p_status not in ('Under Review', 'Pending') then raise exception 'Choose "Being processed" or "Waiting / follow-up needed".'; end if;
  if d.date_forwarded is null or d.date_returned is not null then
    raise exception 'The status can be updated while the document is with the Provincial Government.';
  end if;
  if d.status = p_status then raise exception 'The document already has that status.'; end if;
  update public.documents set status = p_status, stage_started_at = clock_timestamp() where id = p_doc;
  perform public._log_tx(p_doc, 'status_changed', null, null, null, null, d.status, p_status, p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.status_changed', p_doc, jsonb_build_object('status', d.status), jsonb_build_object('status', p_status), null);
end $$;

-- ---------- 8. close (filed) ----------
create or replace function public.close_trail_document(p_actor uuid, p_doc uuid, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype;
begin
  d := public._trail_guard(p_actor, p_doc);
  if d.status <> 'Returned' then raise exception 'Only a document that has been returned by the Provincial Government can be closed.'; end if;
  if exists (select 1 from public.document_issues i where i.document_id = p_doc and i.status = 'Open') then
    raise exception 'Resolve the open problems before closing this document.';
  end if;
  update public.documents set status = 'Completed', completed_at = clock_timestamp(), stage_started_at = clock_timestamp() where id = p_doc;
  perform public._close_custody(p_doc);
  perform public._log_tx(p_doc, 'completed', null, null, null, null, 'Returned', 'Completed', p_actor, p_remarks);
  perform public._audit_doc(p_actor, 'document.completed', p_doc, jsonb_build_object('status', 'Returned'), jsonb_build_object('status', 'Completed'), null);
end $$;

-- ---------- 9. problems and follow-ups ----------
create or replace function public.log_issue(p_actor uuid, p_doc uuid, p_type text, p_description text, p_follow_up date) returns uuid
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_id uuid;
begin
  d := public._trail_guard(p_actor, p_doc);
  if nullif(btrim(p_description), '') is null then raise exception 'Describe the problem.'; end if;
  if p_follow_up is not null and p_follow_up < public._today_org() then raise exception 'The follow-up date cannot be in the past.'; end if;
  insert into public.document_issues (document_id, issue_type, description, follow_up_date, created_by)
    values (p_doc, p_type, btrim(p_description), p_follow_up, p_actor) returning id into v_id;
  update public.documents set remarks = left(p_type || ': ' || btrim(p_description), 1000) where id = p_doc;
  perform public._log_tx(p_doc, 'remarks_added', null, null, null, null, d.status, d.status, p_actor,
    'Problem recorded (' || p_type || '): ' || btrim(p_description) || coalesce(' — follow up by ' || p_follow_up::text, ''));
  perform public._audit_doc(p_actor, 'document.issue_logged', p_doc, null,
    jsonb_build_object('type', p_type, 'follow_up_date', p_follow_up), null);
  return v_id;
end $$;

create or replace function public.resolve_issue(p_actor uuid, p_issue uuid, p_resolution text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.document_issues%rowtype; d public.documents%rowtype;
begin
  select * into i from public.document_issues where id = p_issue for update;
  if not found then raise exception 'Problem not found.'; end if;
  d := public._trail_guard(p_actor, i.document_id);
  if i.status = 'Resolved' then raise exception 'This problem is already resolved.'; end if;
  if nullif(btrim(p_resolution), '') is null then raise exception 'Say how the problem was resolved.'; end if;
  update public.document_issues set status = 'Resolved', resolution = btrim(p_resolution), resolved_by = p_actor, resolved_at = clock_timestamp() where id = p_issue;
  perform public._log_tx(i.document_id, 'remarks_added', null, null, null, null, d.status, d.status, p_actor,
    'Problem resolved (' || i.issue_type || '): ' || btrim(p_resolution));
  perform public._audit_doc(p_actor, 'document.issue_resolved', i.document_id, null, jsonb_build_object('issue_id', p_issue), null);
end $$;

-- ---------- 10. correct the details ----------
create or replace function public.update_trail_details(
  p_actor uuid, p_doc uuid, p_title text, p_reference text, p_description text, p_type_id uuid, p_office text, p_contact text,
  p_date_forwarded date, p_date_returned date, p_priority text, p_confidentiality text
) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_old jsonb; v_new jsonb; v_changed text; v_status text; v_today date;
begin
  d := public._trail_guard(p_actor, p_doc);
  v_today := public._today_org();
  if nullif(btrim(p_title), '') is null then raise exception 'Enter the document title.'; end if;
  if p_date_returned is not null and p_date_forwarded is null then raise exception 'A document cannot be returned before it was forwarded.'; end if;
  if p_date_forwarded is not null and p_date_forwarded > v_today + 1 then raise exception 'The date forwarded cannot be in the future.'; end if;
  if p_date_forwarded is not null and p_date_forwarded < (d.date_received at time zone public._org_tz())::date then raise exception 'The date forwarded cannot be before the date received.'; end if;
  if p_date_returned is not null and p_date_returned < p_date_forwarded then raise exception 'The date returned cannot be before the date forwarded.'; end if;
  if p_date_returned is not null and p_date_returned > v_today + 1 then raise exception 'The date returned cannot be in the future.'; end if;
  if p_date_forwarded is not null and nullif(btrim(p_office), '') is null then raise exception 'Enter the Provincial Government office.'; end if;
  if p_type_id is not null and not exists (select 1 from public.document_types where id = p_type_id and (is_active or id = d.document_type_id)) then
    raise exception 'Choose an active document category.';
  end if;

  v_status := d.status;   -- keep the status coherent with the dates
  if p_date_forwarded is not null and d.date_forwarded is null and d.status in ('Registered', 'Received') then v_status := 'Forwarded'; end if;
  if p_date_returned is not null and d.date_returned is null and d.status in ('Forwarded', 'Under Review', 'Pending') then v_status := 'Returned'; end if;
  if p_date_returned is null and d.date_returned is not null and d.status = 'Returned' then v_status := 'Forwarded'; end if;

  v_old := jsonb_build_object('title', d.title, 'reference_number', d.reference_number, 'description', d.description, 'document_type_id', d.document_type_id,
    'office', d.recipient, 'contact', d.provincial_contact, 'date_forwarded', d.date_forwarded, 'date_returned', d.date_returned,
    'priority', d.priority, 'confidentiality', d.confidentiality, 'status', d.status);
  v_new := jsonb_build_object('title', btrim(p_title), 'reference_number', nullif(btrim(p_reference), ''), 'description', nullif(btrim(p_description), ''),
    'document_type_id', p_type_id, 'office', nullif(btrim(p_office), ''), 'contact', nullif(btrim(p_contact), ''), 'date_forwarded', p_date_forwarded,
    'date_returned', p_date_returned, 'priority', p_priority, 'confidentiality', p_confidentiality, 'status', v_status);
  if v_old = v_new then raise exception 'There are no changes to save.'; end if;

  update public.documents set title = btrim(p_title), reference_number = nullif(btrim(p_reference), ''), description = nullif(btrim(p_description), ''),
         document_type_id = p_type_id, recipient = nullif(btrim(p_office), ''), provincial_contact = nullif(btrim(p_contact), ''),
         date_forwarded = p_date_forwarded, date_returned = p_date_returned, priority = p_priority, confidentiality = p_confidentiality, status = v_status
  where id = p_doc;
  select string_agg(k, ', ') into v_changed from jsonb_object_keys(v_new) as k where (v_new -> k) is distinct from (v_old -> k);
  perform public._log_tx(p_doc, 'edited', null, null, null, null, d.status, v_status, p_actor, 'Changed: ' || v_changed);
  perform public._audit_doc(p_actor, 'document.edited', p_doc, v_old, v_new, null);
end $$;

-- ---------- 11. one view for the dashboard, lists and report (RLS still applies: security_invoker) ----------
create or replace view public.paper_trail_v with (security_invoker = true) as
select d.id, d.tracking_number, d.title, d.reference_number, d.description, d.document_type_id,
       d.recipient as province_office, d.provincial_contact, d.status, d.priority, d.confidentiality, d.direction,
       d.date_received, d.date_forwarded, d.date_returned, d.remarks, d.is_active,
       d.current_department_id, d.originating_department_id, d.created_by, d.created_at, d.last_action, d.last_action_at,
       d.public_tracking_enabled,
       case when d.date_forwarded is not null and d.date_returned is null then public._today_org() - d.date_forwarded end as days_outstanding,
       case when d.date_forwarded is not null and d.date_returned is not null then d.date_returned - d.date_forwarded end as turnaround_days,
       (select count(*) from public.document_issues i where i.document_id = d.id and i.status = 'Open')::integer as open_issues,
       (select min(i.follow_up_date) from public.document_issues i where i.document_id = d.id and i.status = 'Open') as next_follow_up
from public.documents d;

-- ---------- 12. privileges ----------
do $$
declare f text;
begin
  foreach f in array array[
    '_trail_guard(uuid, uuid)',
    'register_provincial_document(uuid, text, text, text, uuid, uuid, timestamptz, text, text, text, text, date, text)',
    'forward_to_province(uuid, uuid, text, text, date, text)', 'mark_returned(uuid, uuid, date, text)',
    'update_trail_status(uuid, uuid, text, text)', 'close_trail_document(uuid, uuid, text)',
    'log_issue(uuid, uuid, text, text, date)', 'resolve_issue(uuid, uuid, text)',
    'update_trail_details(uuid, uuid, text, text, text, uuid, text, text, date, date, text, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['_org_tz()', '_today_org()'] loop      -- read by the invoker view
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

revoke all on public.paper_trail_v from anon, public;
grant select on public.paper_trail_v to authenticated, service_role;

notify pgrst, 'reload schema';
