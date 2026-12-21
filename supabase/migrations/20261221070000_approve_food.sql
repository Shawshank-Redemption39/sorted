-- A clear Approve for the food (21 Dec; order fixed the same evening: pick first, then approve).
--
-- 1. Picking never approves. A meal is approved only when someone in the home taps Approve for
--    its day (confirm_day; any member). That member is its approver (meals.approved_by). If
--    nobody approves before the cook's visit, the cook still gets the food: cooking never stops.
-- 2. Once approved, only the approver changes it. Anyone else asks: a change request that the
--    approver allows or keeps. The guard is in the database, so every way of changing a meal is
--    covered. The cook's side and Sorted's own jobs (no member) are never blocked, and neither is
--    anyone once the approver has left the home.
-- 3. The approver can take an approval back (unapprove_day) until the cook has checked the day.

alter table public.meals add column approved_by uuid references public.members (id) on delete set null;
alter table public.meals add column approved_at timestamptz;
comment on column public.meals.approved_by is 'Who tapped Approve for this meal''s day. Picking alone never sets it.';

-- Who approved a meal, if someone else must ask them first. Null: go ahead.
create or replace function private.approver_to_ask(m public.meals)
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid;
begin
  if m.approved_by is null then return null; end if;
  v_me := private.my_member_id(m.household_id);
  if v_me is null or v_me = m.approved_by then return null; end if;
  if not exists (select 1 from public.members x where x.id = m.approved_by and x.status = 'active') then return null; end if;
  return m.approved_by;
end;
$$;

create or replace function private.guard_approved_meal()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_meal public.meals;
  v_by uuid;
begin
  if tg_table_name = 'meals' then
    v_meal := old;
  else
    select * into v_meal from public.meals where id = coalesce(new.meal_id, old.meal_id);
    if not found then return coalesce(new, old); end if;
  end if;
  v_by := private.approver_to_ask(v_meal);
  if v_by is not null then
    raise exception '% approved this meal. Ask % to change it', private.member_name(v_by), private.member_name(v_by)
      using errcode = 'insufficient_privilege', hint = 'needs_approver';
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists guard_approved_meal on public.meals;
create trigger guard_approved_meal before update of no_cooking, picked_by on public.meals
  for each row execute function private.guard_approved_meal();
drop trigger if exists guard_approved_meal on public.meal_dishes;
create trigger guard_approved_meal before insert or update or delete on public.meal_dishes
  for each row execute function private.guard_approved_meal();

create table public.meal_change_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  dishes jsonb not null default '[]',        -- as plan_meal takes them
  names text[] not null default '{}',       -- what the dishes are called, to show
  no_cooking text check (no_cooking in ('eating_out', 'away', 'cook_leave', 'family_cooks')),
  asked_by uuid references public.members (id) on delete cascade,
  ask_to uuid references public.members (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'allowed', 'kept', 'dropped')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.meal_change_requests is 'Someone asks to change a meal another member approved. Only the approver allows or keeps it.';
create index meal_change_requests_home on public.meal_change_requests (household_id, date);
alter table public.meal_change_requests enable row level security;
revoke all on public.meal_change_requests from anon;
grant select on public.meal_change_requests to authenticated;
grant select, insert, update, delete on public.meal_change_requests to service_role;
create policy "members read their change requests" on public.meal_change_requests
  for select to authenticated using (private.is_member(household_id));

-- Ask the approver to change a meal. p_dishes as plan_meal takes them; or p_no_cooking.
create or replace function public.ask_meal_change(p_household uuid, p_date date, p_meal text, p_dishes jsonb, p_no_cooking text default null)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_meal public.meals;
  v_to uuid;
  v_me uuid;
  v_names text[];
  v_id uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  select * into v_meal from public.meals where household_id = p_household and date = p_date and meal = p_meal;
  if not found then raise exception 'Nothing is planned for this meal yet' using errcode = 'check_violation'; end if;
  if private.meal_locked(v_meal) then
    raise exception '% has already started cooking. This meal can''t be changed now', private.cook_name(p_household) using errcode = 'check_violation';
  end if;
  v_to := private.approver_to_ask(v_meal);
  if v_to is null then raise exception 'You can change this meal yourself' using errcode = 'check_violation'; end if;
  select coalesce(array_agg(coalesce(
           (select h.name from public.home_dishes h where h.id = (d ->> 'home_dish_id')::uuid and h.household_id = p_household),
           (select x.name from public.dishes x where x.id = d ->> 'dish_id')) order by o), '{}')
    into v_names
    from jsonb_array_elements(coalesce(p_dishes, '[]')) with ordinality as e(d, o);
  if p_no_cooking is null and (cardinality(v_names) = 0 or array_position(v_names, null) is not null) then
    raise exception 'Unknown dish' using errcode = 'check_violation';
  end if;
  -- A newer ask from the same person replaces their open one for this meal.
  update public.meal_change_requests set status = 'dropped', decided_at = now()
  where household_id = p_household and date = p_date and meal = p_meal and asked_by = v_me and status = 'open';
  insert into public.meal_change_requests (household_id, date, meal, dishes, names, no_cooking, asked_by, ask_to)
  values (p_household, p_date, p_meal, case when p_no_cooking is null then coalesce(p_dishes, '[]') else '[]' end,
          case when p_no_cooking is null then v_names else '{}' end, p_no_cooking, v_me, v_to)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.ask_meal_change(uuid, date, text, jsonb, text) from public, anon;
grant execute on function public.ask_meal_change(uuid, date, text, jsonb, text) to authenticated, service_role;

-- The approver allows the change (it is made, and stays approved by them) or keeps the meal.
create or replace function public.decide_meal_change(p_request uuid, p_allow boolean)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  r public.meal_change_requests;
  v_meal public.meals;
begin
  select * into r from public.meal_change_requests where id = p_request;
  if not found then raise exception 'That request is gone' using errcode = 'no_data_found'; end if;
  perform private.require_member(r.household_id);
  if r.status <> 'open' then raise exception 'This was already answered' using errcode = 'check_violation'; end if;
  select * into v_meal from public.meals where household_id = r.household_id and date = r.date and meal = r.meal;
  -- Only the person it was asked of, unless the meal has no approver now that others must ask.
  if private.my_member_id(r.household_id) is distinct from r.ask_to
     and (not found or private.approver_to_ask(v_meal) is not null) then
    raise exception 'Only % can answer this', private.member_name(r.ask_to) using errcode = 'insufficient_privilege';
  end if;
  if p_allow then
    if r.no_cooking is not null then
      perform public.set_no_cooking(r.household_id, r.date, r.meal, r.no_cooking);
    else
      perform public.plan_meal(r.household_id, r.date, r.meal, r.dishes);
    end if;
  end if;
  update public.meal_change_requests set status = case when p_allow then 'allowed' else 'kept' end, decided_at = now() where id = r.id;
end;
$$;
revoke execute on function public.decide_meal_change(uuid, boolean) from public, anon;
grant execute on function public.decide_meal_change(uuid, boolean) to authenticated, service_role;

-- Approve: the day's food, as it stands now, is the home's. Whoever taps it is the approver of
-- every meal of that day not yet approved. Picking alone never does this.
create or replace function public.confirm_day(p_household uuid, p_date date)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_me uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  update public.meals set suggested = false, picked_by = coalesce(picked_by, v_me)
  where household_id = p_household and date = p_date and suggested;
  update public.meals m set approved_by = v_me, approved_at = now()
  where m.household_id = p_household and m.date = p_date and m.approved_by is null
    and (m.no_cooking is not null or exists (select 1 from public.meal_dishes d where d.meal_id = m.id));
end;
$$;
revoke execute on function public.confirm_day(uuid, date) from public, anon;
grant execute on function public.confirm_day(uuid, date) to authenticated, service_role;

-- Take back your own approval of a day, until the cook has checked it. The dishes stay as they
-- are, waiting for an Approve again. Meals someone else approved stay as they are.
create or replace function public.unapprove_day(p_household uuid, p_date date)
returns int language plpgsql volatile security definer set search_path = ''
as $$
declare n int;
begin
  perform private.require_member(p_household);
  update public.meals m set approved_by = null, approved_at = null
  where m.household_id = p_household and m.date = p_date
    and m.approved_by = private.my_member_id(p_household) and m.checked_at is null and not private.meal_locked(m);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.unapprove_day(uuid, date) from public, anon;
grant execute on function public.unapprove_day(uuid, date) to authenticated, service_role;

-- The family's facts, as in 20261221040000, with each meal's approver id and the change requests.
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
