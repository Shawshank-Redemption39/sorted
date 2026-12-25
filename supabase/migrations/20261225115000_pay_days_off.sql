-- A day marked off on which the cook came anyway counted twice in the salary: as a day worked and as
-- a day off. A day something was cooked is a day worked, so it is left out of leave_days.
create or replace function private.pay_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'monthly_inr', l.monthly_pay_inr,
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'days_worked', cardinality(w.days),
        'leave_days', (select count(*) from unnest(l.leave_dates) d
                       where d >= mo.m and d < (mo.m + interval '1 month')::date and d <= private.today_ist() and d <> all (w.days)),
        'amount_inr', coalesce(p.amount_inr, l.monthly_pay_inr),
        'method', p.method, 'paid_at', p.paid_at, 'received_at', p.received_at
      ) order by mo.m desc)
      from (select (date_trunc('month', private.today_ist()) - make_interval(months => g))::date as m from generate_series(0, 2) g) mo
      cross join lateral (
        select coalesce(array_agg(distinct m.date), '{}'::date[]) as days from public.meals m
        where m.household_id = l.household_id and m.date >= mo.m and m.date < (mo.m + interval '1 month')::date
          and m.date >= (l.created_at at time zone 'Asia/Kolkata')::date
          and (m.cooked_at is not null or (m.started_at is not null and m.not_cooked_at is null))
      ) w
      left join public.cook_payments p on p.household_id = l.household_id and p.cook_id = l.cook_id and p.month = mo.m
      where mo.m >= date_trunc('month', (l.created_at at time zone 'Asia/Kolkata')::date)::date or p.id is not null
    ), '[]'))
  from public.links l where l.id = p_link;
$$;
revoke execute on function private.pay_facts(uuid) from public, anon, authenticated;
