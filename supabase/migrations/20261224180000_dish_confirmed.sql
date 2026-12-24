-- The cook confirms each dish by name (app feedback, 24 December: two dishes with alike names were
-- mixed up). The yes is kept on the dish itself, so a dish that is changed starts unconfirmed
-- again: picking rewrites a meal's dish rows.

alter table public.meal_dishes add column confirmed_at timestamptz;
alter table public.meals add column swapped_with uuid references public.meals (id) on delete set null;
comment on column public.meal_dishes.confirmed_at is 'The cook said yes to this dish by name, on WhatsApp or in the cook''s app.';

-- p_position null: every dish of the meal (used to clear a meal that moved to another day).
create or replace function public.bot_dish_confirmed(p_household uuid, p_meal uuid, p_position int, p_confirmed boolean)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.meal_dishes d set confirmed_at = case when p_confirmed then coalesce(d.confirmed_at, now()) end
  where d.meal_id = p_meal and (p_position is null or d.position = p_position)
    and exists (select 1 from public.meals m where m.id = p_meal and m.household_id = p_household);
$$;
revoke execute on function public.bot_dish_confirmed(uuid, uuid, int, boolean) from public, anon, authenticated;
grant execute on function public.bot_dish_confirmed(uuid, uuid, int, boolean) to service_role;

-- Each dish of each meal, with when the cook confirmed it.
create or replace function private.with_confirmed(p_meals jsonb)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when jsonb_typeof(p_meals) <> 'array' then p_meals else coalesce((
    select jsonb_agg(
      case when jsonb_typeof(e -> 'dishes') = 'array' and e ->> 'id' is not null then
        jsonb_set(e || jsonb_build_object('swapped_with', (select x.swapped_with from public.meals x where x.id = (e ->> 'id')::uuid)), '{dishes}', coalesce((
          select jsonb_agg(d || jsonb_build_object('confirmed_at',
                   (select md.confirmed_at from public.meal_dishes md where md.meal_id = (e ->> 'id')::uuid and md.position = (d ->> 'position')::int)) order by o2)
          from jsonb_array_elements(e -> 'dishes') with ordinality as t2(d, o2)), '[]'::jsonb))
      else e end order by o)
    from jsonb_array_elements(p_meals) with ordinality as t(e, o)), '[]'::jsonb) end;
$$;
revoke execute on function private.with_confirmed(jsonb) from public, anon, authenticated;

create or replace function public.home_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := private.home_facts_core(p_household);
begin
  if jsonb_typeof(f -> 'household') = 'object' then
    f := jsonb_set(f, '{household,created_at}', coalesce(
      (select to_jsonb(h.created_at) from public.households h where h.id = p_household), 'null'::jsonb));
    f := f || jsonb_build_object('away', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'member_id', a.member_id, 'name', m.username, 'from', a.from_date, 'back', a.back_date) order by a.from_date)
      from public.member_away a join public.members m on m.id = a.member_id
      where a.household_id = p_household and a.back_date > private.today_ist()), '[]'::jsonb));
  end if;
  if jsonb_typeof(f -> 'meals') = 'array' then
    f := jsonb_set(f, '{meals}', private.with_confirmed(f -> 'meals'));
  end if;
  if jsonb_typeof(f -> 'cook') = 'object' then
    f := jsonb_set(f, '{cook,gender}', coalesce(
      (select to_jsonb(l.cook_gender) from public.links l where l.household_id = p_household and l.status = 'active' limit 1), 'null'::jsonb));
    f := jsonb_set(f, '{cook,language}', coalesce(
      (select to_jsonb(c.language) from public.cooks c where c.id = (f -> 'cook' ->> 'id')::uuid), '"hinglish"'::jsonb));
  end if;
  if jsonb_typeof(f -> 'list') = 'array' then
    f := jsonb_set(f, '{list}', coalesce((
      select jsonb_agg(e || jsonb_build_object('waiting', s.id is not null and s.approved_at is null) order by t.ord)
      from jsonb_array_elements(f -> 'list') with ordinality as t(e, ord)
      left join public.shopping_items s on s.id = (e ->> 'id')::uuid), '[]'::jsonb));
  end if;
  return f;
end;
$$;
revoke execute on function public.home_facts(uuid) from public, anon;
grant execute on function public.home_facts(uuid) to authenticated, service_role;

-- The cook's side: the same, for the homes she said Haan for. Nothing else about a home is added.
create or replace function public.cook_facts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cook public.cooks;
begin
  select * into v_cook from public.cooks c where c.id = private.my_cook_id();
  if v_cook.id is null then return null; end if;
  return jsonb_build_object(
    'now', now(),
    'cook', jsonb_build_object('id', v_cook.id, 'language', v_cook.language, 'read_aloud', v_cook.read_aloud,
                               'upi_id', v_cook.upi_id, 'phone_tail', right(v_cook.phone, 3)),
    'homes', coalesce((select jsonb_agg(x.f || jsonb_build_object('meals', private.with_confirmed(x.f -> 'meals')) order by x.arrives_at, x.created_at)
                       from (select private.cook_home_facts(l.id) as f, l.arrives_at, l.created_at
                             from public.links l
                             where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is not null
                             offset 0) x), '[]'),  -- offset 0: each home's facts are worked out once
    'pending', coalesce((select jsonb_agg(jsonb_build_object('household_id', h.id, 'name', h.name) order by l.created_at)
                         from public.links l join public.households h on h.id = l.household_id
                         where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is null), '[]')
  );
end;
$$;

-- ---------- Swapping two days, so a wrong tap can be put right ----------
-- The meal now in today's place remembers the one it changed places with. A second choice first
-- puts that one back, then swaps with the new choice; choosing the original again only undoes it.

comment on column public.meals.swapped_with is 'Today only: the cook made this meal''s dishes (planned for a later day); the meal named here took its day.';

create or replace function private.swap_rows(p_household uuid, p_today uuid, p_other uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  a public.meals;  -- in today's place
  b public.meals;  -- the later meal
  v_today date := private.today_ist();
  v_days int;
begin
  select * into a from public.meals where id = p_today and household_id = p_household for update;
  select * into b from public.meals where id = p_other and household_id = p_household for update;
  if a.id is null or b.id is null then raise exception 'These meals are not in this home.'; end if;
  if a.date <> v_today then raise exception 'Only today''s meal can change places.'; end if;
  if b.date <= v_today or b.date > v_today + 7 then raise exception 'The other meal must be in the coming week.'; end if;
  if b.started_at is not null or b.cooked_at is not null or b.no_cooking is not null then raise exception 'That meal can no longer be moved.'; end if;
  if not exists (select 1 from public.meal_dishes d where d.meal_id = b.id) then raise exception 'That meal has no dishes.'; end if;
  v_days := b.date - a.date;

  update public.meals set date = date '1900-01-01' where id = a.id;
  update public.meals set
    date = a.date, meal = a.meal,
    with_cook_at = a.with_cook_at, menu_sent_at = a.menu_sent_at, started_at = a.started_at, cooked_at = a.cooked_at,
    cooked_by = a.cooked_by, not_cooked_at = a.not_cooked_at, not_cooked_by = a.not_cooked_by,
    check_sent_at = a.check_sent_at, checked_at = a.checked_at, checked_by = a.checked_by
  where id = b.id;
  update public.meals set
    date = b.date, meal = b.meal,
    with_cook_at = null, menu_sent_at = null, started_at = null, cooked_at = null,
    cooked_by = null, not_cooked_at = null, not_cooked_by = null,
    check_sent_at = null, checked_at = null, checked_by = null
  where id = a.id;
  -- The dish that moved to the later day is confirmed afresh there.
  update public.meal_dishes set confirmed_at = null where meal_id = a.id;

  update public.shopping_items s set
    for_date = case when s.for_date = a.date then b.date else a.date end,
    for_meals = case when s.for_date = a.date then array[b.meal] else array[a.meal] end,
    needed_by = case when s.for_date = a.date then s.needed_by + make_interval(days => v_days) else s.needed_by - make_interval(days => v_days) end
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null
    and ((s.for_date = a.date and s.for_meals = array[a.meal]) or (s.for_date = b.date and s.for_meals = array[b.meal]));
end;
$$;
revoke execute on function private.swap_rows(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.bot_swap_meals(p_household uuid, p_today uuid, p_other uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today uuid := p_today;
  v_orig uuid;
begin
  select m.swapped_with into v_orig from public.meals m where m.id = p_today and m.household_id = p_household;
  if v_orig is not null then
    -- A second choice: first put back what the first one moved.
    perform private.swap_rows(p_household, p_today, v_orig);
    update public.meals set swapped_with = null where id in (p_today, v_orig);
    if p_other = v_orig then return; end if;
    v_today := v_orig;
  end if;
  perform private.swap_rows(p_household, v_today, p_other);
  update public.meals set swapped_with = v_today where id = p_other;
end;
$$;
revoke execute on function public.bot_swap_meals(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_swap_meals(uuid, uuid, uuid) to service_role;

-- A new trip's dates win over the trips of the same person they overlap, so a trip can be shortened.
create or replace function public.set_member_away(p_household uuid, p_member uuid, p_from date, p_back date)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  t public.member_away;
  v_id uuid;
begin
  if not private.is_member(p_household) then raise exception 'You are not in this home.'; end if;
  if not exists (select 1 from public.members where id = p_member and household_id = p_household and status = 'active') then
    raise exception 'That person is not in this home.';
  end if;
  if p_from is null or p_back is null or p_back <= p_from then raise exception 'Pick the day they are back, after the first day away.'; end if;
  if p_from < v_today then raise exception 'That day has passed.'; end if;
  if p_back > p_from + 31 then raise exception 'A month at most. Mark the rest later.'; end if;

  for t in select * from public.member_away where household_id = p_household and member_id = p_member and from_date <= p_back and back_date >= p_from loop
    perform private.mark_out(p_household, p_member, greatest(v_today, t.from_date), t.back_date, false);
    delete from public.member_away where id = t.id;
  end loop;
  insert into public.member_away (household_id, member_id, from_date, back_date, created_by)
  values (p_household, p_member, p_from, p_back, private.my_member_id(p_household)) returning id into v_id;
  perform private.mark_out(p_household, p_member, p_from, p_back, true);
  return v_id;
end;
$$;
