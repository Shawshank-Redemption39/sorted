-- Zepto ordering, made safer: nothing is bought twice, and a paid order is never called unpaid.
-- 1. The evening fill sees what is already in the cart or being paid for, whoever put it there.
-- 2. One phone at a time can place the home's order.
-- 3. An unpaid order runs out only after Zepto was asked about it.
-- 4. The sign-in note names the screen as it is called today.

-- ---------- 1. The fill ----------

-- A pack stays for its thing when the list row it was picked for is gone: taken off the list and
-- put back makes a new row, and that one is covered too.
create function private.line_is_loose(l public.zepto_cart_lines)
returns boolean language sql stable set search_path = ''
as $$ select l.list_row is null or exists (select 1 from public.shopping_items x where x.id = l.list_row and x.removed_at is not null); $$;
revoke execute on function private.line_is_loose(public.zepto_cart_lines) from public, anon, authenticated;

create or replace function private.cart_line_covers(l public.zepto_cart_lines, s public.shopping_items)
returns boolean language sql stable set search_path = ''
as $$
  select l.list_row = s.id
      or (s.bought_at is null and private.line_is_loose(l) and (
            (l.item_id is not null and l.item_id = s.item_id)
            or lower(trim(coalesce(l.wanted, ''))) = lower(trim(s.name))
            -- A pack picked by hand is named by Zepto ("Fresh Okra (Bhindi) 250 g"): the row's name as a whole word.
            or (length(trim(s.name)) >= 3
                and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(s.name), '([^[:alnum:] ])', '\\\1', 'g') || '\M'))
            -- Or any of the catalog item's names (okra / bhindi / lady finger …) as a whole word.
            or (s.item_id is not null and exists (
                  select 1
                  from public.items i,
                       unnest(array[i.name] || i.names) as nm(n)
                  where i.id = s.item_id
                    and length(trim(nm.n)) >= 3
                    and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(nm.n), '([^[:alnum:] ])', '\\\1', 'g') || '\M')
               ))));
$$;
revoke execute on function private.cart_line_covers(public.zepto_cart_lines, public.shopping_items) from public, anon, authenticated;

-- Is this list row already in the home's cart, or in an order waiting for payment? The same rule
-- the list on the screen uses (cart_line_covers), so a pack picked by hand counts too.
create function private.zepto_covered(s public.shopping_items)
returns boolean language sql stable set search_path = ''
as $$
  with here as materialized (
    select l as line, l.list_row, l.item_id, l.wanted, private.line_is_loose(l) as loose from public.zepto_cart_lines l
    where l.household_id = s.household_id and l.removed_at is null
      and (l.order_id is null
           or l.order_id in (select o.id from public.zepto_orders o where o.household_id = s.household_id and o.status = 'awaiting_payment'))
  )
  -- The plain matches first: reading names word by word is slow, and this runs for every home each minute.
  select exists (select 1 from here l where l.list_row = s.id
                   or (l.loose and (l.item_id = s.item_id or lower(trim(l.wanted)) = lower(trim(s.name)))))
      or exists (select 1 from here l where l.loose and private.cart_line_covers(l.line, s));
$$;
revoke execute on function private.zepto_covered(public.shopping_items) from public, anon, authenticated;

create or replace function public.zepto_srv_list_due(p_household uuid, p_all boolean default false)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'for_date', s.for_date,
           'names', coalesce(to_jsonb(i.names), '[]'::jsonb), 'price_per', i.price_per) order by s.needed_by nulls last, s.created_at), '[]'::jsonb)
  from public.shopping_items s left join public.items i on i.id = s.item_id
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null and s.approved_at is not null
    and (p_all or s.for_date is null or s.for_date <= private.today_ist() + 1)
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
                  and (s.for_date is null or s.for_date <= t.today + 1) and not private.zepto_covered(s))
  union all
  select c.household_id, 'topup', private.cook_name(c.household_id)
  from private.zepto_connections c join private.zepto_daily d on d.household_id = c.household_id and d.kind = 'fill', t
  where not c.needs_signin and c.address_id is not null and t.clock >= time '19:00' and d.day = t.today
    and exists (select 1 from public.shopping_items s
                where s.household_id = c.household_id and s.bought_at is null and s.removed_at is null and s.approved_at > coalesce(d.last_fill_at, d.created_at)
                  and (s.for_date is null or s.for_date <= t.today + 1) and not private.zepto_covered(s))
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

-- ---------- 2. One order at a time ----------

alter table private.zepto_connections add column paying_key uuid, add column paying_at timestamptz;
comment on column private.zepto_connections.paying_at is 'Someone tapped Pay and the order is being placed. Over after 3 minutes.';

-- Take the home's Pay. order: one already waits for payment. busy: another phone has it.
create function public.zepto_srv_pay_claim(p_household uuid, p_key uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  c private.zepto_connections;
  v_order uuid;
begin
  -- Two taps wait for each other here; what follows sees what the first one did.
  select * into c from private.zepto_connections where household_id = p_household for update;
  select o.id into v_order from public.zepto_orders o
  where o.household_id = p_household and o.status = 'awaiting_payment' order by o.created_at desc limit 1;
  if v_order is not null then return jsonb_build_object('busy', false, 'order', v_order); end if;
  if c.paying_at > now() - interval '3 minutes' then return jsonb_build_object('busy', true, 'order', null); end if;
  update private.zepto_connections set paying_key = p_key, paying_at = now() where household_id = p_household;
  return jsonb_build_object('busy', false, 'order', null);
end;
$$;

create function public.zepto_srv_pay_release(p_household uuid, p_key uuid)
returns void language sql volatile security definer set search_path = ''
as $$ update private.zepto_connections set paying_key = null, paying_at = null where household_id = p_household and paying_key = p_key; $$;

-- Someone's order is being placed right now.
create function public.zepto_srv_paying(p_household uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.zepto_connections where household_id = p_household and paying_at > now() - interval '3 minutes'); $$;

revoke execute on function public.zepto_srv_pay_claim(uuid, uuid), public.zepto_srv_pay_release(uuid, uuid), public.zepto_srv_paying(uuid) from public, anon, authenticated;
grant execute on function public.zepto_srv_pay_claim(uuid, uuid), public.zepto_srv_pay_release(uuid, uuid), public.zepto_srv_paying(uuid) to service_role;

-- ---------- 3. Unpaid orders ----------

-- In no fixed order: the worker asks about ten a minute, so none is left out for long.
create or replace function public.zepto_srv_orders_waiting()
returns table (id uuid, household_id uuid, zepto_order_id text)
language sql volatile security definer set search_path = ''
as $$
  select o.id, o.household_id, o.zepto_order_id from public.zepto_orders o
  where o.status = 'awaiting_payment' and o.created_at > now() - interval '2 hours'
  order by random();
$$;

-- An order nobody paid for in 30 minutes is over, once Zepto has just said it is still unpaid (p_checked).
-- If Zepto can't be asked, it is over after 2 hours.
drop function public.zepto_srv_expire_orders();
create function public.zepto_srv_expire_orders(p_checked uuid[] default null)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare r record;
begin
  for r in select id from public.zepto_orders where status = 'awaiting_payment'
             and ((created_at < now() - interval '30 minutes' and id = any (p_checked)) or created_at < now() - interval '2 hours') loop
    perform public.zepto_srv_order_status(r.id, 'failed', 'Not paid in time');
  end loop;
end;
$$;

-- ---------- 4. The words ----------

create or replace function public.zepto_srv_update(p_household uuid, p_sealed text default null, p_address_id text default null, p_address_label text default null,
                                                   p_needs_signin boolean default null, p_quote jsonb default null, p_clear_quote boolean default false)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_was boolean;
begin
  select needs_signin into v_was from private.zepto_connections where household_id = p_household for update;
  update private.zepto_connections set
    sealed = coalesce(p_sealed, sealed),
    address_id = coalesce(p_address_id, address_id),
    address_label = coalesce(p_address_label, address_label),
    needs_signin = coalesce(p_needs_signin, needs_signin),
    quote = case when p_clear_quote then null else coalesce(p_quote, quote) end,
    updated_at = now()
  where household_id = p_household;
  if p_needs_signin and not coalesce(v_was, true) then
    perform private.add_event(p_household, 'zepto', 'Zepto needs you to sign in again', 'Zepto ended the sign-in. Open Groceries and connect Zepto again to keep ordering.', null);
  end if;
end;
$$;

revoke execute on function public.zepto_srv_orders_waiting(), public.zepto_srv_expire_orders(uuid[]), public.zepto_srv_update(uuid, text, text, text, boolean, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.zepto_srv_orders_waiting(), public.zepto_srv_expire_orders(uuid[]), public.zepto_srv_update(uuid, text, text, text, boolean, jsonb, boolean) to service_role;
