-- Today's day cards (22 Dec): cooked or not, and list rows the Zepto cart already covers.
--
-- 1. Cooked or not. Until now a meal only counted as cooked when the cook tapped done on WhatsApp;
--    if they didn't, it said "On the stove" for ever. After mealtime anyone at home can now answer
--    "Was it cooked?" (say_cooked). The answer is saved on the meal with who said it and when, and
--    can be taken back the same day (undo_cooked). The cook's own "done" always wins: the family
--    can't mark a meal not cooked once the cook said done. A meal marked not cooked doesn't count
--    as a day worked.
-- 2. Cart rows. A list row counts as in the cart (or ordered) when a Zepto cart line covers it: the
--    line made for that row, or a line added by hand for the same thing (same item, or same name).
--    When an order is paid, rows covered that way come off the list too. Before, a pack picked by
--    hand never cleared its list row, so "Okra is needed" stayed after okra was ordered.
-- 3. One-off: rows still open that an order paid in the last 3 days covered that way are marked
--    bought now.

alter table public.meals add column if not exists cooked_by uuid references public.members (id) on delete set null;
alter table public.meals add column if not exists not_cooked_at timestamptz;
alter table public.meals add column if not exists not_cooked_by uuid references public.members (id) on delete set null;
comment on column public.meals.cooked_by is 'Someone at home said it was cooked (cooked_at). Null when the cook said done.';
comment on column public.meals.not_cooked_at is 'Someone at home said this meal was not cooked.';

-- Does this cart line cover this list row? The line made for it, or one added by hand for the same thing.
create or replace function private.cart_line_covers(l public.zepto_cart_lines, s public.shopping_items)
returns boolean language sql immutable set search_path = ''
as $$
  select l.list_row = s.id
      or (l.list_row is null and s.bought_at is null and (
            (l.item_id is not null and l.item_id = s.item_id)
            or lower(trim(coalesce(l.wanted, ''))) = lower(trim(s.name))
            -- A pack picked by hand is named by Zepto ("Fresh Okra (Bhindi) 250 g"): the row's name as a whole word.
            or (length(trim(s.name)) >= 3
                and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(s.name), '([^[:alnum:] ])', '\\\1', 'g') || '\M'))));
$$;
revoke execute on function private.cart_line_covers(public.zepto_cart_lines, public.shopping_items) from public, anon, authenticated;

create or replace function public.say_cooked(p_household uuid, p_date date, p_meal text, p_cooked boolean)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_me uuid;
  m public.meals;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  select * into m from public.meals where household_id = p_household and date = p_date and meal = p_meal for update;
  if m.id is null or m.no_cooking is not null or not exists (select 1 from public.meal_dishes d where d.meal_id = m.id) then
    raise exception 'Nothing was planned for this meal' using errcode = 'check_violation';
  end if;
  if p_date > private.today_ist() then
    raise exception 'This meal hasn''t happened yet' using errcode = 'check_violation';
  end if;
  if m.cooked_at is not null and m.cooked_by is null then
    raise exception 'The cook already said this was cooked' using errcode = 'check_violation';
  end if;
  if p_cooked then
    update public.meals set cooked_at = now(), cooked_by = v_me, not_cooked_at = null, not_cooked_by = null where id = m.id;
  else
    update public.meals set cooked_at = null, cooked_by = null, not_cooked_at = now(), not_cooked_by = v_me where id = m.id;
  end if;
end;
$$;
revoke execute on function public.say_cooked(uuid, date, text, boolean) from public, anon;
grant execute on function public.say_cooked(uuid, date, text, boolean) to authenticated, service_role;

-- Take back what someone at home said, the same day. The cook's own "done" stays.
create or replace function public.undo_cooked(p_household uuid, p_date date, p_meal text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  update public.meals
  set cooked_at = case when cooked_by is not null then null else cooked_at end,
      cooked_by = null, not_cooked_at = null, not_cooked_by = null
  where household_id = p_household and date = p_date and meal = p_meal
    and (cooked_by is not null or not_cooked_at is not null)
    and (coalesce(cooked_at, not_cooked_at) at time zone 'Asia/Kolkata')::date = private.today_ist();
end;
$$;
revoke execute on function public.undo_cooked(uuid, date, text) from public, anon;
grant execute on function public.undo_cooked(uuid, date, text) to authenticated, service_role;

-- Paid: rows covered by a line added by hand come off the list too.
create or replace function public.zepto_srv_order_status(p_order uuid, p_status text, p_zepto_status text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare o public.zepto_orders;
begin
  select * into o from public.zepto_orders where id = p_order for update;
  if o.id is null or o.status <> 'awaiting_payment' then
    update public.zepto_orders set zepto_status = p_zepto_status where id = p_order;
    return;
  end if;
  update public.zepto_orders set status = p_status, zepto_status = p_zepto_status, paid_at = case when p_status = 'paid' then now() end where id = p_order;
  if p_status = 'paid' then
    update public.shopping_items s set bought_at = now(), bought_by = o.placed_by
    where s.household_id = o.household_id and s.bought_at is null and s.removed_at is null
      and exists (select 1 from public.zepto_cart_lines l where l.order_id = o.id and private.cart_line_covers(l, s));
    perform private.add_event(o.household_id, 'zepto',
      'Paid: Zepto is bringing ' || (select count(*) from public.zepto_cart_lines where order_id = o.id) || ' items',
      coalesce(o.placed_by_name, 'Someone at home') || ' paid ₹' || trim(to_char(o.total_paise / 100.0, 'FM99,99,990.##'), '.') || '. Zepto usually arrives in about 10 minutes.', 'zepto-paid-' || o.id);
  elsif p_status = 'failed' then
    update public.zepto_cart_lines l set order_id = null
    where l.order_id = o.id and not exists (select 1 from public.zepto_cart_lines x where x.household_id = l.household_id and x.variant_id = l.variant_id and x.order_id is null and x.removed_at is null);
  end if;
end;
$$;

-- A day counts as worked when something was cooked, not when it was only started and then marked not cooked.
create or replace function private.pay_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'monthly_inr', l.monthly_pay_inr,
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'days_worked', (select count(distinct m.date) from public.meals m
                        where m.household_id = l.household_id and m.date >= mo.m and m.date < (mo.m + interval '1 month')::date
                          and m.date >= (l.created_at at time zone 'Asia/Kolkata')::date
                          and (m.cooked_at is not null or (m.started_at is not null and m.not_cooked_at is null))),
        'leave_days', (select count(*) from unnest(l.leave_dates) d where d >= mo.m and d < (mo.m + interval '1 month')::date and d <= private.today_ist()),
        'amount_inr', coalesce(p.amount_inr, l.monthly_pay_inr),
        'method', p.method, 'paid_at', p.paid_at, 'received_at', p.received_at
      ) order by mo.m desc)
      from (select (date_trunc('month', private.today_ist()) - make_interval(months => g))::date as m from generate_series(0, 2) g) mo
      left join public.cook_payments p on p.household_id = l.household_id and p.cook_id = l.cook_id and p.month = mo.m
      where mo.m >= date_trunc('month', (l.created_at at time zone 'Asia/Kolkata')::date)::date or p.id is not null
    ), '[]'))
  from public.links l where l.id = p_link;
$$;
revoke execute on function private.pay_facts(uuid) from public, anon, authenticated;

-- One-off: open rows a recent paid order already covered.
update public.shopping_items s set bought_at = o.paid_at, bought_by = o.placed_by
from public.zepto_orders o
where o.household_id = s.household_id and o.status = 'paid' and o.paid_at > now() - interval '3 days'
  and s.bought_at is null and s.removed_at is null and s.created_at <= o.paid_at
  and exists (select 1 from public.zepto_cart_lines l where l.order_id = o.id and private.cart_line_covers(l, s));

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
      where m.household_id = p_household and m.date between v_today - 1 and v_today + 10), '[]'),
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
