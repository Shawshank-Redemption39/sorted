-- After the 7 pm fill, the Zepto cart keeps up by itself: anything approved for tomorrow later
-- that evening (the cook's voice note the family OKs, or "Going in your cart" after Looks good)
-- goes into the cart within a minute, with one note to the home. Each row is tried once: rows
-- Zepto couldn't find are not tried again every minute.
--
-- Also: the 7 pm fill now waits for something the home has approved. Before, a thing the cook
-- asked for and nobody had OK'd yet could use up the evening's fill and add nothing.

alter table private.zepto_daily add column if not exists last_fill_at timestamptz;
comment on column private.zepto_daily.last_fill_at is 'For the fill: when the cart was last filled or topped up today. Rows approved after this are added next.';

create or replace function public.zepto_srv_homes_due()
returns table (household_id uuid, kind text, cook text)
language sql stable security definer set search_path = ''
as $$
  with t as (select private.today_ist() as today, (now() at time zone 'Asia/Kolkata')::time as clock),
  due as (
    select s.household_id, s.approved_at from public.shopping_items s, t
    where s.bought_at is null and s.removed_at is null and s.approved_at is not null
      and (s.for_date is null or s.for_date <= t.today + 1)
      and not exists (select 1 from public.zepto_cart_lines l where l.list_row = s.id and l.order_id is null and l.removed_at is null)
  )
  select c.household_id, 'fill', private.cook_name(c.household_id)
  from private.zepto_connections c, t
  where not c.needs_signin and c.address_id is not null and t.clock >= time '19:00'
    and not exists (select 1 from private.zepto_daily d where d.household_id = c.household_id and d.day = t.today and d.kind = 'fill')
    and exists (select 1 from due where due.household_id = c.household_id)
  union all
  select c.household_id, 'topup', private.cook_name(c.household_id)
  from private.zepto_connections c join private.zepto_daily d on d.household_id = c.household_id and d.kind = 'fill', t
  where not c.needs_signin and c.address_id is not null and t.clock >= time '19:00' and d.day = t.today
    and exists (select 1 from due where due.household_id = c.household_id and due.approved_at > coalesce(d.last_fill_at, d.created_at))
  union all
  select c.household_id, 'reminder', private.cook_name(c.household_id)
  from private.zepto_connections c join public.links k on k.household_id = c.household_id and k.status = 'active', t
  where not c.needs_signin and k.arrives_at is not null
    and t.clock >= k.arrives_at - interval '1 hour' and t.clock < k.arrives_at
    and not (t.today = any (k.leave_dates))
    and exists (select 1 from private.zepto_daily d where d.household_id = c.household_id and d.day = t.today - 1 and d.kind = 'fill')
    and not exists (select 1 from private.zepto_daily d where d.household_id = c.household_id and d.day = t.today and d.kind = 'reminder')
    and exists (select 1 from public.zepto_cart_lines l where l.household_id = c.household_id and l.order_id is null and l.removed_at is null and l.added_by = 'Sorted');
$$;
revoke execute on function public.zepto_srv_homes_due() from public, anon, authenticated;
grant execute on function public.zepto_srv_homes_due() to service_role;

-- A top-up is taken before the work, like the fill: true if there was a fill today to top up.
create or replace function public.zepto_srv_topup_take(p_household uuid)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  update private.zepto_daily set last_fill_at = now()
   where household_id = p_household and day = private.today_ist() and kind = 'fill';
  return found;
end;
$$;
revoke execute on function public.zepto_srv_topup_take(uuid) from public, anon, authenticated;
grant execute on function public.zepto_srv_topup_take(uuid) to service_role;
