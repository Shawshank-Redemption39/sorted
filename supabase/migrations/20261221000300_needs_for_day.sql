-- After "Looks good", the family sees what the day's dishes need and taps "We have it" on
-- anything already at home. The rest goes on the list for that day (and so into the evening
-- Zepto cart, as before). This does not count as the day's check: the cook still checks on the
-- next visit, and anything short then is added too.

create or replace function public.add_for_day(p_household uuid, p_date date, p_items jsonb, p_needed_by timestamptz)
returns int language plpgsql volatile security definer set search_path = ''
as $$
declare
  x jsonb;
  n int := 0;
  v_me text := private.member_name(private.my_member_id(p_household));
begin
  perform private.require_member(p_household);
  if p_date < private.today_ist() then
    raise exception 'That day has passed' using errcode = 'check_violation';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if coalesce(trim(x ->> 'name'), '') = '' and coalesce(x ->> 'item_id', '') = '' then continue; end if;
    perform private.add_needed(p_household, nullif(x ->> 'item_id', ''), x ->> 'name', 'out', p_date,
      coalesce((select array_agg(m) from jsonb_array_elements_text(coalesce(x -> 'for_meals', '[]')) m), '{}'),
      p_needed_by, 'family', v_me);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.add_for_day(uuid, date, jsonb, timestamptz) from public, anon;
grant execute on function public.add_for_day(uuid, date, jsonb, timestamptz) to authenticated, service_role;
