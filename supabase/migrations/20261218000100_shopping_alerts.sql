-- Sorted step 5: shopping, budget, alerts and settings.

-- ---------- Shopping list ----------

alter table public.shopping_items add column stock_change_id uuid references public.stock_changes (id);

-- Something taken off the list by hand is not put back by the automatic "running out" rule for 3 days.
create table public.shopping_dismissed (
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text not null references public.items (id),
  until date not null,
  primary key (household_id, item_id)
);
alter table public.shopping_dismissed enable row level security;
create policy "members read dismissed" on public.shopping_dismissed
  for select to authenticated using (private.is_member(household_id));

create or replace function public.add_to_list(p_household uuid, p_items jsonb)
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id(p_household);
  x jsonb;
  v_n int := 0;
  v_rows int;
begin
  if v_member is null then
    raise exception 'Only people in this home can change its list' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then
    raise exception 'Send a list of at most 100 items' using errcode = 'check_violation';
  end if;
  for x in select * from jsonb_array_elements(p_items) loop
    if coalesce(x ->> 'source', 'manual') not in ('manual', 'running_out', 'daily') then
      raise exception 'Unknown source' using errcode = 'check_violation';
    end if;
    if x ->> 'item' is null then
      if length(trim(coalesce(x ->> 'custom_name', ''))) between 1 and 60 then
        insert into public.shopping_items (household_id, custom_name, amount, why, source, added_by)
        values (p_household, trim(x ->> 'custom_name'), left(x ->> 'amount', 30), left(x ->> 'why', 200), 'manual', v_member);
        v_n := v_n + 1;
      end if;
      continue;
    end if;
    -- The automatic rule respects "I took it off the list".
    if x ->> 'source' in ('running_out', 'daily') and exists (
      select 1 from public.shopping_dismissed d where d.household_id = p_household and d.item_id = x ->> 'item' and d.until >= private.today_ist()
    ) then
      continue;
    end if;
    insert into public.shopping_items (household_id, item_id, quantity, amount, why, source, added_by)
    select p_household, i.id, (x ->> 'quantity')::numeric, left(x ->> 'amount', 30), left(x ->> 'why', 200), coalesce(x ->> 'source', 'manual'), v_member
    from public.items i where i.id = x ->> 'item'
    on conflict (household_id, item_id) where item_id is not null and not bought do nothing;
    get diagnostics v_rows = row_count;
    v_n := v_n + v_rows;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.add_to_list(uuid, jsonb) from public, anon;
grant execute on function public.add_to_list(uuid, jsonb) to authenticated;

create or replace function public.remove_from_list(p_row uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.shopping_items;
begin
  select * into v_row from public.shopping_items where id = p_row;
  if v_row.id is null or not private.is_member(v_row.household_id) then
    raise exception 'Not on your list' using errcode = 'no_data_found';
  end if;
  delete from public.shopping_items where id = p_row;
  if v_row.item_id is not null and not v_row.bought then
    insert into public.shopping_dismissed (household_id, item_id, until) values (v_row.household_id, v_row.item_id, private.today_ist() + 3)
    on conflict (household_id, item_id) do update set until = excluded.until;
  end if;
end;
$$;
revoke execute on function public.remove_from_list(uuid) from public, anon;
grant execute on function public.remove_from_list(uuid) to authenticated;

-- Ticking "bought" puts it in the kitchen and starts the freshness clock.
create or replace function public.mark_bought(p_row uuid, p_paid numeric default null, p_quantity numeric default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.shopping_items;
  v_item public.items;
  v_change uuid;
  v_qty numeric;
begin
  select * into v_row from public.shopping_items where id = p_row for update;
  if v_row.id is null or not private.is_member(v_row.household_id) then
    raise exception 'Not on your list' using errcode = 'no_data_found';
  end if;
  if v_row.bought then return v_row.stock_change_id; end if;
  if p_paid is not null and (p_paid < 0 or p_paid > 1000000) then
    raise exception 'That price looks wrong' using errcode = 'check_violation';
  end if;
  v_qty := coalesce(p_quantity, v_row.quantity);
  if v_row.item_id is not null then
    select * into v_item from public.items where id = v_row.item_id;
    if v_item.tracked_as = 'count' then
      v_change := public.record_stock_change(v_row.household_id, v_item.id, 'bought', p_delta_count => greatest(1, coalesce(v_qty, 1)), p_note => 'from the shopping list');
    else
      v_change := public.record_stock_change(v_row.household_id, v_item.id, 'bought', p_set_gauge => 85, p_note => 'from the shopping list');
    end if;
  end if;
  update public.shopping_items
  set bought = true, bought_at = now(), paid_inr = p_paid, quantity = v_qty, stock_change_id = v_change,
      price_source = case when p_paid is not null then 'home_paid' else price_source end
  where id = p_row;
  return v_change;
end;
$$;
revoke execute on function public.mark_bought(uuid, numeric, numeric) from public, anon;
grant execute on function public.mark_bought(uuid, numeric, numeric) to authenticated;

-- Ticked by mistake: back on the list, and the stock goes back if nothing changed it since.
create or replace function public.unmark_bought(p_row uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.shopping_items;
begin
  select * into v_row from public.shopping_items where id = p_row for update;
  if v_row.id is null or not private.is_member(v_row.household_id) then
    raise exception 'Not on your list' using errcode = 'no_data_found';
  end if;
  if not v_row.bought then return; end if;
  if v_row.stock_change_id is not null then
    begin
      perform public.undo_stock_change(v_row.stock_change_id);
    exception when others then
      null; -- something changed the item since; the stock stays as it is
    end;
  end if;
  -- Another row for the same item may have been added meanwhile; then just drop this one.
  if v_row.item_id is not null and exists (select 1 from public.shopping_items where household_id = v_row.household_id and item_id = v_row.item_id and not bought and id <> v_row.id) then
    delete from public.shopping_items where id = v_row.id;
  else
    update public.shopping_items set bought = false, bought_at = null, paid_inr = null, stock_change_id = null where id = p_row;
  end if;
end;
$$;
revoke execute on function public.unmark_bought(uuid) from public, anon;
grant execute on function public.unmark_bought(uuid) to authenticated;

-- The price can be added after ticking, so the next estimate uses what this home paid.
create or replace function public.set_paid(p_row uuid, p_paid numeric)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.shopping_items;
begin
  select * into v_row from public.shopping_items where id = p_row;
  if v_row.id is null or not private.is_member(v_row.household_id) then
    raise exception 'Not on your list' using errcode = 'no_data_found';
  end if;
  if not v_row.bought then
    raise exception 'Tick it as bought first' using errcode = 'check_violation';
  end if;
  if p_paid is not null and (p_paid < 0 or p_paid > 1000000) then
    raise exception 'That price looks wrong' using errcode = 'check_violation';
  end if;
  update public.shopping_items set paid_inr = p_paid, price_source = case when p_paid is not null then 'home_paid' else price_source end where id = p_row;
end;
$$;
revoke execute on function public.set_paid(uuid, numeric) from public, anon;
grant execute on function public.set_paid(uuid, numeric) to authenticated;

-- ---------- Alerts ----------
-- Shown in the app under the bell. A small daily cap so families are not nagged.

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('use_soon', 'weekly_check', 'budget', 'cook_leave', 'cook_pick', 'menu')),
  title text not null,
  body text,
  link text,
  dedupe_key text unique,
  seen_by uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
comment on table public.alerts is 'Things the family should know: use soon, the weekly check, budget, the cook on leave. At most 4 a day per home, budget and cook leave always.';
create index alerts_home on public.alerts (household_id, created_at desc);
alter table public.alerts enable row level security;
create policy "members read alerts" on public.alerts
  for select to authenticated using (private.is_member(household_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.alerts;
  end if;
end $$;

create or replace function private.add_alert(p_household uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_kind not in ('budget', 'cook_leave') and (
    select count(*) from public.alerts
    where household_id = p_household and created_at >= (private.today_ist()::timestamp at time zone 'Asia/Kolkata')
  ) >= 4 then
    return null;
  end if;
  insert into public.alerts (household_id, kind, title, body, link, dedupe_key)
  values (p_household, p_kind, p_title, p_body, p_link, case when p_dedupe is null then null else p_household || ':' || p_dedupe end)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.sched_add_alert(p_household uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text)
returns uuid
language sql volatile security definer set search_path = ''
as $$ select private.add_alert(p_household, p_kind, p_title, p_body, p_link, p_dedupe) $$;

create or replace function public.mark_alerts_seen(p_household uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id(p_household);
begin
  if v_member is null then
    raise exception 'Only people in this home can see its alerts' using errcode = 'insufficient_privilege';
  end if;
  update public.alerts set seen_by = array_append(seen_by, v_member)
  where household_id = p_household and not (v_member = any (seen_by));
end;
$$;
revoke execute on function public.mark_alerts_seen(uuid) from public, anon;
grant execute on function public.mark_alerts_seen(uuid) to authenticated;

-- The cook said "chhutti": the family gets an alert as well as the note.
create or replace function public.bot_note_for_homes(p_cook uuid, p_households uuid[], p_body text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  l record;
begin
  for l in select id, household_id from public.links where cook_id = p_cook and household_id = any (p_households) and status = 'active' loop
    insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
    values (p_cook, l.household_id, l.id, 'in', 'system', p_body, 'done');
    perform private.add_alert(l.household_id, 'cook_leave', p_body, 'Plan something quick, or order in.', '/plan',
      'leave:' || l.household_id || ':' || p_cook || ':' || private.today_ist());
  end loop;
end;
$$;

-- ---------- Spend and budget ----------

create or replace function private.week_start(p_date date)
returns date
language sql immutable set search_path = ''
as $$ select (p_date - ((extract(isodow from p_date)::int + 6) % 7))::date $$;

create or replace function public.log_spend(p_household uuid, p_amount numeric, p_shop text default null, p_note text default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id(p_household);
  v_id uuid;
  v_budget int;
  v_spent numeric;
  v_week date := private.week_start(private.today_ist());
begin
  if v_member is null then
    raise exception 'Only people in this home can log its spending' using errcode = 'insufficient_privilege';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'Enter how much was spent' using errcode = 'check_violation';
  end if;
  insert into public.spend (household_id, shop, amount_inr, note, entered_by)
  values (p_household, left(nullif(trim(p_shop), ''), 40), round(p_amount), left(p_note, 200), v_member)
  returning id into v_id;

  select week_budget_inr into v_budget from public.households where id = p_household;
  if v_budget is not null and v_budget > 0 then
    select coalesce(sum(amount_inr), 0) into v_spent from public.spend where household_id = p_household and date >= v_week;
    if v_spent > v_budget then
      perform private.add_alert(p_household, 'budget', 'Over this week''s budget',
        '₹' || to_char(round(v_spent), 'FM999,999,990') || ' spent of ₹' || to_char(v_budget, 'FM999,999,990') || '.', '/list', 'budget100:' || p_household || ':' || v_week);
    elsif v_spent >= v_budget * 0.8 then
      perform private.add_alert(p_household, 'budget', 'Most of this week''s budget is used',
        '₹' || to_char(round(v_budget - v_spent), 'FM999,999,990') || ' left of ₹' || to_char(v_budget, 'FM999,999,990') || '.', '/list', 'budget80:' || p_household || ':' || v_week);
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.log_spend(uuid, numeric, text, text) from public, anon;
grant execute on function public.log_spend(uuid, numeric, text, text) to authenticated;

-- ---------- Pause, resume, delete ----------

create or replace function public.pause_home(p_household uuid, p_until date)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_home public.households;
  l record;
begin
  if not private.is_admin(p_household) then
    raise exception 'Only the home''s admin can pause it' using errcode = 'insufficient_privilege';
  end if;
  if p_until is null or p_until < private.today_ist() or p_until > private.today_ist() + 90 then
    raise exception 'Pick a date within the next 3 months' using errcode = 'check_violation';
  end if;
  update public.households set status = 'paused', paused_until = p_until where id = p_household returning * into v_home;
  -- Meals planned while away are taken off (not marked "no cooking"), so coming back early starts clean.
  delete from public.meal_plans
  where household_id = p_household and date between private.today_ist() and p_until and status in ('not_picked', 'picked', 'sent_to_cook');
  update public.due_tasks set state = 'cancelled' where household_id = p_household and state = 'waiting';
  for l in select l2.id, l2.cook_id from public.links l2 where l2.household_id = p_household and l2.status = 'active' loop
    insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
    values (l.cook_id, p_household, l.id, 'out', 'text',
            '*' || v_home.name || '*: ghar wale bahar hain. ' || to_char(p_until, 'FMDD Mon') || ' tak khana nahi banana. Wapas aane se pehle hum bata denge.',
            'queued');
  end loop;
end;
$$;
revoke execute on function public.pause_home(uuid, date) from public, anon;
grant execute on function public.pause_home(uuid, date) to authenticated;

create or replace function public.resume_home(p_household uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_home public.households;
  l record;
begin
  if not (private.is_server() or private.is_admin(p_household)) then
    raise exception 'Only the home''s admin can resume it' using errcode = 'insufficient_privilege';
  end if;
  update public.households set status = 'active', paused_until = null where id = p_household and status = 'paused' returning * into v_home;
  if v_home.id is null then return; end if;
  for l in select l2.id, l2.cook_id from public.links l2 where l2.household_id = p_household and l2.status = 'active' loop
    insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
    values (l.cook_id, p_household, l.id, 'out', 'text', '*' || v_home.name || '*: ghar wale wapas aa gaye. Khana phir se shuru.', 'queued');
  end loop;
end;
$$;
revoke execute on function public.resume_home(uuid) from public, anon;
grant execute on function public.resume_home(uuid) to authenticated, service_role;

-- Deletes the home and everything in it: people, kitchen, meals, list, spend, messages.
-- The admin types the home's name to confirm. Cooks are told, and keep their other homes.
create or replace function public.delete_home(p_household uuid, p_confirm_name text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_home public.households;
  l record;
begin
  if not private.is_admin(p_household) then
    raise exception 'Only the home''s admin can delete it' using errcode = 'insufficient_privilege';
  end if;
  select * into v_home from public.households where id = p_household;
  if lower(trim(coalesce(p_confirm_name, ''))) <> lower(trim(v_home.name)) then
    raise exception 'Type the home''s name exactly to delete it' using errcode = 'check_violation';
  end if;
  for l in select l2.cook_id from public.links l2 where l2.household_id = p_household and l2.status = 'active' loop
    insert into public.messages (cook_id, household_id, direction, type, body, status)
    values (l.cook_id, null, 'out', 'text', '*' || v_home.name || '* ne Sorted band kar diya hai. Ab is ghar ke message nahi aayenge.', 'queued');
  end loop;
  perform set_config('sorted.allow_purge', 'on', true);
  delete from public.households where id = p_household;
end;
$$;
revoke execute on function public.delete_home(uuid, text) from public, anon;
grant execute on function public.delete_home(uuid, text) to authenticated;

-- The weekly check needs no new function: the app sends record_stock_changes with
-- reason 'weekly_check', which also marks each item as checked by a person.

-- ---------- Scheduler: the rest of the to-do list ----------

create or replace function public.sched_plan_tasks()
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_n int := 0;
  v_rows int;
  v_back record;
begin
  -- Homes back from a break.
  for v_back in select id from public.households where status = 'paused' and paused_until < v_today loop
    perform public.resume_home(v_back.id);
  end loop;

  -- Menu cut-offs: one per home, day and meal that an active cook makes.
  insert into public.due_tasks (household_id, task, payload, due_at, dedupe_key)
  select h.id, 'menu_cutoff', jsonb_build_object('date', d, 'meal', m),
         (case
            when h.cutoff_mode = 'night_before' or m = 'breakfast' then (d - 1) + h.night_cutoff
            when m = 'lunch' then d + h.lunch_cutoff
            else d + h.dinner_cutoff
          end) at time zone 'Asia/Kolkata',
         'cutoff:' || h.id || ':' || d || ':' || m
  from public.households h
  cross join (values (v_today), (v_today + 1)) days(d)
  cross join lateral (
    select distinct unnest(l.meals) as m from public.links l where l.household_id = h.id and l.status = 'active'
  ) meals
  where h.status = 'active' and h.setup_step >= 6
    and (case
           when h.cutoff_mode = 'night_before' or m = 'breakfast' then (d - 1) + h.night_cutoff
           when m = 'lunch' then d + h.lunch_cutoff
           else d + h.dinner_cutoff
         end) at time zone 'Asia/Kolkata' > now() - interval '30 minutes'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_rows = row_count;
  v_n := v_n + v_rows;

  -- Morning message: one per cook per day, an hour before her first home, never before 7:00.
  insert into public.due_tasks (cook_id, task, payload, due_at, dedupe_key)
  select l.cook_id, 'morning_menu', jsonb_build_object('date', d),
         (d + greatest(time '07:00', coalesce(min(l.slot_start) - interval '1 hour', time '07:30'))) at time zone 'Asia/Kolkata',
         'morning:' || l.cook_id || ':' || d
  from public.links l
  join public.households h on h.id = l.household_id and h.status = 'active'
  cross join (values (v_today), (v_today + 1)) days(d)
  where l.status = 'active'
  group by l.cook_id, d
  having (d + greatest(time '07:00', coalesce(min(l.slot_start) - interval '1 hour', time '07:30'))) at time zone 'Asia/Kolkata' > now() - interval '30 minutes'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_rows = row_count;
  v_n := v_n + v_rows;

  -- Use-soon nudge at 10:30 every day, and the weekly check on Sunday at 11:00.
  insert into public.due_tasks (household_id, task, payload, due_at, dedupe_key)
  select h.id, 'use_soon_nudge', jsonb_build_object('date', v_today), (v_today + time '10:30') at time zone 'Asia/Kolkata', 'usesoon:' || h.id || ':' || v_today
  from public.households h
  where h.status = 'active' and h.setup_step >= 6 and (v_today + time '10:30') at time zone 'Asia/Kolkata' > now() - interval '2 hours'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_rows = row_count;
  v_n := v_n + v_rows;

  insert into public.due_tasks (household_id, task, payload, due_at, dedupe_key)
  select h.id, 'weekly_check', jsonb_build_object('date', v_today), (v_today + time '11:00') at time zone 'Asia/Kolkata', 'weekly:' || h.id || ':' || v_today
  from public.households h
  where h.status = 'active' and h.setup_step >= 6 and extract(isodow from v_today) = 7
    and (v_today + time '11:00') at time zone 'Asia/Kolkata' > now() - interval '6 hours'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_rows = row_count;
  v_n := v_n + v_rows;

  -- Voice notes: the audio goes after 30 days; the transcript and what it meant stay.
  update public.messages set audio_path = null, audio_deleted_at = now()
  where audio_path is not null and audio_deleted_at is null and created_at < now() - interval '30 days';

  return v_n;
end;
$$;
revoke execute on function public.sched_plan_tasks() from public, anon, authenticated;
grant execute on function public.sched_plan_tasks() to service_role;

do $$
declare f text;
begin
  foreach f in array array['public.sched_add_alert(uuid, text, text, text, text, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
