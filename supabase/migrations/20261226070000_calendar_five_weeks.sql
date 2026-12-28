-- Meals has a calendar now: food, guests and people away can be added up to five weeks ahead, so the facts
-- reach that far (it was 10 days). The cook is told of those days when the home's name is sent.
-- Re-declares private.home_facts_core (see CLAUDE.md) with those two dates changed; nothing else.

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
                                 lateral (select private.dish_for_meal(p_household, d.dish_id, d.home_dish_id, d.left_out, d.added) as dm offset 0) z
                            where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', private.member_name(m.picked_by), 'picked_by_id', m.picked_by, 'suggested', m.suggested,
        'approved_by_id', m.approved_by, 'approved_by', private.member_name(m.approved_by), 'approved_at', m.approved_at,
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at,
        'cooked_by', private.member_name(m.cooked_by), 'not_cooked_at', m.not_cooked_at, 'not_cooked_by', private.member_name(m.not_cooked_by)
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = p_household and m.date between v_today - 1 and v_today + 34), '[]'),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'status', s.status, 'for_date', s.for_date,
               'for_meals', to_jsonb(s.for_meals), 'needed_by', s.needed_by, 'source', s.source, 'added_by', s.added_by,
               'created_at', s.created_at, 'bought_at', s.bought_at, 'bought_by', private.member_name(s.bought_by),
               'in_cart', exists (select 1 from public.zepto_cart_lines l where l.household_id = p_household and private.cart_line_covers(l, s) and l.order_id is null and l.removed_at is null),
               'ordered', exists (select 1 from public.zepto_cart_lines l join public.zepto_orders o on o.id = l.order_id
                                  where l.household_id = p_household and private.cart_line_covers(l, s) and o.status = 'awaiting_payment'))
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
      from public.meal_notes n where n.household_id = p_household and n.date between v_today and v_today + 34), '[]'),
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
    -- Changes someone asked for on food another person approved: open ones, and answers from the last 2 days.
    'change_requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'date', r.date, 'meal', r.meal, 'names', to_jsonb(r.names), 'no_cooking', r.no_cooking,
               'asked_by', private.member_name(r.asked_by), 'asked_by_id', r.asked_by,
               'ask_to', private.member_name(r.ask_to), 'ask_to_id', r.ask_to,
               'status', r.status, 'decided_at', r.decided_at, 'created_at', r.created_at) order by r.created_at)
      from public.meal_change_requests r
      where r.household_id = p_household and r.date >= v_today
        and (r.status = 'open' or r.decided_at > now() - interval '2 days')), '[]'),
    'thanks', (select jsonb_build_object(
                 'this_month', count(*) filter (where t.day >= date_trunc('month', v_today)::date),
                 'mine_today', bool_or(t.member_id = v_me and t.day = v_today))
               from public.cook_thanks t where t.household_id = p_household)
  );
end;
$$;
revoke execute on function private.home_facts_core(uuid) from public, anon, authenticated;
