-- The cook made a later day's dish today (app feedback, 24 December: tomorrow's aloo paratha was
-- cooked today). The two meals change places, so the plan says what was really cooked and the
-- dish that wasn't made is still coming.
--
-- The two rows swap their day and meal. Everything that hangs on a meal's id (its dishes, who
-- approved it, its "this meal only" changes, ratings) moves with the dish. What belongs to the
-- day stays with the day: the cook's visit (menu sent, started, cooked), and who is eating,
-- which is kept by date in meal_notes. The dish that moved to the later day is checked again.
-- Open grocery rows for exactly one of the two meals move with their dish.
--
-- Only the bot calls it, after the cook's own tap. No new table.

create or replace function public.bot_swap_meals(p_household uuid, p_today uuid, p_other uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  a public.meals;  -- today's meal: planned, marked cooked, but its dishes were not made
  b public.meals;  -- the later meal whose dishes she made today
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

  -- (household, date, meal) is unique, so one row steps aside first.
  update public.meals set date = date '1900-01-01' where id = a.id;
  -- The dishes she made take today's place, with today's visit.
  update public.meals set
    date = a.date, meal = a.meal,
    with_cook_at = a.with_cook_at, menu_sent_at = a.menu_sent_at, started_at = a.started_at, cooked_at = a.cooked_at,
    cooked_by = a.cooked_by, not_cooked_at = a.not_cooked_at, not_cooked_by = a.not_cooked_by,
    check_sent_at = a.check_sent_at, checked_at = a.checked_at, checked_by = a.checked_by
  where id = b.id;
  -- The dishes she didn't make wait for the later day, to be sent and checked afresh.
  update public.meals set
    date = b.date, meal = b.meal,
    with_cook_at = null, menu_sent_at = null, started_at = null, cooked_at = null,
    cooked_by = null, not_cooked_at = null, not_cooked_by = null,
    check_sent_at = null, checked_at = null, checked_by = null
  where id = a.id;

  -- Open grocery rows for exactly one of the two meals follow their dish.
  update public.shopping_items s set
    for_date = case when s.for_date = a.date then b.date else a.date end,
    for_meals = case when s.for_date = a.date then array[b.meal] else array[a.meal] end,
    needed_by = case when s.for_date = a.date then s.needed_by + make_interval(days => v_days) else s.needed_by - make_interval(days => v_days) end
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null
    and ((s.for_date = a.date and s.for_meals = array[a.meal]) or (s.for_date = b.date and s.for_meals = array[b.meal]));
end;
$$;

revoke execute on function public.bot_swap_meals(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_swap_meals(uuid, uuid, uuid) to service_role;
