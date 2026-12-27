-- The cook sometimes comes on a day that is off every week ("the next few Sundays"). Those dates are kept
-- beside the days marked off, and reach the app, the bot and the cook's side in schedule.extra_dates.
-- A day marked off still wins: the cook may say "chhutti" for a day the home expected.

alter table public.links add column extra_dates date[] not null default '{}';
comment on column public.links.extra_dates is 'Days the cook comes although that weekday is off every week.';

-- p_on: the cook is off that day; not p_on: the cook comes that day.
create or replace function public.set_cook_leave(p_household uuid, p_date date, p_on boolean)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  update public.links l
  set leave_dates = case when p_on and not w.weekly then array(select distinct unnest(l.leave_dates || p_date) order by 1)
                         else array_remove(l.leave_dates, p_date) end,
      extra_dates = case when w.weekly and not p_on then array(select distinct unnest(l.extra_dates || p_date) order by 1)
                         else array_remove(l.extra_dates, p_date) end
  from (select k.id, to_char(p_date, 'dy') = any (k.days_off) as weekly
        from public.links k where k.household_id = p_household and k.status = 'active') w
  where l.id = w.id;
end;
$$;

-- As in 20261224180000_dish_confirmed.sql, with schedule.extra_dates.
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
  if jsonb_typeof(f -> 'schedule') = 'object' then
    f := jsonb_set(f, '{schedule,extra_dates}', coalesce(
      (select to_jsonb(l.extra_dates::text[]) from public.links l where l.household_id = p_household and l.status = 'active' limit 1), '[]'::jsonb));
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
-- The same on the cook's side: as there, with schedule.extra_dates.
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
    'homes', coalesce((select jsonb_agg(x.f || jsonb_build_object('meals', private.with_confirmed(x.f -> 'meals'),
                                                 'schedule', (x.f -> 'schedule') || jsonb_build_object('extra_dates', to_jsonb(x.extra_dates::text[])))
                                        order by x.arrives_at, x.created_at)
                       from (select private.cook_home_facts(l.id) as f, l.arrives_at, l.created_at, l.extra_dates
                             from public.links l
                             where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is not null
                             offset 0) x), '[]'),  -- offset 0: each home's facts are worked out once
    'pending', coalesce((select jsonb_agg(jsonb_build_object('household_id', h.id, 'name', h.name) order by l.created_at)
                         from public.links l join public.households h on h.id = l.household_id
                         where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is null), '[]')
  );
end;
$$;
