-- Away for a few days.
--
-- The owner: "someone can be out for multiple days; need a way to say so without removing their
-- name each day." Being out stays what it was, a row in meal_notes for one meal, so everything
-- that counts who eats (the cook's number, portions, the grocery list) follows with no change.
-- This only writes those rows for a whole stretch at once: every meal the cook makes, from
-- p_from up to the day before p_back. With p_away false it takes them out again ("Back now").
-- No new table.

create or replace function public.set_member_away(p_household uuid, p_member uuid, p_from date, p_back date, p_away boolean)
returns int language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_meals text[];
  v_date date;
  v_meal text;
  n int := 0;
begin
  perform private.require_member(p_household);
  if not exists (select 1 from public.members m where m.id = p_member and m.household_id = p_household and m.status = 'active') then
    raise exception 'That person is not in this home' using errcode = 'check_violation';
  end if;
  if p_from is null or p_back is null or p_back <= p_from then
    raise exception 'Pick the day they leave and the day they are back' using errcode = 'check_violation';
  end if;
  if p_from < v_today then raise exception 'That day has passed' using errcode = 'check_violation'; end if;
  if p_back > p_from + 31 then raise exception 'That is more than a month. Mark it in two goes' using errcode = 'check_violation'; end if;

  select l.meals into v_meals from public.links l where l.household_id = p_household and l.status = 'active' limit 1;
  if v_meals is null or cardinality(v_meals) = 0 then v_meals := array['lunch', 'dinner']; end if;

  v_date := p_from;
  while v_date < p_back loop
    foreach v_meal in array v_meals loop
      -- A meal already on the stove stays as it is.
      if exists (select 1 from public.meals m where m.household_id = p_household and m.date = v_date and m.meal = v_meal and m.started_at is not null) then
        continue;
      end if;
      if coalesce(p_away, false) then
        insert into public.meal_notes (household_id, date, meal, kind, count, member_id)
        values (p_household, v_date, v_meal, 'out', 1, p_member)
        on conflict (household_id, date, meal, kind, member_id) do nothing;
      else
        delete from public.meal_notes where household_id = p_household and date = v_date and meal = v_meal and kind = 'out' and member_id = p_member;
      end if;
      n := n + 1;
    end loop;
    v_date := v_date + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.set_member_away(uuid, uuid, date, date, boolean) from public, anon;
grant execute on function public.set_member_away(uuid, uuid, date, date, boolean) to authenticated, service_role;
