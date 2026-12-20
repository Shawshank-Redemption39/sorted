-- The cook's visit message (part 1 of the redesign).
--
-- 1. A cook can come twice a day: lunch, then dinner. links.second_arrives_at is the second
--    visit's time; empty means one visit a day, as before. The family sets it once.
-- 2. "How much to make": each dish's ingredients now carry rough grams for 4 people (from
--    items.grams_lot / grams_little / grams_piece and the recipe's amount), the shelf, the
--    grams of one piece, and whether it is counted in pieces. The engines scale this to the
--    number eating and say it in kitchen words ("1½ cup rajma", "18 roti"). The cook sees
--    these rough amounts in the visit message; nothing about money or the list is added.

alter table public.links add column if not exists second_arrives_at time;
comment on column public.links.second_arrives_at is 'The cook''s second visit of the day (dinner), or null for one visit a day.';

create or replace function public.set_cook_second_visit(p_household uuid, p_at time)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_first time;
begin
  perform private.require_member(p_household);
  select arrives_at into v_first from public.links where household_id = p_household and status = 'active';
  if not found then
    raise exception 'Add your cook first' using errcode = 'check_violation';
  end if;
  if p_at is not null and v_first is not null and p_at <= v_first then
    raise exception 'The second visit must be after the first one' using errcode = 'check_violation';
  end if;
  update public.links set second_arrives_at = p_at where household_id = p_household and status = 'active';
end;
$$;
revoke execute on function public.set_cook_second_visit(uuid, time) from public, anon;
grant execute on function public.set_cook_second_visit(uuid, time) to authenticated, service_role;

-- A dish's main ingredients, now with rough amounts for 4 people.
create or replace function private.dish_ingredients(p_dish text, p_home_dish uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when p_dish is not null then
    coalesce((
      select jsonb_agg(jsonb_build_object('item_id', i.id, 'name', i.name, 'names', to_jsonb(i.names),
               'shelf', i.shelf,
               'grams4', case ri.amount_kind when 'lot' then i.grams_lot when 'little' then i.grams_little
                                             when 'count' then ri.amount_count * i.grams_piece end,
               'piece_g', i.grams_piece,
               'counted', i.tracked_as = 'count') order by i.shelf, i.name)
      from public.recipes r
      join public.recipe_ingredients ri on ri.recipe_id = r.id and ri.role = 'main'
      join public.items i on i.id = ri.item_id and not i.assumed_present
      where r.catalog_key = p_dish), '[]')
  else
    coalesce((
      select jsonb_agg(jsonb_build_object('item_id', x ->> 'item_id', 'name', x ->> 'name',
               'names', coalesce((select to_jsonb(i.names) from public.items i where i.id = x ->> 'item_id'), '[]'::jsonb)) order by ord)
      from public.home_dishes hd, jsonb_array_elements(hd.ingredients) with ordinality as e(x, ord)
      where hd.id = p_home_dish), '[]')
  end;
$$;

-- Both facts functions, as in 20261220001800, with the second visit in the schedule.
create or replace function private.cook_home_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'household', jsonb_build_object('id', h.id, 'name', h.name, 'eaters', h.eaters),
    'cook', jsonb_build_object('id', l.cook_id, 'name', l.cook_name, 'consent_at', l.consent_at),
    'schedule', jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'second_arrives_at', to_char(l.second_arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                  'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals)),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'people', private.people_for(h.id, m.date, m.meal), 'spice', m.spice,
        'keep_food', coalesce((select sum(n.count) from public.meal_notes n where n.household_id = h.id and n.date = m.date and n.meal = m.meal and n.kind = 'late'), 0),
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'name_hi', (select x.name_hi from public.dishes x where x.id = d.dish_id), 'made', d.made,
                                'ingredients', dm -> 'ingredients', 'left_out', dm -> 'left_out') order by d.position)
                            from public.meal_dishes d,
                                 lateral (select private.dish_for_meal(h.id, d.dish_id, d.home_dish_id, d.left_out, d.added) as dm) z
                            where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', null,
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at,
        'supplies', coalesce((select jsonb_agg(jsonb_build_object('item_id', s.item_id, 'name', s.name, 'status', s.status, 'bought', s.bought_at is not null) order by s.created_at, s.name)
                              from public.shopping_items s
                              where s.household_id = h.id and s.removed_at is null and s.for_date = m.date and m.meal = any (s.for_meals)), '[]')
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = h.id and m.date between private.today_ist() - 1 and private.today_ist() + 10), '[]'),
    'pay', private.pay_facts(l.id),
    'kind_words', private.kind_words(l.id)
  )
  from public.links l join public.households h on h.id = l.household_id
  where l.id = p_link;
$$;
revoke execute on function private.cook_home_facts(uuid) from public, anon, authenticated;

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
    'household', (select jsonb_build_object('id', h.id, 'name', h.name, 'house_code', h.house_code, 'eaters', h.eaters, 'setup_step', h.setup_step)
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
        'picked_at', m.picked_at, 'picked_by', private.member_name(m.picked_by),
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
