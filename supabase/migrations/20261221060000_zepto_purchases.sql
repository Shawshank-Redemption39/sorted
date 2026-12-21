-- Quietly remember what each home actually bought on Zepto, so we can later learn its
-- rhythm ("eggs about every five days") and prompt the home to re-add before it runs out.
--
-- No screen reads this yet. It only starts collecting, so the "add more" suggestion has
-- real history to work from when it is built.
--
-- Private, per home, server-written only. Like every other private.* table, the app (anon
-- and authenticated) gets nothing on it; no other home can read it. The cook's side never
-- touches it. Only the items, amounts and dates are kept, never anything about payment.

create table private.zepto_purchases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  order_id uuid references public.zepto_orders (id) on delete set null,
  item_id text references public.items (id),
  variant_id text,                      -- Zepto's id for the exact pack
  product_name text not null,
  brand text,
  pack text,
  quantity int not null check (quantity > 0),
  price_paise int check (price_paise >= 0),
  bought_at timestamptz not null default now()
);
comment on table private.zepto_purchases is 'What a home bought on Zepto, for a future re-order prompt. Server-written, never read by the app.';

create index zepto_purchases_home_time on private.zepto_purchases (household_id, bought_at desc);

alter table private.zepto_purchases enable row level security;
revoke all on private.zepto_purchases from public, anon, authenticated;

-- When an order turns paid, copy that order's cart lines into the history above, once.
-- Runs as the table owner, after the order row is updated, while its lines are still present.
create or replace function private.zepto_remember_purchases()
returns trigger language plpgsql volatile security definer set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into private.zepto_purchases (household_id, order_id, item_id, variant_id, product_name, brand, pack, quantity, price_paise, bought_at)
    select new.household_id, new.id, l.item_id, l.variant_id, l.product_name, l.brand, l.pack, l.quantity, l.price_paise, coalesce(new.paid_at, now())
    from public.zepto_cart_lines l
    where l.order_id = new.id and l.removed_at is null;
  end if;
  return new;
end;
$$;

create trigger zepto_remember_purchases
  after update on public.zepto_orders
  for each row execute function private.zepto_remember_purchases();
