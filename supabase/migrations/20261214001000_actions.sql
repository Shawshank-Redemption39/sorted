-- Sorted: actions. The few writes that need checks the privacy rules alone
-- cannot express: joining a home, approving people and cooks, resetting the
-- code, and changing stock (which must update two tables together).
-- Each one checks who is asking before it does anything.

-- Wrong-code attempts, for the limit of 5 an hour per phone. Internal only.
create table private.join_attempts (
  key text not null,              -- the device session or the cook's phone number
  at timestamptz not null default now()
);
create index join_attempts_key_time on private.join_attempts (key, at desc);

create or replace function private.too_many_wrong_codes(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 5 from private.join_attempts
  where key = p_key and at > now() - interval '1 hour';
$$;

-- ---------- Creating a home ----------

create or replace function public.create_household(
  p_name text,
  p_username text,
  p_default_eaters int default 4,
  p_consent_version text default 'v1'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_home public.households;
  v_member public.members;
begin
  if v_uid is null then
    raise exception 'Please open Sorted again to sign in' using errcode = 'insufficient_privilege';
  end if;
  insert into public.households (name, default_eaters)
  values (trim(p_name), coalesce(p_default_eaters, 4))
  returning * into v_home;

  insert into public.members (household_id, username, auth_user_ids, role, status, approved_at, consent_at, consent_version)
  values (v_home.id, trim(p_username), array[v_uid], 'admin', 'active', now(), now(), p_consent_version)
  returning * into v_member;

  insert into public.taste_profile (household_id) values (v_home.id);

  return jsonb_build_object(
    'household_id', v_home.id,
    'name', v_home.name,
    'house_code', v_home.house_code,
    'member_id', v_member.id
  );
end;
$$;

-- ---------- Joining a home as family, or signing in again ----------
-- PoC rules, agreed for a handful of trusted homes:
--   * a new username makes a waiting member; nothing is visible until an admin approves
--   * an already approved username signs straight back in on this phone, with no approval
-- The proper app replaces this with phone login without changing the data.

create or replace function public.request_join(
  p_code text,
  p_username text,
  p_consent_version text default 'v1'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := private.normalize_house_code(p_code);
  v_home public.households;
  v_member public.members;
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
  where household_id = v_home.id
    and lower(regexp_replace(trim(username), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p_username), '\s+', ' ', 'g'))
  for update;

  if v_member.id is null then
    insert into public.members (household_id, username, auth_user_ids, role, status, consent_at, consent_version)
    values (v_home.id, regexp_replace(trim(p_username), '\s+', ' ', 'g'), array[v_uid], 'member', 'waiting', now(), p_consent_version)
    returning * into v_member;
    return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_member.id);
  end if;

  -- Remember this phone for the person.
  if not (v_uid = any (v_member.auth_user_ids)) then
    update public.members set auth_user_ids = array_append(auth_user_ids, v_uid) where id = v_member.id;
  end if;

  if v_member.status = 'active' then
    return jsonb_build_object('status', 'signed_in', 'household_id', v_home.id, 'household_name', v_home.name, 'member_id', v_member.id);
  elsif v_member.status = 'removed' then
    update public.members set status = 'waiting', role = 'member', approved_by = null, approved_at = null where id = v_member.id;
  end if;
  return jsonb_build_object('status', 'waiting', 'household_name', v_home.name, 'member_id', v_member.id);
end;
$$;

-- ---------- Admin actions on family members ----------

create or replace function public.approve_member(p_member_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member public.members;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only the home''s admin can approve people' using errcode = 'insufficient_privilege';
  end if;
  if v_member.status <> 'waiting' then
    raise exception 'This person is not waiting for approval' using errcode = 'check_violation';
  end if;
  update public.members
  set status = 'active', approved_by = private.my_member_id(v_member.household_id), approved_at = now()
  where id = p_member_id;
end;
$$;

create or replace function public.remove_member(p_member_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member public.members;
  v_admins int;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only the home''s admin can remove people' using errcode = 'insufficient_privilege';
  end if;
  if v_member.role = 'admin' and v_member.status = 'active' then
    select count(*) into v_admins from public.members
    where household_id = v_member.household_id and role = 'admin' and status = 'active';
    if v_admins <= 1 then
      raise exception 'Make someone else an admin before removing the last admin' using errcode = 'check_violation';
    end if;
  end if;
  -- Removing also forgets every phone, so they are signed out everywhere.
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = p_member_id;
end;
$$;

create or replace function public.make_admin(p_member_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member public.members;
begin
  select * into v_member from public.members where id = p_member_id for update;
  if v_member.id is null or not private.is_admin(v_member.household_id) then
    raise exception 'Only an admin can make someone an admin' using errcode = 'insufficient_privilege';
  end if;
  if v_member.status <> 'active' then
    raise exception 'Approve this person first' using errcode = 'check_violation';
  end if;
  update public.members set role = 'admin' where id = p_member_id;
end;
$$;

create or replace function public.set_my_notifications(p_household uuid, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.members set notifications = p_on
  where household_id = p_household and (select auth.uid()) = any (auth_user_ids) and status = 'active';
end;
$$;

-- Resetting the code stops new joins only. Everyone already in stays in.
create or replace function public.reset_house_code(p_household uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not private.is_admin(p_household) then
    raise exception 'Only the home''s admin can reset the code' using errcode = 'insufficient_privilege';
  end if;
  loop
    v_code := private.generate_house_code();
    begin
      update public.households set house_code = v_code where id = p_household;
      return v_code;
    exception when unique_violation then
      -- astronomically unlikely; try another
    end;
  end loop;
end;
$$;

-- ---------- Cooks ----------

-- Called by the WhatsApp bot (server only) when a cook sends "JOIN <code>".
create or replace function public.cook_request_join(p_phone text, p_code text, p_name text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := private.normalize_house_code(p_code);
  v_home public.households;
  v_cook public.cooks;
  v_link public.links;
  v_key text := 'phone:' || p_phone;
begin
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

  insert into public.cooks (name, phone)
  values (coalesce(nullif(trim(p_name), ''), 'Cook'), p_phone)
  on conflict (phone) do update set name = case when public.cooks.name = 'Cook' and excluded.name <> 'Cook' then excluded.name else public.cooks.name end
  returning * into v_cook;

  select * into v_link from public.links where household_id = v_home.id and cook_id = v_cook.id for update;
  if v_link.id is null then
    insert into public.links (household_id, cook_id, status) values (v_home.id, v_cook.id, 'waiting') returning * into v_link;
  elsif v_link.status = 'removed' then
    update public.links set status = 'waiting', requested_at = now(), joined_at = null, approved_by = null where id = v_link.id returning * into v_link;
  end if;

  return jsonb_build_object('status', v_link.status, 'household_name', v_home.name, 'link_id', v_link.id, 'cook_id', v_cook.id);
end;
$$;
revoke execute on function public.cook_request_join(text, text, text) from public, anon, authenticated;
grant execute on function public.cook_request_join(text, text, text) to service_role;

create or replace function public.set_cook_link_status(p_link_id uuid, p_status text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_link public.links;
begin
  select * into v_link from public.links where id = p_link_id for update;
  if v_link.id is null or not private.is_admin(v_link.household_id) then
    raise exception 'Only the home''s admin can approve, pause or remove a cook' using errcode = 'insufficient_privilege';
  end if;
  if p_status not in ('active', 'paused', 'removed') then
    raise exception 'Unknown status %', p_status using errcode = 'check_violation';
  end if;
  update public.links
  set status = p_status,
      approved_by = case when p_status = 'active' and v_link.status = 'waiting' then private.my_member_id(v_link.household_id) else approved_by end
  where id = p_link_id;
end;
$$;

-- The cook web view: her active homes by name only. No budget, code or settings.
create or replace function public.cook_homes()
returns table (household_id uuid, name text, link_id uuid, meals text[], slot_start time, slot_end time, can_edit_stock boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.name, l.id, l.meals, l.slot_start, l.slot_end, l.can_edit_stock
  from public.links l
  join public.cooks c on c.id = l.cook_id
  join public.households h on h.id = l.household_id
  where c.auth_user_id = (select auth.uid())
    and l.status = 'active'
  order by l.slot_start nulls last, h.name;
$$;

-- ---------- Stock ----------
-- The only way stock changes. Saves the change and the new current stock together,
-- and records exactly who made it (member, or cook through her link).

create or replace function public.record_stock_change(
  p_household uuid,
  p_item text,
  p_reason text,
  p_delta_count numeric default null,
  p_delta_gauge int default null,
  p_set_count numeric default null,
  p_set_gauge int default null,
  p_note text default null,
  p_bought_on date default null,
  p_meal_plan uuid default null,
  p_cook_id uuid default null   -- server only: the bot acting for a cook
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member uuid;
  v_cook uuid;
  v_link public.links;
  v_by_name text;
  v_row public.current_stock;
  v_count numeric;
  v_gauge int;
  v_change uuid;
  v_is_server boolean := (select auth.role()) = 'service_role';
begin
  if p_reason not in ('setup', 'cooked', 'bought', 'cook_said', 'family_edit', 'daily_use', 'weekly_check', 'spoiled') then
    raise exception 'Unknown reason %', p_reason using errcode = 'check_violation';
  end if;
  if num_nonnulls(p_delta_count, p_delta_gauge, p_set_count, p_set_gauge) = 0 then
    raise exception 'Nothing to change' using errcode = 'check_violation';
  end if;

  -- Who is asking?
  if v_is_server and p_cook_id is not null then
    v_cook := p_cook_id;
  else
    v_member := private.my_member_id(p_household);
    if v_member is null then
      v_cook := private.my_cook_id();
    end if;
  end if;

  if v_member is not null then
    select username into v_by_name from public.members where id = v_member;
  elsif v_cook is not null then
    select * into v_link from public.links where household_id = p_household and cook_id = v_cook;
    if v_link.id is null or v_link.status <> 'active' then
      raise exception 'This cook is not active in this home' using errcode = 'insufficient_privilege';
    end if;
    if not v_link.can_edit_stock then
      raise exception 'This cook can view stock but not change it' using errcode = 'insufficient_privilege';
    end if;
    select name into v_by_name from public.cooks where id = v_cook;
  elsif not v_is_server then
    raise exception 'Not allowed to change this kitchen' using errcode = 'insufficient_privilege';
  else
    v_by_name := 'Sorted';
  end if;

  -- Lock the row so two changes at once cannot both read the same old value.
  insert into public.current_stock (household_id, item_id) values (p_household, p_item)
  on conflict (household_id, item_id) do nothing;
  select * into v_row from public.current_stock where household_id = p_household and item_id = p_item for update;

  v_count := v_row.count;
  v_gauge := v_row.gauge;
  if p_set_count is not null then v_count := greatest(0, p_set_count); end if;
  if p_delta_count is not null then v_count := greatest(0, coalesce(v_count, 0) + p_delta_count); end if;
  if p_set_gauge is not null then v_gauge := least(100, greatest(0, p_set_gauge)); end if;
  if p_delta_gauge is not null then v_gauge := least(100, greatest(0, coalesce(v_gauge, 0) + p_delta_gauge)); end if;

  insert into public.stock_changes (
    household_id, item_id, delta_count, delta_gauge, set_count, set_gauge,
    count_before, gauge_before, count_after, gauge_after,
    reason, note, by_member, by_cook, by_name, link_id, meal_plan_id
  ) values (
    p_household, p_item, p_delta_count, p_delta_gauge, p_set_count, p_set_gauge,
    v_row.count, v_row.gauge, v_count, v_gauge,
    p_reason, p_note, v_member, v_cook, v_by_name, v_link.id, p_meal_plan
  ) returning id into v_change;

  update public.current_stock
  set count = v_count,
      gauge = v_gauge,
      bought_on = case when p_reason = 'bought' then coalesce(p_bought_on, private.today_ist())
                       when p_reason = 'setup' and p_bought_on is not null then p_bought_on
                       else bought_on end,
      -- a person saying how much there is counts as confirming it; cooking does not
      last_confirmed_at = case when p_reason in ('setup', 'bought', 'cook_said', 'family_edit', 'weekly_check') then now() else last_confirmed_at end,
      last_confirmed_by = case when p_reason in ('setup', 'bought', 'cook_said', 'family_edit', 'weekly_check') then v_by_name else last_confirmed_by end,
      updated_at = now()
  where household_id = p_household and item_id = p_item;

  return v_change;
end;
$$;
revoke execute on function public.record_stock_change(uuid, text, text, numeric, int, numeric, int, text, date, uuid, uuid) from public, anon;
grant execute on function public.record_stock_change(uuid, text, text, numeric, int, numeric, int, text, date, uuid, uuid) to authenticated, service_role;

-- Undo is a new change that puts the old values back, so history stays complete.
-- Only the latest change to an item can be undone, so nothing in between is lost.
create or replace function public.undo_stock_change(p_change_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_change public.stock_changes;
  v_member uuid;
  v_latest uuid;
  v_new uuid;
  v_row public.current_stock;
begin
  select * into v_change from public.stock_changes where id = p_change_id;
  if v_change.id is null then
    raise exception 'Change not found' using errcode = 'no_data_found';
  end if;
  v_member := private.my_member_id(v_change.household_id);
  if v_member is null then
    raise exception 'Only the family can undo stock changes' using errcode = 'insufficient_privilege';
  end if;
  if v_change.undone_by is not null or v_change.reason = 'undo' then
    raise exception 'This change has already been undone' using errcode = 'check_violation';
  end if;

  select * into v_row from public.current_stock
  where household_id = v_change.household_id and item_id = v_change.item_id for update;

  select id into v_latest from public.stock_changes
  where household_id = v_change.household_id and item_id = v_change.item_id
  order by created_at desc, id desc limit 1;
  if v_latest <> v_change.id then
    raise exception 'Something newer changed this item; undo that first' using errcode = 'check_violation';
  end if;

  insert into public.stock_changes (
    household_id, item_id, set_count, set_gauge, count_before, gauge_before, count_after, gauge_after,
    reason, note, by_member, by_name, undo_of
  ) values (
    v_change.household_id, v_change.item_id, v_change.count_before, v_change.gauge_before,
    v_row.count, v_row.gauge, v_change.count_before, v_change.gauge_before,
    'undo', 'undo', v_member, (select username from public.members where id = v_member), v_change.id
  ) returning id into v_new;

  update public.stock_changes set undone_by = v_new where id = v_change.id;

  update public.current_stock
  set count = v_change.count_before, gauge = v_change.gauge_before, updated_at = now()
  where household_id = v_change.household_id and item_id = v_change.item_id;

  return v_new;
end;
$$;
revoke execute on function public.undo_stock_change(uuid) from public, anon;
grant execute on function public.undo_stock_change(uuid) to authenticated;

-- App functions are for signed-in people only.
revoke execute on function public.create_household(text, text, int, text) from public, anon;
revoke execute on function public.request_join(text, text, text) from public, anon;
revoke execute on function public.approve_member(uuid) from public, anon;
revoke execute on function public.remove_member(uuid) from public, anon;
revoke execute on function public.make_admin(uuid) from public, anon;
revoke execute on function public.set_my_notifications(uuid, boolean) from public, anon;
revoke execute on function public.reset_house_code(uuid) from public, anon;
revoke execute on function public.set_cook_link_status(uuid, text) from public, anon;
revoke execute on function public.cook_homes() from public, anon;
grant execute on function
  public.create_household(text, text, int, text),
  public.request_join(text, text, text),
  public.approve_member(uuid),
  public.remove_member(uuid),
  public.make_admin(uuid),
  public.set_my_notifications(uuid, boolean),
  public.reset_house_code(uuid),
  public.set_cook_link_status(uuid, text),
  public.cook_homes()
to authenticated;
