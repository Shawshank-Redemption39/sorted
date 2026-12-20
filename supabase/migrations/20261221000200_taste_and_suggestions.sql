-- Setup asks how the home eats, and Sorted suggests tomorrow (part 2 of the redesign).
--
-- 1. The home's diet (veg, Jain, egg, non-veg), a "no onion or garlic" switch, and the 3 to 5
--    dishes the cook makes often. Sorted only ever suggests dishes that fit the diet. None of
--    this is added to the cook's facts.
-- 2. A meal Sorted filled in is "suggested" until someone in the home says it looks good. The
--    cook still gets a suggested meal if nobody checks in time, so the day is never empty.
--    Sorted never fills a meal someone already picked, or one marked "not cooking".

alter table public.households
  add column if not exists diet text not null default 'veg' check (diet in ('veg', 'jain', 'egg', 'nonveg')),
  add column if not exists no_onion_garlic boolean not null default false,
  add column if not exists regulars text[] not null default '{}';
comment on column public.households.regulars is 'Catalog dish ids the cook makes often, picked at setup. Sorted suggests from these first.';

alter table public.meals add column if not exists suggested boolean not null default false;
comment on column public.meals.suggested is 'Filled in by Sorted and not yet checked by anyone in the home.';

create or replace function public.set_home_taste(p_household uuid, p_diet text, p_no_onion_garlic boolean, p_regulars text[])
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  if p_diet not in ('veg', 'jain', 'egg', 'nonveg') then
    raise exception 'Choose veg, Jain, egg or non-veg' using errcode = 'check_violation';
  end if;
  if cardinality(coalesce(p_regulars, '{}')) > 8 then
    raise exception 'Pick up to 8 dishes' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(coalesce(p_regulars, '{}')) r where not exists (select 1 from public.dishes d where d.id = r)) then
    raise exception 'Unknown dish' using errcode = 'check_violation';
  end if;
  update public.households
  set diet = p_diet, no_onion_garlic = coalesce(p_no_onion_garlic, false), regulars = coalesce(p_regulars, '{}')
  where id = p_household;
end;
$$;
revoke execute on function public.set_home_taste(uuid, text, boolean, text[]) from public, anon;
grant execute on function public.set_home_taste(uuid, text, boolean, text[]) to authenticated, service_role;

-- Sorted's suggestion for one meal. Leaves a meal alone if it already has dishes or is marked
-- "not cooking"; returns whether it filled it.
create or replace function public.suggest_meal(p_household uuid, p_date date, p_meal text, p_dishes jsonb)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_member(p_household);
  if exists (select 1 from public.meals m where m.household_id = p_household and m.date = p_date and m.meal = p_meal
             and (m.no_cooking is not null or exists (select 1 from public.meal_dishes d where d.meal_id = m.id))) then
    return false;
  end if;
  v_id := public.plan_meal(p_household, p_date, p_meal, p_dishes);
  update public.meals set suggested = true, picked_by = null where id = v_id;
  return true;
end;
$$;
revoke execute on function public.suggest_meal(uuid, date, text, jsonb) from public, anon;
grant execute on function public.suggest_meal(uuid, date, text, jsonb) to authenticated, service_role;

-- "Looks good": everything Sorted suggested for that day is now the home's choice.
create or replace function public.confirm_day(p_household uuid, p_date date)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  update public.meals set suggested = false, picked_by = coalesce(picked_by, private.my_member_id(p_household))
  where household_id = p_household and date = p_date and suggested;
end;
$$;
revoke execute on function public.confirm_day(uuid, date) from public, anon;
grant execute on function public.confirm_day(uuid, date) to authenticated, service_role;

-- A family member picking a meal by hand makes it theirs.
create or replace function private.unsuggest_on_pick()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.picked_by is not null and new.picked_by is distinct from old.picked_by then
    new.suggested := false;
  end if;
  return new;
end;
$$;
drop trigger if exists unsuggest_on_pick on public.meals;
create trigger unsuggest_on_pick before update of picked_by on public.meals
  for each row execute function private.unsuggest_on_pick();

-- The family's facts, as in 20261221000100, with the home's taste and each meal's "suggested".
create or replace function private.home_facts_core(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_me uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  return jsonb_build_object(
    'now', now(),
    'household', (select jsonb_build_object('id', h.id, 'name', h.name, 'house_code', h.house_code, 'eaters', h.eaters, 'setup_step', h.setup_step,
                                       'diet', h.diet, 'no_onion_garlic', h.no_onion_garlic, 'regulars', to_jsonb(h.regulars))
                  from public.households h where h.id = p_household),
    'cook', (select jsonb_build_object('id', c.id, 'name', l.cook_name, 'phone', c.phone, 'consent_at', l.consent_at,
                      'uses_app', cardinality(c.auth_user_ids) > 0)
             from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    'schedule', (select jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'second_arrives_at', to_char(l.second_arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                          'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals))
                 from public.links l where l.household_id = p_household and l.status = 'active'),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'people', private.people_for(p_household, m.date, m.meal), 'spice', m.spice,
        'keep_food', coalesce((select sum(n.count) from public.meal_notes n where n.household_id = p_household and n.date = m.date and n.meal = m.meal and n.kind = 'late'), 0),
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'made', d.made, 'ingredients', dm -> 'ingredients', 'left_out', dm -> 'left_out',
                                'base', private.dish_ingredients(d.dish_id, d.home_dish_id),
                                'changed', dm -> 'changed', 'this_meal_only', dm -> 'this_meal_only') order by d.position)
                            from public.meal_dishes d,
                                 lateral (select private.dish_for_meal(p_household, d.dish_id, d.home_dish_id, d.left_out, d.added) as dm) z
                            where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', private.member_name(m.picked_by), 'suggested', m.suggested,
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = p_household and m.date between v_today - 1 and v_today + 10), '[]'),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'status', s.status, 'for_date', s.for_date,
               'for_meals', to_jsonb(s.for_meals), 'needed_by', s.needed_by, 'source', s.source, 'added_by', s.added_by,
               'created_at', s.created_at, 'bought_at', s.bought_at, 'bought_by', private.member_name(s.bought_by))
             order by s.needed_by nulls last, s.created_at)
      from public.shopping_items s
      where s.household_id = p_household and s.removed_at is null and (s.bought_at is null or s.bought_at > now() - interval '3 days')), '[]'),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'body', e.body, 'created_at', e.created_at) order by e.created_at desc)
      from (select * from public.home_events where household_id = p_household order by created_at desc limit 30) e), '[]'),
    'last_cook_message_at', (select max(created_at) from public.messages where household_id = p_household and direction = 'in'),
    'pay', (select private.pay_facts(l.id) || jsonb_build_object('upi_id', case when l.consent_at is not null then c.upi_id end)
            from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    -- The family's side, part 2.
    'me', (select jsonb_build_object('id', m.id, 'username', m.username, 'role', m.role) from public.members m where m.id = v_me),
    -- Everyone in this home who uses the app, so a meal can show who is eating.
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.username) order by m.created_at)
      from public.members m where m.household_id = p_household and m.status = 'active'), '[]'),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'date', n.date, 'meal', n.meal, 'kind', n.kind, 'count', n.count,
               'member_id', n.member_id, 'by', private.member_name(n.member_id)) order by n.date, n.meal, n.created_at)
      from public.meal_notes n where n.household_id = p_household and n.date between v_today and v_today + 10), '[]'),
    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object('meal_id', f.meal_id, 'position', f.position, 'member_id', f.member_id,
               'by', private.member_name(f.member_id), 'rating', f.rating) order by f.created_at)
      from public.dish_feedback f join public.meals m on m.id = f.meal_id
      where f.household_id = p_household and m.date >= v_today - 7), '[]'),
    -- Dishes someone here said "not again" to, so picking can show it.
    'not_again', coalesce((
      select jsonb_agg(distinct f.dish_key) from public.dish_feedback f
      where f.household_id = p_household and f.rating = 'not_again' and f.created_at > now() - interval '60 days'), '[]'),
    'dish_changes', coalesce((
      select jsonb_agg(jsonb_build_object('dish_key', c.dish_key, 'left_out', to_jsonb(c.left_out), 'added', c.added))
      from public.dish_changes c where c.household_id = p_household), '[]'),
    'suggestions', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.date, 'meal', s.meal, 'dish_id', s.dish_id, 'home_dish_id', s.home_dish_id,
               'name', s.name, 'by', private.member_name(s.suggested_by), 'by_id', s.suggested_by, 'status', s.status,
               'decided_by', private.member_name(s.decided_by), 'created_at', s.created_at,
               'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'by', private.member_name(c.member_id), 'body', c.body, 'created_at', c.created_at) order by c.created_at)
                                     from public.suggestion_comments c where c.suggestion_id = s.id), '[]'))
             order by s.date, s.created_at)
      from public.suggestions s
      where s.household_id = p_household and s.status <> 'dropped' and s.date >= v_today
        and (s.status = 'open' or s.decided_at > now() - interval '2 days')), '[]'),
    'approvals', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', a.week_start, 'by', private.member_name(a.approved_by), 'at', a.approved_at) order by a.week_start)
      from public.week_approvals a where a.household_id = p_household and a.week_start >= v_today - 7), '[]'),
    'thanks', (select jsonb_build_object(
                 'this_month', count(*) filter (where t.day >= date_trunc('month', v_today)::date),
                 'mine_today', bool_or(t.member_id = v_me and t.day = v_today))
               from public.cook_thanks t where t.household_id = p_household)
  );
end;
$$;
revoke execute on function private.home_facts_core(uuid) from public, anon, authenticated;
