-- What a person takes out of the Zepto cart stays out.
-- Taking a pack out left its thing on the shopping list, so the evening fill saw it as not in the
-- cart yet and put it back within a minute (3397, 25 Dec). The list row now remembers that someone
-- took it out, and the evening fill and its top-ups leave it alone. It stays on the list: anyone can
-- still add it by hand, and "Build cart" (a person's own tap) still takes everything.

alter table public.shopping_items add column cart_out_at timestamptz;
comment on column public.shopping_items.cart_out_at is 'When someone at home took this out of the Zepto cart. The evening fill does not put it back.';

-- Needed for another day than before (the cook asks for it again, say): that is a new need.
create function private.needed_anew()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.cart_out_at := null;
  return new;
end;
$$;
revoke execute on function private.needed_anew() from public, anon, authenticated;
create trigger shopping_items_needed_anew before update of for_date on public.shopping_items
  for each row when (new.for_date is not null and old.for_date is distinct from new.for_date) execute function private.needed_anew();

-- A person's tap, unlike zepto_srv_line_remove, which also empties the cart before a disconnect.
create function public.zepto_srv_line_taken_out(p_household uuid, p_line uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.shopping_items s set cart_out_at = now()
  from public.zepto_cart_lines l
  where l.id = p_line and l.household_id = p_household and l.order_id is null and l.removed_at is null
    and s.household_id = p_household and s.bought_at is null and s.removed_at is null
    and private.cart_line_covers(l, s);
  perform public.zepto_srv_line_remove(p_household, p_line);
end;
$$;
revoke execute on function public.zepto_srv_line_taken_out(uuid, uuid) from public, anon, authenticated;
grant execute on function public.zepto_srv_line_taken_out(uuid, uuid) to service_role;

create or replace function public.zepto_srv_list_due(p_household uuid, p_all boolean default false)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'for_date', s.for_date,
           'names', coalesce(to_jsonb(i.names), '[]'::jsonb), 'price_per', i.price_per) order by s.needed_by nulls last, s.created_at), '[]'::jsonb)
  from public.shopping_items s left join public.items i on i.id = s.item_id
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null and s.approved_at is not null
    and (p_all or (s.cart_out_at is null and (s.for_date is null or s.for_date <= private.today_ist() + 1)))
    and not private.zepto_covered(s);
$$;
revoke execute on function public.zepto_srv_list_due(uuid, boolean) from public, anon, authenticated;
grant execute on function public.zepto_srv_list_due(uuid, boolean) to service_role;

create or replace function public.zepto_srv_homes_due()
returns table (household_id uuid, kind text, cook text)
language sql stable security definer set search_path = ''
as $$
  with t as (select private.today_ist() as today, (now() at time zone 'Asia/Kolkata')::time as clock)
  select c.household_id, 'fill', private.cook_name(c.household_id)
  from private.zepto_connections c, t
  where not c.needs_signin and c.address_id is not null and t.clock >= time '19:00'
    and not exists (select 1 from private.zepto_daily d where d.household_id = c.household_id and d.day = t.today and d.kind = 'fill')
    and exists (select 1 from public.shopping_items s
                where s.household_id = c.household_id and s.bought_at is null and s.removed_at is null and s.approved_at is not null
                  and s.cart_out_at is null and (s.for_date is null or s.for_date <= t.today + 1) and not private.zepto_covered(s))
  union all
  select c.household_id, 'topup', private.cook_name(c.household_id)
  from private.zepto_connections c join private.zepto_daily d on d.household_id = c.household_id and d.kind = 'fill', t
  where not c.needs_signin and c.address_id is not null and t.clock >= time '19:00' and d.day = t.today
    and exists (select 1 from public.shopping_items s
                where s.household_id = c.household_id and s.bought_at is null and s.removed_at is null and s.approved_at > coalesce(d.last_fill_at, d.created_at)
                  and s.cart_out_at is null and (s.for_date is null or s.for_date <= t.today + 1) and not private.zepto_covered(s))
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
