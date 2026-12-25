-- A known name on a new phone waits to be let in.
--
-- Before, a house code and the name of someone in the home opened the home at once, as that person,
-- on any phone. Now that phone waits, like a new person does, until someone at home taps "Let in":
-- anyone in the home, or the person themselves on a phone still signed in. Phones already signed in
-- stay signed in. A home with one person in it has nobody to ask, so there it works as before, until
-- sign-in by phone number comes.
--
-- The wait is its own row in members, status 'waiting', with return_of naming whose phone it says it
-- is. Letting it in adds the phone to that person and deletes the row, so nobody is in the home twice.

alter table public.members add column return_of uuid references public.members (id) on delete cascade;
comment on column public.members.return_of is 'Only on a waiting row: a new phone that says it belongs to this member. Gone once answered.';
alter table public.members add constraint members_return_only_waits check (return_of is null or (status = 'waiting' and role = 'member'));
drop index public.members_username_per_home;
create unique index members_username_per_home on public.members (household_id, lower(regexp_replace(trim(username), '\s+', ' ', 'g'))) where return_of is null;
create index members_return_of on public.members (return_of) where return_of is not null;

-- A second phone that typed a waiting person's name was let in along with them. Only the first one asked.
update public.members set auth_user_ids = auth_user_ids[1:1] where status = 'waiting' and cardinality(auth_user_ids) > 1;

create or replace function public.request_join(p_code text, p_username text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := private.normalize_house_code(p_code);
  v_home public.households;
  v_member public.members;
  v_mine public.members;
  v_ask uuid;
  v_key text;
begin
  if v_uid is null then
    raise exception 'Please open Sorted again to sign in' using errcode = 'insufficient_privilege';
  end if;
  v_key := 'device:' || v_uid::text;
  if private.too_many_wrong_codes(v_key) then
    return jsonb_build_object('status', 'too_many_tries');
  end if;
  if v_code is not null then
    select * into v_home from public.households where house_code = v_code;
  end if;
  if v_home.id is null then
    insert into private.join_attempts (key) values (v_key);
    return jsonb_build_object('status', 'wrong_code');
  end if;
  if p_username is null or length(trim(p_username)) < 2 or length(trim(p_username)) > 30 then
    return jsonb_build_object('status', 'bad_username');
  end if;

  select * into v_member from public.members
  where household_id = v_home.id and return_of is null
    and lower(regexp_replace(trim(username), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p_username), '\s+', ' ', 'g'))
  for update;

  if v_member.id is null then
    insert into public.members (household_id, username, auth_user_ids, role, status)
    values (v_home.id, regexp_replace(trim(p_username), '\s+', ' ', 'g'), array[v_uid], 'member', 'waiting')
    returning * into v_member;
    return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_member.id);
  end if;

  if v_member.status = 'removed' then
    update public.members set status = 'waiting', role = 'member', approved_by = null, approved_at = null, auth_user_ids = array[v_uid] where id = v_member.id;
    return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_member.id);
  end if;

  if v_member.status = 'waiting' then
    if v_uid = any (v_member.auth_user_ids) then
      return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_member.id);
    end if;
    -- Another phone is asking under this name. It must not be let in with that one.
    return jsonb_build_object('status', 'name_waiting');
  end if;

  -- Someone in the home. A phone that is already in stays who it is, whatever name it types.
  select * into v_mine from public.members
  where household_id = v_home.id and status = 'active' and v_uid = any (auth_user_ids)
  order by (id = v_member.id) desc limit 1;
  if v_mine.id is null and not exists (select 1 from public.members where household_id = v_home.id and status = 'active' and id <> v_member.id) then
    update public.members set auth_user_ids = array_append(auth_user_ids, v_uid) where id = v_member.id;
    v_mine := v_member;
  end if;
  if v_mine.id is not null then
    return jsonb_build_object('status', 'signed_in', 'household_id', v_home.id, 'household_name', v_home.name, 'member_id', v_mine.id);
  end if;

  select id into v_ask from public.members where return_of = v_member.id and v_uid = any (auth_user_ids);
  if v_ask is null then
    insert into public.members (household_id, username, auth_user_ids, role, status, return_of)
    values (v_home.id, v_member.username, array[v_uid], 'member', 'waiting', v_member.id)
    returning id into v_ask;
  end if;
  return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_ask, 'back', true);
end;
$$;

create or replace function public.approve_member(p_member_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_member public.members;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.return_of is not null then
    -- A known person's new phone: anyone in the home knows them, so anyone can let it in.
    if not private.is_member(v_member.household_id) then
      raise exception 'Only people in this home can let someone back in' using errcode = 'insufficient_privilege';
    end if;
    update public.members
    set auth_user_ids = array(select distinct u from unnest(auth_user_ids || v_member.auth_user_ids) u)
    where id = v_member.return_of and status = 'active';
    if not found then
      raise exception 'This person is no longer in the home' using errcode = 'check_violation';
    end if;
    delete from public.members where id = v_member.id;
    return;
  end if;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only the home''s admin can approve people' using errcode = 'insufficient_privilege';
  end if;
  if v_member.status <> 'waiting' then
    raise exception 'This person is not waiting for approval' using errcode = 'check_violation';
  end if;
  update public.members set status = 'active', approved_by = private.my_member_id(v_member.household_id), approved_at = now() where id = p_member_id;
end;
$$;

create or replace function public.remove_member(p_member_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member public.members;
  v_super uuid;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.return_of is not null then
    -- "No" to a phone that says it is someone in the home. The person stays as they are.
    if not private.is_member(v_member.household_id) then
      raise exception 'Only people in this home can do this' using errcode = 'insufficient_privilege';
    end if;
    delete from public.members where id = v_member.id;
    return;
  end if;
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

-- Someone who left, or was removed, has no phones waiting to come back as them.
create or replace function private.clear_returns_on_leaving()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'active' and old.status = 'active' then
    delete from public.members where return_of = new.id;
  end if;
  return new;
end;
$$;
create trigger members_clear_returns after update of status on public.members
  for each row execute function private.clear_returns_on_leaving();
