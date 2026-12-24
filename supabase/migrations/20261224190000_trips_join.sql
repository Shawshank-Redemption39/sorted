-- Trips of one person: a trip that only touches another (back on the day the next one starts)
-- leaves it alone. A trip that overlaps another joins it: the earlier first day is kept and the
-- new "back on" day is taken, so a trip can be made longer or shorter without losing its start.
create or replace function public.set_member_away(p_household uuid, p_member uuid, p_from date, p_back date)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_from date := p_from;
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

  for t in select * from public.member_away where household_id = p_household and member_id = p_member and from_date < p_back and back_date > p_from loop
    v_from := least(v_from, t.from_date);
    perform private.mark_out(p_household, p_member, greatest(v_today, t.from_date), t.back_date, false);
    delete from public.member_away where id = t.id;
  end loop;
  insert into public.member_away (household_id, member_id, from_date, back_date, created_by)
  values (p_household, p_member, v_from, p_back, private.my_member_id(p_household)) returning id into v_id;
  perform private.mark_out(p_household, p_member, greatest(v_today, v_from), p_back, true);
  return v_id;
end;
$$;
revoke execute on function public.set_member_away(uuid, uuid, date, date) from public, anon;
grant execute on function public.set_member_away(uuid, uuid, date, date) to authenticated, service_role;
