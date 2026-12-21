-- One-off, chosen on 21 Dec: in house "3397", remove the admin named just "Aryan" (joined 21 Dec,
-- 2:57 PM). "Aryan Mithiborwala" stays. Runs only where that house exists, and only when exactly
-- one such Aryan is there; if they are already out it does nothing.
do $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from public.households where btrim(name) = '3397') then return; end if;
  select array_agg(m.id) into v_ids
  from public.members m join public.households h on h.id = m.household_id
  where btrim(h.name) = '3397' and m.status <> 'removed' and lower(btrim(m.username)) = 'aryan';
  if coalesce(cardinality(v_ids), 0) = 0 then return; end if;
  if cardinality(v_ids) > 1 then
    raise exception 'Expected one member named exactly Aryan in house 3397, found %', cardinality(v_ids);
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = v_ids[1];
end;
$$;
