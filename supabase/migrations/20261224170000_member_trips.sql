-- Away for a few days, kept as a trip. The first version guessed a trip back from the "out"
-- notes, so ending one trip wiped the next, the line vanished on a trip's last day, and one
-- meal tapped back in hid the whole trip. A trip is now its own row; the out notes it writes
-- are unchanged, so the number the cook sees still follows.

create table public.member_away (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  from_date date not null,
  back_date date not null,          -- the first day they eat at home again
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  check (back_date > from_date)
);
create index member_away_home on public.member_away (household_id, back_date);
alter table public.member_away enable row level security;
create policy "members read their home's trips" on public.member_away
  for select to authenticated using (private.is_member(household_id));
revoke all on public.member_away from public, anon, authenticated;
grant select on public.member_away to authenticated;
grant all on public.member_away to service_role;

-- Out of (or back in) every meal the cook makes on [p_from, p_back). Meals already being cooked are left alone.
create or replace function private.mark_out(p_household uuid, p_member uuid, p_from date, p_back date, p_out boolean)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_meals text[];
  d date;
  m text;
begin
  select coalesce((select l.meals from public.links l where l.household_id = p_household and l.status = 'active' limit 1), array['lunch', 'dinner']) into v_meals;
  for d in select generate_series(p_from, p_back - 1, interval '1 day')::date loop
    foreach m in array v_meals loop
      continue when exists (select 1 from public.meals x where x.household_id = p_household and x.date = d and x.meal = m and x.started_at is not null);
      if p_out then
        insert into public.meal_notes (household_id, date, meal, kind, member_id)
        values (p_household, d, m, 'out', p_member)
        on conflict (household_id, date, meal, kind, member_id) do nothing;
      else
        delete from public.meal_notes where household_id = p_household and date = d and meal = m and kind = 'out' and member_id = p_member;
      end if;
    end loop;
  end loop;
end;
$$;
revoke execute on function private.mark_out(uuid, uuid, date, date, boolean) from public, anon, authenticated;

-- Mark a trip. Trips of the same person that touch or overlap become one.
drop function if exists public.set_member_away(uuid, uuid, date, date, boolean);
create or replace function public.set_member_away(p_household uuid, p_member uuid, p_from date, p_back date)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_from date := p_from;
  v_back date := p_back;
  v_id uuid;
begin
  if not private.is_member(p_household) then raise exception 'You are not in this home.'; end if;
  if not exists (select 1 from public.members where id = p_member and household_id = p_household and status = 'active') then
    raise exception 'That person is not in this home.';
  end if;
  if p_from is null or p_back is null or p_back <= p_from then raise exception 'Pick the day they are back, after the first day away.'; end if;
  if p_from < v_today then raise exception 'That day has passed.'; end if;
  if p_back > p_from + 31 then raise exception 'A month at most. Mark the rest later.'; end if;

  select least(v_from, min(from_date)), greatest(v_back, max(back_date)) into v_from, v_back
  from public.member_away where household_id = p_household and member_id = p_member and from_date <= p_back and back_date >= p_from;
  v_from := coalesce(v_from, p_from);
  v_back := coalesce(v_back, p_back);
  delete from public.member_away where household_id = p_household and member_id = p_member and from_date <= p_back and back_date >= p_from;
  insert into public.member_away (household_id, member_id, from_date, back_date, created_by)
  values (p_household, p_member, v_from, v_back, private.my_member_id(p_household)) returning id into v_id;
  perform private.mark_out(p_household, p_member, p_from, p_back, true);
  return v_id;
end;
$$;
revoke execute on function public.set_member_away(uuid, uuid, date, date) from public, anon;
grant execute on function public.set_member_away(uuid, uuid, date, date) to authenticated, service_role;

-- "Back now" (or "Not going after all" before it starts): this trip only, from today on.
create or replace function public.end_member_away(p_household uuid, p_trip uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  t public.member_away;
  v_today date := private.today_ist();
begin
  if not private.is_member(p_household) then raise exception 'You are not in this home.'; end if;
  select * into t from public.member_away where id = p_trip and household_id = p_household;
  if t.id is null then return; end if;
  perform private.mark_out(p_household, t.member_id, greatest(v_today, t.from_date), t.back_date, false);
  if v_today <= t.from_date then
    delete from public.member_away where id = t.id;
  else
    update public.member_away set back_date = v_today where id = t.id;
  end if;
end;
$$;
revoke execute on function public.end_member_away(uuid, uuid) from public, anon;
grant execute on function public.end_member_away(uuid, uuid) to authenticated, service_role;

-- Someone who leaves the home, or is removed, is no longer out of coming meals: the cook's number is the home's again.
create or replace function private.clear_outs_on_leaving()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status <> 'active' and old.status = 'active' then
    delete from public.meal_notes where household_id = new.household_id and member_id = new.id and kind = 'out' and date >= private.today_ist();
    delete from public.member_away where member_id = new.id;
  end if;
  return new;
end;
$$;
create trigger members_clear_outs after update of status on public.members
  for each row execute function private.clear_outs_on_leaving();

-- home_facts(): the trips still running or coming, with each person's name.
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
