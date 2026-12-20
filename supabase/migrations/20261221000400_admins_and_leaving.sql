-- Profile and home: an admin can let people in, make them admin, or remove them, but never removes
-- another admin. Anyone can leave the home themselves; the only admin of a home with other people
-- in it makes someone else admin first, so a home always has an admin.

create or replace function public.remove_member(p_member_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_member public.members;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only the home''s admin can remove people' using errcode = 'insufficient_privilege';
  end if;
  if v_member.id = private.my_member_id(v_member.household_id) then
    raise exception 'To take yourself out, leave the home' using errcode = 'check_violation';
  end if;
  if v_member.role = 'admin' and v_member.status = 'active' then
    raise exception 'An admin can''t remove another admin' using errcode = 'check_violation';
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = p_member_id;
end;
$$;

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
  if v_role = 'admin' then
    select count(*) filter (where id <> v_me), count(*) filter (where id <> v_me and role = 'admin')
      into v_others, v_admins
      from public.members where household_id = p_household and status = 'active';
    if v_others > 0 and v_admins = 0 then
      raise exception 'Make someone else an admin before you leave' using errcode = 'check_violation';
    end if;
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = v_me;
end;
$$;

revoke execute on function public.leave_home(uuid) from public, anon;
grant execute on function public.leave_home(uuid) to authenticated, service_role;
