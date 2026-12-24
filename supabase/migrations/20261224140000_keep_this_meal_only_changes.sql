-- Picking a meal again wrote its dishes afresh, so "leave the onion out, this meal only" was lost
-- when someone added a dish to that meal, and the cook was told the usual recipe. A dish that
-- stays in the meal now keeps its change. Only that part of plan_meal is new.
create or replace function public.plan_meal(p_household uuid, p_date date, p_meal text, p_dishes jsonb)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_meal public.meals;
  d jsonb;
  pos int := 0;
  v_name text;
  v_kept jsonb;
begin
  perform private.require_member(p_household);
  if p_date < private.today_ist() then
    raise exception 'That day has passed' using errcode = 'check_violation';
  end if;
  insert into public.meals (household_id, date, meal) values (p_household, p_date, p_meal)
  on conflict (household_id, date, meal) do update set updated_at = now()
  returning * into v_meal;
  if private.meal_locked(v_meal) then
    raise exception '% has already started cooking. This meal can''t be changed now', private.cook_name(p_household) using errcode = 'check_violation';
  end if;

  -- What was left out or added for this meal only, by dish: a dish that stays in the meal keeps it.
  select coalesce(jsonb_object_agg(coalesce('d:' || x.dish_id, 'h:' || x.home_dish_id), jsonb_build_object('left_out', to_jsonb(x.left_out), 'added', x.added)), '{}')
    into v_kept
    from public.meal_dishes x where x.meal_id = v_meal.id and x.left_out is not null;

  delete from public.meal_dishes where meal_id = v_meal.id;
  for d in select * from jsonb_array_elements(coalesce(p_dishes, '[]')) loop
    if d ? 'home_dish_id' and d ->> 'home_dish_id' is not null then
      select name into v_name from public.home_dishes where id = (d ->> 'home_dish_id')::uuid and household_id = p_household;
      if v_name is null then raise exception 'Unknown dish' using errcode = 'check_violation'; end if;
      insert into public.meal_dishes (meal_id, position, home_dish_id, name) values (v_meal.id, pos, (d ->> 'home_dish_id')::uuid, v_name);
    else
      select name into v_name from public.dishes where id = d ->> 'dish_id';
      if v_name is null then raise exception 'Unknown dish' using errcode = 'check_violation'; end if;
      insert into public.meal_dishes (meal_id, position, dish_id, name) values (v_meal.id, pos, d ->> 'dish_id', v_name);
    end if;
    pos := pos + 1;
  end loop;
  update public.meal_dishes x
  set left_out = array(select jsonb_array_elements_text(k.value -> 'left_out')), added = nullif(k.value -> 'added', 'null')
  from jsonb_each(v_kept) k
  where x.meal_id = v_meal.id and coalesce('d:' || x.dish_id, 'h:' || x.home_dish_id) = k.key;

  update public.meals
  set picked_at = now(), picked_by = private.my_member_id(p_household), no_cooking = null
  where id = v_meal.id;
  return v_meal.id;
end;
$$;
