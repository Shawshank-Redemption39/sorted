-- One-off, asked for on 21 Dec: take Aryan out of house "3397". The earlier try
-- (20261221080000) looked for 3397 in the house code; the house is named with 3397 instead
-- ("test 3397"). Runs only where such a house exists (the live database), and only when exactly
-- one Aryan is in it; otherwise it stops the deploy rather than guess.
do $$
declare
  v_homes int;
  v_ids uuid[];
begin
  select count(*) into v_homes from public.households where name ilike '%3397%';
  if v_homes = 0 then return; end if;
  select array_agg(m.id) into v_ids
  from public.members m join public.households h on h.id = m.household_id
  where h.name ilike '%3397%' and m.status <> 'removed' and lower(trim(m.username)) like 'aryan%';
  if coalesce(cardinality(v_ids), 0) = 0 then return; end if; -- already out
  if cardinality(v_ids) > 1 then
    raise exception 'Expected one Aryan in the house named with 3397, found %: %', cardinality(v_ids),
      (select string_agg(format('%s / %s / %s / %s / joined %s', h.name, m.username, m.role, m.status, to_char(m.created_at, 'DD Mon HH24:MI')), '; ')
       from public.members m join public.households h on h.id = m.household_id where m.id = any (v_ids));
  end if;
  update public.members set status = 'removed', role = 'member', auth_user_ids = '{}' where id = v_ids[1];
end;
$$;
