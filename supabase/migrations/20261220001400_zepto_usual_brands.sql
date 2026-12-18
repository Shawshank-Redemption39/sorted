-- "Always buy this brand", and the "You buy this" mark on the Zepto cart.
--
-- 1. public.zepto_usuals: for one thing ("paneer"), the exact Zepto product this home always wants.
--    Sorted then puts that one in the cart at 7 pm instead of choosing by pack and price.
-- 2. zepto_cart_lines.usual: true when the product in the cart is one the home buys (chosen as
--    "always", or bought from Zepto before). The cart shows "You buy this" beside it.
-- 3. Orders now also say which list row each thing came from, so "something missing or damaged"
--    can put it back on the shopping list.

create table public.zepto_usuals (
  household_id uuid not null references public.households (id) on delete cascade,
  key text not null check (key <> ''),          -- the catalog item id, or the thing's name in lower case
  variant_id text not null,
  product_name text not null,
  set_by text,
  created_at timestamptz not null default now(),
  primary key (household_id, key)
);
alter table public.zepto_usuals enable row level security;
create policy "members read their usual brands" on public.zepto_usuals
  for select to authenticated using (private.is_member(household_id));
grant select on public.zepto_usuals to authenticated;
grant select, insert, update, delete on public.zepto_usuals to service_role;
revoke all on public.zepto_usuals from anon;

alter table public.zepto_cart_lines add column usual boolean not null default false;

create or replace function private.zepto_open_lines(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'list_row', l.list_row, 'item_id', l.item_id, 'wanted', l.wanted,
           'variant_id', l.variant_id, 'store_product_id', l.store_product_id, 'product_name', l.product_name, 'brand', l.brand,
           'pack', l.pack, 'price_paise', l.price_paise, 'image', l.image, 'quantity', l.quantity, 'added_by', l.added_by, 'usual', l.usual)
         order by l.created_at), '[]'::jsonb)
  from public.zepto_cart_lines l
  where l.household_id = p_household and l.order_id is null and l.removed_at is null;
$$;
revoke execute on function private.zepto_open_lines(uuid) from public, anon, authenticated;

create or replace function private.zepto_order_json(o public.zepto_orders)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', o.id, 'status', o.status, 'total_paise', o.total_paise, 'bill', o.bill, 'pay_link', o.pay_link,
    'placed_by', o.placed_by_name, 'created_at', o.created_at, 'paid_at', o.paid_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', l.product_name, 'pack', l.pack, 'quantity', l.quantity, 'price_paise', l.price_paise,
                                                           'wanted', l.wanted, 'list_row', l.list_row) order by l.created_at)
                       from public.zepto_cart_lines l where l.order_id = o.id), '[]'::jsonb));
$$;

-- The same as before, and it now keeps the "usual" mark.
create or replace function public.zepto_srv_line_put(p_household uuid, p_line uuid, p_row jsonb, p_added_by text)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_old public.zepto_cart_lines;
begin
  if p_line is not null then
    select * into v_old from public.zepto_cart_lines where id = p_line and household_id = p_household and order_id is null and removed_at is null;
    if v_old.id is not null and v_old.variant_id <> p_row ->> 'variant_id' then
      update public.zepto_cart_lines set removed_at = now() where id = v_old.id;
    end if;
  end if;
  insert into public.zepto_cart_lines (household_id, list_row, item_id, wanted, variant_id, store_product_id, product_name, brand, pack, price_paise, image, quantity, added_by, usual)
  values (p_household,
          coalesce((select s.id from public.shopping_items s where s.id = nullif(p_row ->> 'list_row', '')::uuid and s.household_id = p_household), v_old.list_row),
          coalesce((select i.id from public.items i where i.id = p_row ->> 'item_id'), v_old.item_id),
          coalesce(nullif(p_row ->> 'wanted', ''), v_old.wanted, p_row ->> 'product_name'),
          p_row ->> 'variant_id', p_row ->> 'store_product_id', p_row ->> 'product_name', p_row ->> 'brand', p_row ->> 'pack',
          (p_row ->> 'price_paise')::int, p_row ->> 'image', coalesce((p_row ->> 'quantity')::int, 1), p_added_by,
          coalesce((p_row ->> 'usual')::boolean, false))
  on conflict (household_id, variant_id) where order_id is null and removed_at is null
  do update set quantity = excluded.quantity, price_paise = excluded.price_paise, pack = excluded.pack, product_name = excluded.product_name,
                usual = excluded.usual or public.zepto_cart_lines.usual
  returning id into v_id;
  update private.zepto_connections set quote = null where household_id = p_household;
  return v_id;
end;
$$;

-- The home's usual brands: read them all, set one, or clear one (p_variant null).
create or replace function public.zepto_srv_usuals(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(u.key, u.variant_id), '{}'::jsonb) from public.zepto_usuals u where u.household_id = p_household;
$$;

create or replace function public.zepto_srv_usual_put(p_household uuid, p_key text, p_variant text, p_name text, p_by text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if coalesce(p_key, '') = '' then return; end if;
  if p_variant is null then
    delete from public.zepto_usuals where household_id = p_household and key = p_key;
    update public.zepto_cart_lines set usual = false
      where household_id = p_household and order_id is null and removed_at is null and coalesce(item_id, lower(wanted)) = p_key;
  else
    insert into public.zepto_usuals (household_id, key, variant_id, product_name, set_by) values (p_household, p_key, p_variant, coalesce(p_name, ''), p_by)
    on conflict (household_id, key) do update set variant_id = excluded.variant_id, product_name = excluded.product_name, set_by = excluded.set_by, created_at = now();
  end if;
end;
$$;

revoke execute on function public.zepto_srv_usuals(uuid), public.zepto_srv_usual_put(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.zepto_srv_usuals(uuid), public.zepto_srv_usual_put(uuid, text, text, text, text) to service_role;

-- What the screens read, with the usual brands added.
create or replace function public.zepto_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare c private.zepto_connections;
begin
  perform private.require_member(p_household);
  select * into c from private.zepto_connections where household_id = p_household;
  return jsonb_build_object(
    'connected', c.household_id is not null,
    'needs_signin', coalesce(c.needs_signin, false),
    'address_label', c.address_label,
    'has_address', c.address_id is not null,
    'connected_by', private.member_name(c.connected_by),
    'lines', private.zepto_open_lines(p_household),
    'usuals', public.zepto_srv_usuals(p_household),
    'quote', case when c.quote is not null and (c.quote ->> 'at')::timestamptz > now() - interval '10 minutes' then c.quote end,
    'order', (select private.zepto_order_json(o) from public.zepto_orders o
              where o.household_id = p_household and o.created_at > now() - interval '24 hours' and (o.status <> 'failed' or o.created_at > now() - interval '15 minutes')
              order by o.created_at desc limit 1),
    'orders', coalesce((select jsonb_agg(private.zepto_order_json(o) order by o.created_at desc)
                        from public.zepto_orders o
                        where o.household_id = p_household and o.status = 'paid' and o.created_at > now() - interval '62 days'), '[]'::jsonb)
  );
end;
$$;
