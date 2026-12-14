-- Step 2: household setup and kitchen.

-- Kitchen setup and the weekly check change many items at once. This applies a
-- list of changes in one go, each exactly as record_stock_change would, so the
-- history still has one row per item.
-- p_changes: [{"item":"tomato","set_count":6}, {"item":"atta","set_gauge":50}, ...]
create or replace function public.record_stock_changes(p_household uuid, p_reason text, p_changes jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c jsonb;
  n int := 0;
begin
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 300 then
    raise exception 'Send a list of at most 300 changes' using errcode = 'check_violation';
  end if;
  for c in select * from jsonb_array_elements(p_changes) loop
    perform public.record_stock_change(
      p_household,
      c ->> 'item',
      p_reason,
      p_delta_count => (c ->> 'delta_count')::numeric,
      p_delta_gauge => (c ->> 'delta_gauge')::int,
      p_set_count => (c ->> 'set_count')::numeric,
      p_set_gauge => (c ->> 'set_gauge')::int,
      p_note => c ->> 'note',
      p_bought_on => (c ->> 'bought_on')::date
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.record_stock_changes(uuid, text, jsonb) from public, anon;
grant execute on function public.record_stock_changes(uuid, text, jsonb) to authenticated;

-- The admin sets which meals a cook makes and her usual time.
create or replace function public.set_cook_link_details(p_link_id uuid, p_meals text[], p_slot_start time, p_slot_end time, p_can_edit_stock boolean default true)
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
    raise exception 'Only the home''s admin can change a cook''s meals and time' using errcode = 'insufficient_privilege';
  end if;
  if not (p_meals <@ array['breakfast', 'lunch', 'dinner']) or cardinality(p_meals) = 0 then
    raise exception 'Pick at least one of breakfast, lunch and dinner' using errcode = 'check_violation';
  end if;
  update public.links
  set meals = p_meals, slot_start = p_slot_start, slot_end = p_slot_end, can_edit_stock = coalesce(p_can_edit_stock, true)
  where id = p_link_id;
end;
$$;
revoke execute on function public.set_cook_link_details(uuid, text[], time, time, boolean) from public, anon;
grant execute on function public.set_cook_link_details(uuid, text[], time, time, boolean) to authenticated;

-- Members can read the people waiting to join (for the admin's approve screen)
-- but the house code itself is only on the households row, which they can read.
-- Nothing else is needed here: the privacy rules from step 1 already cover it.

-- Realtime: the app listens for changes to these so screens update by themselves.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.current_stock, public.stock_changes, public.members, public.links, public.meal_plans, public.messages, public.shopping_items;
  end if;
end $$;
