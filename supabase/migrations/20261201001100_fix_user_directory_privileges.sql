-- Fixes: "permission denied for function can_see_user_name" (Aging reports, and any screen that lists people's names).
-- Cause: public.user_directory called can_see_user_name(auth.uid(), id), a function that was deliberately made EXECUTE-able
--        by service_role only. Depending on how the view is evaluated that check is made against the signed-in user, and fails.
-- Fix:   a tiny wrapper that can ONLY ask about the caller (auth.uid()), so granting EXECUTE on it to signed-in users
--        cannot be used to probe what some other person is allowed to see. can_see_user_name itself stays locked down.
-- Safe to run more than once. No data is changed; no tables are touched.

create or replace function public.can_i_see_user_name(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_see_user_name(auth.uid(), target);
$$;
revoke all on function public.can_i_see_user_name(uuid) from public, anon;
grant execute on function public.can_i_see_user_name(uuid) to authenticated, service_role;

-- same columns, same meaning as before; only the function it calls changes
create or replace view public.user_directory as
  select p.id, p.full_name, p.position_title
  from public.profiles p
  where public.can_i_see_user_name(p.id);
revoke all on public.user_directory from anon, public;
grant select on public.user_directory to authenticated, service_role;

notify pgrst, 'reload schema';
