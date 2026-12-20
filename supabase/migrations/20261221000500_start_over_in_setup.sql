-- Going back from the first setup screen starts over: the person leaves, and a home still in setup
-- with nobody left in it is deleted, so it doesn't linger as an empty home.

create or replace function public.leave_home(p_household uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_me uuid := private.my_member_id(p_household);
  v_role text;
  v_others int;
  v_admins int;
begin
  if v_me is null then
    raise exception 'You are not in this home' using errcode = 'insufficient_privilege';
  end if;
  select role into v_role from public.members where id = v_me for update;
  select count(*) filter (where id <> v_me), count(*) filter (where id <> v_me and role = 'admin')
    into v_others, v_admins
    from public.members where household_id = p_household and status = 'active';
  if v_role = 'admin' and v_others > 0 and v_admins = 0 then
    raise exception 'Make someone else an admin before you leave' using errcode = 'check_violation';
  end if;
  if v_others = 0 and (select setup_step from public.households where id = p_household) < 3 then
    delete from public.households where id = p_household;
    return;
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = v_me;
end;
$$;
