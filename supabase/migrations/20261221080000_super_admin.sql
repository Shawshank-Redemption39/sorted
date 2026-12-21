-- The super admin (21 Dec). The person who set up the home is its super admin: the earliest admin
-- still in it (so if they leave, the next earliest admin takes over). The super admin can remove
-- anyone, admins too. Other admins still remove plain members and decline joiners, as before.
-- Nobody removes the super admin; they can leave the home themselves.

create or replace function private.super_admin(p_household uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select m.id from public.members m
  where m.household_id = p_household and m.status = 'active'
  order by (m.role = 'admin') desc, m.created_at, m.id
  limit 1;
$$;

create or replace function public.remove_member(p_member_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member public.members;
  v_super uuid;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only the home''s admin can remove people' using errcode = 'insufficient_privilege';
  end if;
  if v_member.id = private.my_member_id(v_member.household_id) then
    raise exception 'To take yourself out, leave the home' using errcode = 'check_violation';
  end if;
  v_super := private.super_admin(v_member.household_id);
  if v_member.id = v_super then
    raise exception '% set up this home, so nobody can remove them', private.member_name(v_member.id) using errcode = 'check_violation';
  end if;
  if v_member.role = 'admin' and v_member.status = 'active' and private.my_member_id(v_member.household_id) is distinct from v_super then
    raise exception 'Only % can remove an admin', private.member_name(v_super) using errcode = 'insufficient_privilege';
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = p_member_id;
end;
$$;
revoke execute on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated, service_role;

-- One-off, asked for on 21 Dec: take Aryan out of the home whose house code has 3397 in it. Only runs
-- where that home exists (the live database), and only when exactly one Aryan is in it.
do $$
declare
  v_homes int;
  v_ids uuid[];
begin
  select count(*) into v_homes from public.households where house_code like '%3397%';
  if v_homes = 0 then return; end if;
  select array_agg(m.id) into v_ids
  from public.members m join public.households h on h.id = m.household_id
  where h.house_code like '%3397%' and m.status <> 'removed' and lower(trim(m.username)) like 'aryan%';
  if coalesce(cardinality(v_ids), 0) <> 1 then
    raise exception 'Expected one Aryan in the home with 3397 in its code, found %', coalesce(cardinality(v_ids), 0);
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = v_ids[1];
end;
$$;
