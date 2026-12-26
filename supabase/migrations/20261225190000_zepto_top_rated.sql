-- Two things finished in December and never put live.
--
-- 1. The top rated pack. Sorted picks the best rated sensible pack (after what the home bought
--    before), and the cart says so: "Top rated on Zepto · 4.4★ from 2.1k ratings". The line keeps
--    Zepto's stars and the reason. New columns only; the table's row level security covers them.
-- 2. A pack already in the cart, chosen for something on the list, now belongs to that list row,
--    whatever Zepto calls it. Before, the row stayed on the list after the pack was paid for.
alter table public.zepto_cart_lines
  add column rating numeric(2,1) check (rating between 0 and 5),
  add column rating_count int check (rating_count >= 0),
  add column why text check (char_length(why) <= 40);

create or replace function private.zepto_open_lines(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'list_row', l.list_row, 'item_id', l.item_id, 'wanted', l.wanted,
           'variant_id', l.variant_id, 'store_product_id', l.store_product_id, 'product_name', l.product_name, 'brand', l.brand,
           'pack', l.pack, 'price_paise', l.price_paise, 'image', l.image, 'quantity', l.quantity, 'added_by', l.added_by, 'usual', l.usual,
           'rating', l.rating, 'rating_count', l.rating_count, 'why', l.why)
         order by l.created_at), '[]'::jsonb)
  from public.zepto_cart_lines l
  where l.household_id = p_household and l.order_id is null and l.removed_at is null;
$$;
revoke execute on function private.zepto_open_lines(uuid) from public, anon, authenticated;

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
  insert into public.zepto_cart_lines as cart (household_id, list_row, item_id, wanted, variant_id, store_product_id, product_name, brand, pack, price_paise, image, quantity, added_by, usual, rating, rating_count, why)
  values (p_household,
          coalesce((select s.id from public.shopping_items s where s.id = nullif(p_row ->> 'list_row', '')::uuid and s.household_id = p_household), v_old.list_row),
          coalesce((select i.id from public.items i where i.id = p_row ->> 'item_id'), v_old.item_id),
          coalesce(nullif(p_row ->> 'wanted', ''), v_old.wanted, p_row ->> 'product_name'),
          p_row ->> 'variant_id', p_row ->> 'store_product_id', p_row ->> 'product_name', p_row ->> 'brand', p_row ->> 'pack',
          (p_row ->> 'price_paise')::int, p_row ->> 'image', coalesce((p_row ->> 'quantity')::int, 1), p_added_by,
          coalesce((p_row ->> 'usual')::boolean, false),
          case when jsonb_typeof(p_row -> 'rating') = 'number' and (p_row ->> 'rating')::numeric between 0 and 5 then round((p_row ->> 'rating')::numeric, 1) end,
          case when jsonb_typeof(p_row -> 'rating_count') = 'number' and (p_row ->> 'rating_count')::numeric between 0 and 2000000000 then (p_row ->> 'rating_count')::numeric::int end,
          left(nullif(p_row ->> 'why', ''), 40))
  on conflict (household_id, variant_id) where order_id is null and removed_at is null
  do update set quantity = excluded.quantity, price_paise = excluded.price_paise, pack = excluded.pack, product_name = excluded.product_name,
                usual = excluded.usual or cart.usual,
                -- A line keeps the row it was bought for; one with no row, or whose row is gone, takes the new one.
                list_row = case when private.line_is_loose(cart) then coalesce(excluded.list_row, cart.list_row) else cart.list_row end,
                item_id = coalesce(cart.item_id, excluded.item_id),
                -- Plus and minus don't send these: what is known stays.
                rating = coalesce(excluded.rating, cart.rating),
                rating_count = coalesce(excluded.rating_count, cart.rating_count),
                why = coalesce(excluded.why, cart.why)
  returning id into v_id;
  update private.zepto_connections set quote = null where household_id = p_household;
  return v_id;
end;
$$;
