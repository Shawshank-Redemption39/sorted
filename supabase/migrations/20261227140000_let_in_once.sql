-- Being let in is for the first time only.
--
-- Someone already in the home comes straight back with the house code and their name, on any phone
-- (asked for by Big Caps, 27 Dec, until there are passwords). A new name still waits for the admin,
-- and so does someone who left or was removed.
--
-- This means the code and a name are enough to open a home as that person. The waiting rows of
-- 20261225140000 (members.return_of) are no longer made; the column and its answers in
-- approve_member and remove_member stay for when signing in gets a password.

create or replace function public.request_join(p_code text, p_username text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := private.normalize_house_code(p_code);
  v_home public.households;
  v_member public.members;
  v_mine public.members;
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

  -- Someone in the home. A phone that is already in stays who it is, whatever name it types;
  -- any other phone is added to the person it named.
  select * into v_mine from public.members
  where household_id = v_home.id and status = 'active' and v_uid = any (auth_user_ids)
  order by (id = v_member.id) desc limit 1;
  if v_mine.id is null then
    update public.members set auth_user_ids = array_append(auth_user_ids, v_uid) where id = v_member.id;
    v_mine := v_member;
  end if;
  return jsonb_build_object('status', 'signed_in', 'household_id', v_home.id, 'household_name', v_home.name, 'member_id', v_mine.id);
end;
$$;

-- Phones waiting to come back as someone in the home: they are in now.
update public.members m
set auth_user_ids = array(select distinct u from unnest(m.auth_user_ids || w.uids) u)
from (select r.return_of, array_agg(u) as uids from public.members r, unnest(r.auth_user_ids) u where r.return_of is not null group by r.return_of) w
where m.id = w.return_of and m.status = 'active';
delete from public.members where return_of is not null;
