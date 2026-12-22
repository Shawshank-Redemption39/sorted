-- Things bought on Zepto come off the list whatever Zepto calls them.
--
-- A pack picked by hand was matched to its list row only by the row's own name, so "Okra" stayed
-- on the list (and in the Groceries number) after "Bhindi 250 g" or "Lady Finger" was bought.
-- 1. A cart line now also covers a row when Zepto's name has any other name the catalog knows for it.
-- 2. A line made for a row that has since been bought or removed can cover the same thing asked for again.
-- 3. Choosing a pack for a list row links it even when that pack was already in the cart.
-- 4. One-off: rows still open that an order paid in the last 7 days already covered are marked bought.

create or replace function private.cart_line_covers(l public.zepto_cart_lines, s public.shopping_items)
returns boolean language sql stable set search_path = ''
as $$
  select l.list_row = s.id
      or (s.bought_at is null
          and (l.list_row is null or not exists (select 1 from public.shopping_items r where r.id = l.list_row and r.bought_at is null and r.removed_at is null))
          and ((l.item_id is not null and l.item_id = s.item_id)
            or lower(trim(coalesce(l.wanted, ''))) = lower(trim(s.name))
            -- A pack picked by hand is named by Zepto ("Bhindi (Lady Finger) 250 g"): the row's name, or
            -- another name for the same thing, as a whole word.
            or exists (
              select 1
              from (select s.name as n
                    union all
                    select unnest(i.names) from public.items i where i.id = s.item_id or (s.item_id is null and lower(i.name) = lower(trim(s.name)))) x
              where length(trim(x.n)) >= 3
                and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(x.n), '([^[:alnum:] ])', '\\\1', 'g') || '\M'))));
$$;
revoke execute on function private.cart_line_covers(public.zepto_cart_lines, public.shopping_items) from public, anon, authenticated;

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
                list_row = coalesce(public.zepto_cart_lines.list_row, excluded.list_row),
                item_id = coalesce(public.zepto_cart_lines.item_id, excluded.item_id),
                usual = excluded.usual or public.zepto_cart_lines.usual
  returning id into v_id;
  update private.zepto_connections set quote = null where household_id = p_household;
  return v_id;
end;
$$;

update public.shopping_items s set bought_at = o.paid_at, bought_by = o.placed_by
from public.zepto_orders o
where o.household_id = s.household_id and o.status = 'paid' and o.paid_at > now() - interval '7 days'
  and s.bought_at is null and s.removed_at is null and s.created_at <= o.paid_at
  and exists (select 1 from public.zepto_cart_lines l where l.order_id = o.id and private.cart_line_covers(l, s));
