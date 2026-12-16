-- The cook asks, the bot answers. She types a home's name ("Mehta ghar") and gets that
-- home's menu for today. Sorted never messages her first: WhatsApp only allows free
-- replies within 24 hours of her own message, and the family has already decided and
-- ordered, so she has nothing to report unless something has gone bad.

-- Today's menu for one home, for the bot's reply.
create or replace function public.bot_home_menu(p_cook uuid, p_household uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_link record;
  v_home public.households;
  v_today date := private.today_ist();
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
begin
  select l.id, l.meals into v_link from public.links l where l.cook_id = p_cook and l.household_id = p_household and l.status = 'active';
  if v_link.id is null then
    return null;
  end if;
  select * into v_home from public.households where id = p_household;
  return jsonb_build_object(
    'name', v_home.name,
    'status', v_home.status,
    'paused_until', v_home.paused_until,
    'eaters', v_home.default_eaters,
    'lines', to_jsonb(private.menu_lines(p_household, v_today, v_link.meals)),
    -- Meals she makes here that nobody has decided yet and that are still to come today.
    'undecided', coalesce((
      select jsonb_agg(m order by private.meal_order(m))
      from unnest(v_link.meals) m
      where not exists (
          select 1 from public.meal_plans mp
          where mp.household_id = p_household and mp.date = v_today and mp.meal = m and mp.status <> 'not_picked'
        )
        and v_now < case m when 'breakfast' then time '11:00' when 'lunch' then time '16:00' else time '23:00' end
    ), '[]'::jsonb),
    -- Ingredients for today's meals that are on the list and not bought yet.
    'missing', coalesce((
      select jsonb_agg(distinct coalesce(i.name, s.custom_name))
      from public.shopping_items s
      join public.meal_plans mp on mp.id = s.for_meal_plan
      left join public.items i on i.id = s.item_id
      where s.household_id = p_household and not s.bought and mp.date = v_today and mp.meal = any (v_link.meals)
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.bot_home_menu(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_home_menu(uuid, uuid) to service_role;

-- She asked and nothing was decided: the family gets a nudge in the app.
create or replace function public.bot_menu_asked(p_cook uuid, p_household uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_name text;
begin
  if not exists (select 1 from public.links where cook_id = p_cook and household_id = p_household and status = 'active') then
    return;
  end if;
  select name into v_name from public.cooks where id = p_cook;
  perform private.add_alert(p_household, 'menu', coalesce(v_name, 'Your cook') || ' is asking for today''s menu',
    'Pick it now and she''ll see it when she asks again.', '/plan', 'asked:' || p_cook || ':' || private.today_ist());
end;
$$;
revoke execute on function public.bot_menu_asked(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_menu_asked(uuid, uuid) to service_role;

-- "Send to cook" now just marks the menu ready; she sees it when she asks.
create or replace function public.send_menu_to_cook(p_household uuid, p_date date)
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_n int;
begin
  if not (private.is_server() or private.is_member(p_household)) then
    raise exception 'Only people in this home can send its menu' using errcode = 'insufficient_privilege';
  end if;
  update public.meal_plans set status = 'sent_to_cook', sent_at = now()
  where household_id = p_household and date = p_date and status = 'picked'
    and meal in (select unnest(l.meals) from public.links l where l.household_id = p_household and l.status = 'active');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Pausing, resuming and deleting no longer message the cook; she hears it when she asks.
create or replace function public.pause_home(p_household uuid, p_until date)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_household) then
    raise exception 'Only the home''s admin can pause it' using errcode = 'insufficient_privilege';
  end if;
  if p_until is null or p_until < private.today_ist() or p_until > private.today_ist() + 90 then
    raise exception 'Pick a date within the next 3 months' using errcode = 'check_violation';
  end if;
  update public.households set status = 'paused', paused_until = p_until where id = p_household;
  delete from public.meal_plans
  where household_id = p_household and date between private.today_ist() and p_until and status in ('not_picked', 'picked', 'sent_to_cook');
  update public.due_tasks set state = 'cancelled' where household_id = p_household and state = 'waiting';
end;
$$;

create or replace function public.resume_home(p_household uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not (private.is_server() or private.is_admin(p_household)) then
    raise exception 'Only the home''s admin can resume it' using errcode = 'insufficient_privilege';
  end if;
  update public.households set status = 'active', paused_until = null where id = p_household and status = 'paused';
end;
$$;

create or replace function public.delete_home(p_household uuid, p_confirm_name text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_home public.households;
begin
  if not private.is_admin(p_household) then
    raise exception 'Only the home''s admin can delete it' using errcode = 'insufficient_privilege';
  end if;
  select * into v_home from public.households where id = p_household;
  if lower(trim(coalesce(p_confirm_name, ''))) <> lower(trim(v_home.name)) then
    raise exception 'Type the home''s name exactly to delete it' using errcode = 'check_violation';
  end if;
  perform set_config('sorted.allow_purge', 'on', true);
  delete from public.households where id = p_household;
end;
$$;

-- No more morning messages or cut-off questions on the to-do list; waiting ones are dropped.
update public.due_tasks set state = 'cancelled' where task in ('morning_menu', 'menu_cutoff') and state = 'waiting';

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

  -- Use-soon nudge at 10:30 every day, and the weekly check on Sunday at 11:00 (in the app, not WhatsApp).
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
