-- Migration 14 (additive): recording a problem on a paper that is at the Provincial Government
-- automatically returns the paper to the hospital. The problem stays Open until it is resolved,
-- and the paper can be forwarded again afterwards. Same signature as before; only the body changes.
create or replace function public.log_issue(p_actor uuid, p_doc uuid, p_type text, p_description text, p_follow_up date) returns uuid
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_id uuid; v_ret date;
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

  -- automatic return: only when the paper is currently with the Provincial Government
  if d.date_forwarded is not null and d.date_returned is null and d.is_active and d.deleted_at is null and d.status <> 'DONE' then
    v_ret := greatest(public._today_org(), d.date_forwarded);
    update public.documents set date_returned = v_ret, status = 'Returned', stage_started_at = clock_timestamp() where id = p_doc;
    perform public._log_tx(p_doc, 'returned', null, null, null, null, d.status, 'Returned', p_actor,
      'Returned to the hospital automatically on ' || v_ret::text || ' because a problem was recorded (' || p_type || ')');
    perform public._audit_doc(p_actor, 'document.returned_from_province', p_doc, jsonb_build_object('status', d.status),
      jsonb_build_object('status', 'Returned', 'date_returned', v_ret, 'automatic', true, 'reason', 'problem recorded'), null);
  end if;
  return v_id;
end $$;

revoke all on function public.log_issue(uuid, uuid, text, text, date) from public, anon, authenticated;
grant execute on function public.log_issue(uuid, uuid, text, text, date) to service_role;
notify pgrst, 'reload schema';
