-- Migration 15 (additive): a paper that is at the Provincial Government can be passed on to ANOTHER
-- Provincial department. The paper stays "with the Provincial Government": the original date forwarded and the
-- waiting-time clock are not reset; only the current office changes and the move is written to the timeline + audit trail.
create or replace function public.move_within_province(p_actor uuid, p_doc uuid, p_office text, p_contact text, p_remarks text) returns void
language plpgsql security definer set search_path = public as $$
declare d public.documents%rowtype; v_office text := nullif(btrim(p_office), '');
begin
  d := public._trail_guard(p_actor, p_doc);
  if d.date_forwarded is null or d.date_returned is not null or not d.is_active or d.deleted_at is not null or d.status = 'DONE' then
    raise exception 'The paper can be passed on only while it is with the Provincial Government.';
  end if;
  if v_office is null then raise exception 'Choose the Provincial department it was passed on to.'; end if;
  if lower(btrim(coalesce(d.recipient, ''))) = lower(v_office) then raise exception 'The paper is already with that department.'; end if;
  update public.documents set recipient = v_office, provincial_contact = nullif(btrim(p_contact), '') where id = p_doc;
  perform public._log_tx(p_doc, 'remarks_added', null, null, null, null, d.status, d.status, p_actor,
    'Passed on within the Provincial Government: from ' || coalesce(nullif(btrim(d.recipient), ''), '(not recorded)') || ' to ' || v_office
    || coalesce(' (attention: ' || nullif(btrim(p_contact), '') || ')', '') || coalesce('. ' || nullif(btrim(p_remarks), ''), ''));
  perform public._audit_doc(p_actor, 'document.moved_within_province', p_doc, jsonb_build_object('office', d.recipient),
    jsonb_build_object('office', v_office), null);
end $$;

revoke all on function public.move_within_province(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.move_within_province(uuid, uuid, text, text, text) to service_role;
notify pgrst, 'reload schema';
