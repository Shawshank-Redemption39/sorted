-- Sorted step 4: planning meals.
-- A meal can have several dishes (dal, sabzi, roti), so each meal plan lists its dishes.
-- Picking, sending to the cook, marking cooked and thumbs up or down all go through
-- functions here, so the taste profile and shopping list stay in step.

-- ---------- The dishes in each meal ----------

create table public.meal_plan_dishes (
  meal_plan_id uuid not null references public.meal_plans (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  recipe_id uuid not null references public.recipes (id),
  position int not null default 0,
  primary key (meal_plan_id, recipe_id)
);
comment on table public.meal_plan_dishes is 'The dishes in a planned meal, in the order shown. meal_plans.recipe_id is the first of them.';
create index meal_plan_dishes_home on public.meal_plan_dishes (household_id);
create index meal_plan_dishes_recipe on public.meal_plan_dishes (recipe_id);

alter table public.meal_plan_dishes enable row level security;
create policy "home and cooks read meal dishes" on public.meal_plan_dishes
  for select to authenticated using (private.can_see_kitchen(household_id));
-- Written only by the functions below.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.meal_plan_dishes;
  end if;
end $$;

-- ---------- Small helpers ----------

create or replace function private.now_ist()
returns timestamp
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata') $$;

create or replace function private.is_server()
returns boolean
language sql stable set search_path = ''
as $$ select coalesce((select auth.role()) = 'service_role', false) $$;

-- "aaj", "kal", or "17 Dec" for the cook's messages.
create or replace function private.day_word(p_date date)
returns text
language sql stable set search_path = ''
as $$
  select case when p_date = private.today_ist() then 'aaj'
              when p_date = private.today_ist() + 1 then 'kal'
              else to_char(p_date, 'FMDD Mon') end
$$;

create or replace function private.meal_word(p_meal text)
returns text
language sql immutable set search_path = ''
as $$ select case p_meal when 'breakfast' then 'Nashta' when 'lunch' then 'Dopahar' else 'Raat' end $$;

create or replace function private.meal_order(p_meal text)
returns int
language sql immutable set search_path = ''
as $$ select case p_meal when 'breakfast' then 1 when 'lunch' then 2 else 3 end $$;

-- One line per meal for the cook: "Dopahar (4 log): Aloo gobi, Dal tadka, Roti".
create or replace function private.menu_lines(p_household uuid, p_date date, p_meals text[])
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(line order by private.meal_order(m)), '{}')
  from (
    select m,
      case
        when mp.status = 'skipped' then private.meal_word(m) || ': nahi banana'
        when mp.status in ('picked', 'sent_to_cook', 'cooked') then
          private.meal_word(m) || ' (' || (mp.eaters + mp.guests) || ' log): ' ||
          (select string_agg(d.name, ', ' order by md.position)
             from public.meal_plan_dishes md
             join public.recipes r on r.id = md.recipe_id
             join public.dishes d on d.id = r.dish_id
            where md.meal_plan_id = mp.id)
        else private.meal_word(m) || ': abhi tay nahi'
      end as line
    from unnest(p_meals) m
    left join public.meal_plans mp on mp.household_id = p_household and mp.date = p_date and mp.meal = m
  ) x
$$;

-- ---------- Taste profile, rebuilt from the meals ----------

create or replace function private.refresh_taste(p_household uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into public.taste_profile (household_id) values (p_household) on conflict do nothing;

  with d as (
    select r.dish_id, md.recipe_id, mp.rating, dish.cuisine
    from public.meal_plan_dishes md
    join public.meal_plans mp on mp.id = md.meal_plan_id
    join public.recipes r on r.id = md.recipe_id
    join public.dishes dish on dish.id = r.dish_id
    where md.household_id = p_household
      and mp.status in ('picked', 'sent_to_cook', 'cooked')
      and mp.date > private.today_ist() - 180
  ),
  fav as (
    select dish_id, count(*) as picks,
           count(*) filter (where rating = 'up') as ups,
           count(*) filter (where rating = 'down') as downs
    from d group by dish_id
  ),
  rec as (
    select recipe_id, count(*) filter (where rating = 'up') - count(*) filter (where rating = 'down') as score
    from d where rating is not null group by recipe_id
  ),
  cui as (select cuisine, count(*)::numeric as n from d group by cuisine)
  update public.taste_profile t set
    favourites = coalesce((select jsonb_agg(jsonb_build_object('dish_id', dish_id, 'picks', picks, 'ups', ups, 'downs', downs) order by picks desc, dish_id) from fav), '[]'),
    stop_suggesting = coalesce((select jsonb_agg(jsonb_build_object('dish_id', dish_id, 'why', 'thumbs down ' || downs || ' times') order by dish_id) from fav where downs >= 2 and downs > ups), '[]'),
    recipe_scores = coalesce((select jsonb_object_agg(recipe_id, score) from rec), '{}'),
    cuisine_share = coalesce((select jsonb_object_agg(cuisine, round(n / (select sum(n) from cui), 2)) from cui), '{}'),
    usually_picked_by = (select picked_by_kind from public.meal_plans where household_id = p_household and picked_by_kind is not null group by picked_by_kind order by count(*) desc limit 1),
    updated_at = now()
  where t.household_id = p_household;
end;
$$;

-- ---------- Everything the suggestion engine needs, in one read ----------
-- Members of the home, and the server, can read it. Shared catalog plus this home's own recipes.

create or replace function public.planning_facts(p_household uuid, p_date date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_date date := coalesce(p_date, private.today_ist());
begin
  if not (private.is_server() or private.is_member(p_household)) then
    raise exception 'Only people in this home can plan its meals' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'home', (select jsonb_build_object('id', h.id, 'name', h.name, 'avoid', to_jsonb(h.avoid), 'avoid_items', to_jsonb(h.avoid_items),
               'cuisines', to_jsonb(h.cuisines), 'usual_dishes', to_jsonb(h.usual_dishes), 'nonveg_off_days', to_jsonb(h.nonveg_off_days),
               'default_eaters', h.default_eaters)
             from public.households h where h.id = p_household),
    'dishes', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'name_hi', d.name_hi, 'cuisine', d.cuisine,
               'meals', to_jsonb(d.meals), 'tags', to_jsonb(d.tags), 'video_search', d.video_search) order by d.id), '[]')
               from public.dishes d),
    'recipes', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'dish_id', r.dish_id, 'catalog_key', r.catalog_key, 'label', r.label,
               'owner_household_id', r.owner_household_id, 'diet', r.diet, 'jain_safe', r.jain_safe, 'has_onion_garlic', r.has_onion_garlic,
               'contains', to_jsonb(r.contains),
               'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('item_id', ri.item_id, 'role', ri.role, 'amount_kind', ri.amount_kind,
                                'amount_count', ri.amount_count) order by ri.item_id), '[]') from public.recipe_ingredients ri where ri.recipe_id = r.id)
               ) order by r.dish_id, r.label nulls first), '[]')
               from public.recipes r
               where r.owner_household_id is null or r.owner_household_id = p_household),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'tracked_as', i.tracked_as, 'freshness', i.freshness,
               'daily_use', i.daily_use, 'shelf_life_days', i.shelf_life_days, 'assumed_present', i.assumed_present,
               'typical_price_inr', i.typical_price_inr) order by i.id), '[]')
               from public.items i),
    'stock', (select coalesce(jsonb_agg(to_jsonb(s) order by s.item_id), '[]') from public.current_stock s where s.household_id = p_household),
    'meals', (select coalesce(jsonb_agg(jsonb_build_object('id', mp.id, 'date', mp.date, 'meal', mp.meal, 'status', mp.status,
               'picked_by_kind', mp.picked_by_kind, 'eaters', mp.eaters, 'guests', mp.guests, 'rating', mp.rating,
               'dish_ids', (select coalesce(jsonb_agg(r.dish_id order by md.position), '[]') from public.meal_plan_dishes md join public.recipes r on r.id = md.recipe_id where md.meal_plan_id = mp.id),
               'recipe_ids', (select coalesce(jsonb_agg(md.recipe_id order by md.position), '[]') from public.meal_plan_dishes md where md.meal_plan_id = mp.id)
               ) order by mp.date, private.meal_order(mp.meal)), '[]')
               from public.meal_plans mp
               where mp.household_id = p_household and mp.date between v_date - 7 and v_date + 7),
    'taste', (select jsonb_build_object('favourites', t.favourites, 'stop_suggesting', t.stop_suggesting, 'recipe_scores', t.recipe_scores)
              from public.taste_profile t where t.household_id = p_household)
  );
end;
$$;
revoke execute on function public.planning_facts(uuid, date) from public, anon;
grant execute on function public.planning_facts(uuid, date) to authenticated, service_role;

-- ---------- The family picks a meal ----------

create or replace function public.plan_meal(
  p_household uuid,
  p_date date,
  p_meal text,
  p_recipes uuid[],
  p_eaters int,
  p_guests int default 0,
  p_shown uuid default null,
  p_to_buy jsonb default '[]'
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id(p_household);
  v_plan uuid;
begin
  if v_member is null then
    raise exception 'Only people in this home can plan its meals' using errcode = 'insufficient_privilege';
  end if;
  if p_meal not in ('breakfast', 'lunch', 'dinner') then
    raise exception 'Pick breakfast, lunch or dinner' using errcode = 'check_violation';
  end if;
  if p_date < private.today_ist() or p_date > private.today_ist() + 31 then
    raise exception 'Plan from today up to a month ahead' using errcode = 'check_violation';
  end if;
  if p_recipes is null or cardinality(p_recipes) = 0 or cardinality(p_recipes) > 6 then
    raise exception 'Pick between 1 and 6 dishes' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from unnest(p_recipes) x(id)
    left join public.recipes r on r.id = x.id
    where r.id is null or (r.owner_household_id is not null and r.owner_household_id <> p_household)
  ) then
    raise exception 'One of those dishes is not available to this home' using errcode = 'check_violation';
  end if;

  insert into public.meal_plans as mp (household_id, date, meal, recipe_id, eaters, guests, picked_by_kind, picked_by_member, status)
  values (p_household, p_date, p_meal, p_recipes[1], p_eaters, coalesce(p_guests, 0), 'family', v_member, 'picked')
  on conflict (household_id, date, meal) do update set
    recipe_id = excluded.recipe_id, eaters = excluded.eaters, guests = excluded.guests,
    picked_by_kind = 'family', picked_by_member = excluded.picked_by_member, picked_by_cook = null,
    status = 'picked', sent_at = null
  where mp.status <> 'cooked'
  returning id into v_plan;
  if v_plan is null then
    raise exception 'This meal has already been cooked' using errcode = 'check_violation';
  end if;

  delete from public.meal_plan_dishes where meal_plan_id = v_plan;
  insert into public.meal_plan_dishes (meal_plan_id, household_id, recipe_id, position)
  select v_plan, p_household, x.id, min(x.ord) - 1 from unnest(p_recipes) with ordinality x(id, ord) group by x.id;

  if p_shown is not null then
    update public.suggestions_shown set picked_recipe_id = p_recipes[1] where id = p_shown and household_id = p_household;
  end if;

  insert into public.shopping_items (household_id, item_id, quantity, why, source, for_meal_plan, added_by)
  select p_household, x ->> 'item', (x ->> 'quantity')::numeric, left(x ->> 'why', 200), 'meal', v_plan, v_member
  from jsonb_array_elements(case when jsonb_typeof(p_to_buy) = 'array' then p_to_buy else '[]' end) x
  where exists (select 1 from public.items i where i.id = x ->> 'item')
  on conflict (household_id, item_id) where item_id is not null and not bought do nothing;

  perform private.refresh_taste(p_household);
  return v_plan;
end;
$$;
revoke execute on function public.plan_meal(uuid, date, text, uuid[], int, int, uuid, jsonb) from public, anon;
grant execute on function public.plan_meal(uuid, date, text, uuid[], int, int, uuid, jsonb) to authenticated;

-- Take a meal off the plan, or mark it "no cooking" (eating out, travelling).
create or replace function public.clear_meal(p_household uuid, p_date date, p_meal text, p_no_cooking boolean default false)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not private.is_member(p_household) then
    raise exception 'Only people in this home can plan its meals' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.meal_plans where household_id = p_household and date = p_date and meal = p_meal and status = 'cooked') then
    raise exception 'This meal has already been cooked' using errcode = 'check_violation';
  end if;
  delete from public.meal_plans where household_id = p_household and date = p_date and meal = p_meal;
  if p_no_cooking then
    insert into public.meal_plans (household_id, date, meal, eaters, picked_by_kind, picked_by_member, status)
    values (p_household, p_date, p_meal, 0, 'family', private.my_member_id(p_household), 'skipped');
  end if;
  perform private.refresh_taste(p_household);
end;
$$;
revoke execute on function public.clear_meal(uuid, date, text, boolean) from public, anon;
grant execute on function public.clear_meal(uuid, date, text, boolean) to authenticated;

-- ---------- Telling the cook ----------
-- Queues one WhatsApp message per active cook covering the meals she makes that day,
-- and marks those meals as sent. The family calls this from "Send to Sunita"; the
-- scheduler calls it at the cut-off.
create or replace function public.send_menu_to_cook(p_household uuid, p_date date)
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_home public.households;
  v_link record;
  v_lines text[];
  v_sent int := 0;
begin
  if not (private.is_server() or private.is_member(p_household)) then
    raise exception 'Only people in this home can send its menu' using errcode = 'insufficient_privilege';
  end if;
  select * into v_home from public.households where id = p_household;
  for v_link in
    select l.id, l.cook_id, l.meals from public.links l where l.household_id = p_household and l.status = 'active'
  loop
    -- Only meals that are decided go out; the rest wait for the cut-off.
    select array_agg(m order by private.meal_order(m)) into v_lines
    from unnest(v_link.meals) m
    where exists (select 1 from public.meal_plans mp where mp.household_id = p_household and mp.date = p_date and mp.meal = m and mp.status in ('picked', 'sent_to_cook', 'skipped'));
    if v_lines is null then continue; end if;
    insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
    values (v_link.cook_id, p_household, v_link.id, 'out', 'menu',
            '*' || v_home.name || '* · ' || private.day_word(p_date) || ' ka menu' || chr(10) ||
            array_to_string(private.menu_lines(p_household, p_date, v_lines), chr(10)),
            'queued');
    update public.meal_plans set status = 'sent_to_cook', sent_at = now()
    where household_id = p_household and date = p_date and meal = any (v_lines) and status = 'picked';
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke execute on function public.send_menu_to_cook(uuid, date) from public, anon;
grant execute on function public.send_menu_to_cook(uuid, date) to authenticated, service_role;

-- ---------- Cooked, and how it was ----------

-- Marks a meal as cooked and takes its ingredients out of stock (the changes are
-- worked out by the kitchen ledger engine). Safe to call twice: the second does nothing.
create or replace function public.mark_meal_cooked(p_meal_plan uuid, p_changes jsonb default '[]')
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_plan public.meal_plans;
  c jsonb;
begin
  select * into v_plan from public.meal_plans where id = p_meal_plan for update;
  if v_plan.id is null or not (private.is_server() or private.is_member(v_plan.household_id)) then
    raise exception 'Meal not found' using errcode = 'no_data_found';
  end if;
  if v_plan.status = 'cooked' then return false; end if;
  if v_plan.status not in ('picked', 'sent_to_cook') then
    raise exception 'Only a planned meal can be marked cooked' using errcode = 'check_violation';
  end if;
  for c in select * from jsonb_array_elements(case when jsonb_typeof(p_changes) = 'array' then p_changes else '[]' end) loop
    perform public.record_stock_change(
      v_plan.household_id, c ->> 'item', 'cooked',
      p_delta_count => (c ->> 'delta_count')::numeric,
      p_delta_gauge => (c ->> 'delta_gauge')::int,
      p_set_count => (c ->> 'set_count')::numeric,
      p_set_gauge => (c ->> 'set_gauge')::int,
      p_note => c ->> 'note',
      p_meal_plan => v_plan.id
    );
  end loop;
  update public.meal_plans set status = 'cooked', cooked_at = now() where id = v_plan.id;
  return true;
end;
$$;
revoke execute on function public.mark_meal_cooked(uuid, jsonb) from public, anon;
grant execute on function public.mark_meal_cooked(uuid, jsonb) to authenticated, service_role;

-- Thumbs up or down on a cooked meal. Null takes the rating back.
create or replace function public.rate_meal(p_meal_plan uuid, p_rating text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_plan public.meal_plans;
begin
  select * into v_plan from public.meal_plans where id = p_meal_plan;
  if v_plan.id is null or not private.is_member(v_plan.household_id) then
    raise exception 'Meal not found' using errcode = 'no_data_found';
  end if;
  if p_rating is not null and p_rating not in ('up', 'down') then
    raise exception 'Rate up or down' using errcode = 'check_violation';
  end if;
  if v_plan.status <> 'cooked' then
    raise exception 'A meal can be rated once it has been cooked' using errcode = 'check_violation';
  end if;
  update public.meal_plans
  set rating = p_rating,
      rated_by = case when p_rating is null then null else private.my_member_id(v_plan.household_id) end,
      rated_at = case when p_rating is null then null else now() end
  where id = v_plan.id;
  perform private.refresh_taste(v_plan.household_id);
end;
$$;
revoke execute on function public.rate_meal(uuid, text) from public, anon;
grant execute on function public.rate_meal(uuid, text) to authenticated;

-- ---------- The bot and the scheduler (server only) ----------

-- Today's menu for each home a cook visits, in visit order. For "menu" and the morning message.
create or replace function public.bot_cook_menu(p_cook uuid, p_date date default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cook_name', (select name from public.cooks where id = p_cook),
    'homes', coalesce(jsonb_agg(jsonb_build_object(
        'household_id', l.household_id, 'name', h.name, 'slot_start', l.slot_start,
        'lines', to_jsonb(private.menu_lines(l.household_id, coalesce(p_date, private.today_ist()), l.meals))
      ) order by l.slot_start nulls last, h.name), '[]'))
  from public.links l
  join public.households h on h.id = l.household_id
  where l.cook_id = p_cook and l.status = 'active' and h.status = 'active'
$$;

-- The morning message counts as telling her: decided meals for that day become "sent".
create or replace function public.sched_mark_menu_sent(p_cook uuid, p_date date)
returns void
language sql volatile security definer set search_path = ''
as $$
  update public.meal_plans mp set status = 'sent_to_cook', sent_at = now()
  from public.links l
  where l.cook_id = p_cook and l.status = 'active' and mp.household_id = l.household_id
    and mp.date = p_date and mp.meal = any (l.meals) and mp.status = 'picked';
$$;

-- What the cut-off needs to know about one meal.
create or replace function public.sched_cutoff_facts(p_household uuid, p_date date, p_meal text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'home_name', h.name,
    'home_status', h.status,
    'eaters', coalesce(mp.eaters + mp.guests, h.default_eaters),
    'status', mp.status,
    'day_word', private.day_word(p_date),
    'cooks', (select coalesce(jsonb_agg(jsonb_build_object('cook_id', c.id, 'name', c.name, 'open_question', c.open_question) order by l.slot_start nulls last), '[]')
              from public.links l join public.cooks c on c.id = l.cook_id
              where l.household_id = p_household and l.status = 'active' and p_meal = any (l.meals))
  )
  from public.households h
  left join public.meal_plans mp on mp.household_id = h.id and mp.date = p_date and mp.meal = p_meal
  where h.id = p_household
$$;

-- Saves what was offered to the cook, so a learned ranking can replace the rules later.
create or replace function public.sched_record_shown(p_household uuid, p_date date, p_meal text, p_shown_to text, p_options jsonb)
returns uuid
language sql volatile security definer set search_path = ''
as $$
  insert into public.suggestions_shown (household_id, for_date, meal, shown_to, options)
  values (p_household, p_date, p_meal, p_shown_to, p_options)
  returning id;
$$;

-- The cook answered 1, 2 or 3. If the family picked in the meantime, theirs stands.
create or replace function public.bot_pick_for_cook(p_cook uuid, p_household uuid, p_date date, p_meal text, p_recipe uuid, p_shown uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link public.links;
  v_home public.households;
  v_plan public.meal_plans;
  v_cook_name text;
  v_dish text;
begin
  select * into v_link from public.links where cook_id = p_cook and household_id = p_household and status = 'active';
  if v_link.id is null then
    return jsonb_build_object('status', 'not_linked');
  end if;
  select * into v_home from public.households where id = p_household;
  select * into v_plan from public.meal_plans where household_id = p_household and date = p_date and meal = p_meal for update;
  if v_plan.id is not null and v_plan.status <> 'not_picked' then
    return jsonb_build_object('status', 'already_planned',
      'lines', to_jsonb(private.menu_lines(p_household, p_date, array[p_meal])));
  end if;

  insert into public.meal_plans as mp (household_id, date, meal, recipe_id, eaters, picked_by_kind, picked_by_cook, status, sent_at)
  values (p_household, p_date, p_meal, p_recipe, v_home.default_eaters, 'cook', p_cook, 'sent_to_cook', now())
  on conflict (household_id, date, meal) do update set
    recipe_id = excluded.recipe_id, picked_by_kind = 'cook', picked_by_cook = p_cook, picked_by_member = null,
    status = 'sent_to_cook', sent_at = now()
  returning * into v_plan;
  delete from public.meal_plan_dishes where meal_plan_id = v_plan.id;
  insert into public.meal_plan_dishes (meal_plan_id, household_id, recipe_id, position) values (v_plan.id, p_household, p_recipe, 0);
  if p_shown is not null then
    update public.suggestions_shown set picked_recipe_id = p_recipe where id = p_shown and household_id = p_household;
  end if;

  select name into v_cook_name from public.cooks where id = p_cook;
  select d.name into v_dish from public.recipes r join public.dishes d on d.id = r.dish_id where r.id = p_recipe;
  -- The family sees this on Home, under what the cook said.
  insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
  values (p_cook, p_household, v_link.id, 'in', 'system',
          v_cook_name || ' chose ' || v_dish || ' for ' || case p_meal when 'breakfast' then 'breakfast' when 'lunch' then 'lunch' else 'dinner' end ||
          case when p_date = private.today_ist() then ' today' else ' on ' || to_char(p_date, 'FMDay') end || '.',
          'done');
  perform private.refresh_taste(p_household);
  return jsonb_build_object('status', 'picked', 'dish', v_dish);
end;
$$;

-- Puts the day's cut-offs and morning messages on the scheduler's list. Safe to run every tick:
-- each task has a dedupe key, and nothing is added for a time already more than 30 minutes past.
create or replace function public.sched_plan_tasks()
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_n int := 0;
  v_rows int;
begin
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
  return v_n + v_rows;
end;
$$;

create or replace function public.sched_take_due(p_limit int default 20)
returns table (id uuid, task text, household_id uuid, cook_id uuid, payload jsonb, attempts int)
language sql volatile security definer set search_path = ''
as $$
  with picked as (
    select t.id from public.due_tasks t
    where t.state = 'waiting' and t.due_at <= now()
    order by t.due_at
    limit p_limit
    for update skip locked
  )
  update public.due_tasks t set state = 'running', attempts = t.attempts + 1
  from picked where t.id = picked.id
  returning t.id, t.task, t.household_id, t.cook_id, t.payload, t.attempts;
$$;

create or replace function public.sched_finish(p_task uuid, p_state text, p_error text default null, p_retry_at timestamptz default null)
returns void
language sql volatile security definer set search_path = ''
as $$
  update public.due_tasks set
    state = case when p_retry_at is not null then 'waiting' else p_state end,
    due_at = coalesce(p_retry_at, due_at),
    last_error = p_error,
    done_at = case when p_retry_at is null and p_state in ('done', 'cancelled', 'failed') then now() else done_at end
  where id = p_task;
$$;

-- Meals whose time has passed: lunch after 4 PM, dinner after 11 PM, breakfast after 11 AM.
-- The scheduler marks them cooked and takes the ingredients out of stock.
create or replace function public.sched_meals_to_close(p_limit int default 50)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select jsonb_build_object(
      'id', mp.id, 'household_id', mp.household_id, 'eaters', mp.eaters + mp.guests,
      'dishes', (select string_agg(d.name, ', ' order by md.position) from public.meal_plan_dishes md join public.recipes r on r.id = md.recipe_id join public.dishes d on d.id = r.dish_id where md.meal_plan_id = mp.id),
      'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('item_id', ri.item_id, 'role', ri.role, 'amount_kind', ri.amount_kind, 'amount_count', ri.amount_count,
                        'tracked_as', i.tracked_as, 'assumed_present', i.assumed_present)), '[]')
                      from public.meal_plan_dishes md join public.recipe_ingredients ri on ri.recipe_id = md.recipe_id join public.items i on i.id = ri.item_id
                      where md.meal_plan_id = mp.id)
    ) as x
    from public.meal_plans mp
    join public.households h on h.id = mp.household_id and h.status = 'active'
    where mp.status in ('picked', 'sent_to_cook')
      and mp.date >= private.today_ist() - 3
      and (mp.date + case mp.meal when 'breakfast' then time '11:00' when 'lunch' then time '16:00' else time '23:00' end) < private.now_ist()
    order by mp.date, private.meal_order(mp.meal)
    limit p_limit
  ) q
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.bot_cook_menu(uuid, date)', 'public.sched_mark_menu_sent(uuid, date)', 'public.sched_cutoff_facts(uuid, date, text)',
    'public.sched_record_shown(uuid, date, text, text, jsonb)', 'public.bot_pick_for_cook(uuid, uuid, date, text, uuid, uuid)',
    'public.sched_plan_tasks()', 'public.sched_take_due(int)', 'public.sched_finish(uuid, text, text, timestamptz)', 'public.sched_meals_to_close(int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
