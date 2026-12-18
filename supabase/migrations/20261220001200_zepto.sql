-- Ordering groceries from Zepto.
--
-- Sorted fills the home's own Zepto cart with what the list says is short; a person in the home
-- reviews it and taps Pay. Money goes from that person straight to Zepto. Sorted never orders by
-- itself and never holds money.
--
-- 1. Each home's Zepto sign-in: locked (encrypted) on the server before it is saved, kept in the
--    private schema that no app can read, one row per home, gone with one tap on Disconnect.
-- 2. The cart lines Sorted put in, so it only ever changes its own lines, never things the person
--    added in the Zepto app.
-- 3. Orders: Zepto's bill, the UPI link, and whether it was paid.
-- 4. The 7 pm fill, once a day per home.
--
-- Every public table has row level security: a home reads only its own rows. The app writes
-- nothing here directly; the server (supabase/functions/zepto) does, after checking who asks.

-- ---------- 1. The sign-in ----------

create table private.zepto_connections (
  household_id uuid primary key references public.households (id) on delete cascade,
  sealed text not null,                 -- the sign-in, encrypted with a key that is not in the database
  address_id text,                      -- which of the person's saved Zepto addresses this home orders to
  address_label text,
  needs_signin boolean not null default false, -- Zepto ended the sign-in; someone has to sign in again
  quote jsonb,                          -- the last bill Zepto quoted: {cart_key, total_paise, at, bill}
  connected_by uuid references public.members (id) on delete set null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table private.zepto_connections is 'One home''s Zepto sign-in, encrypted. Only the server reads it.';
alter table private.zepto_connections enable row level security;
revoke all on private.zepto_connections from public, anon, authenticated;

-- A sign-in that has started and not come back yet. Good for 10 minutes, used once.
create table private.zepto_signins (
  state text primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid references public.members (id) on delete cascade,
  sealed text not null,
  created_at timestamptz not null default now()
);
alter table private.zepto_signins enable row level security;
revoke all on private.zepto_signins from public, anon, authenticated;

-- ---------- 3. Orders (before the lines, which point at them) ----------

create table public.zepto_orders (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  zepto_order_id text not null,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment', 'paid', 'failed')),
  zepto_status text,                    -- Zepto's own word, as last read
  total_paise int not null check (total_paise >= 0),
  bill jsonb not null default '[]',     -- [{label, paise}] as Zepto quoted it
  pay_link text,
  placed_by uuid references public.members (id) on delete set null,
  placed_by_name text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (household_id, zepto_order_id)
);
comment on table public.zepto_orders is 'Orders a person in the home placed on Zepto through Sorted. Only this home reads them.';
create index zepto_orders_home on public.zepto_orders (household_id, created_at desc);
alter table public.zepto_orders enable row level security;
revoke all on public.zepto_orders from anon;
create policy "members read their zepto orders" on public.zepto_orders
  for select to authenticated using (private.is_member(household_id));

-- ---------- 2. The cart lines Sorted added ----------

create table public.zepto_cart_lines (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  list_row uuid references public.shopping_items (id) on delete set null, -- the list row this covers
  item_id text references public.items (id),
  wanted text not null,                 -- what the home asked for: "Onion"
  variant_id text not null,             -- Zepto's ids for the pack chosen
  store_product_id text not null,
  product_name text not null,
  brand text,
  pack text,
  price_paise int not null check (price_paise >= 0),
  image text,
  quantity int not null default 1 check (quantity between 1 and 20),
  added_by text not null,               -- "Sorted" for the 7 pm fill, or the member's name
  order_id uuid references public.zepto_orders (id) on delete set null,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.zepto_cart_lines is 'What Sorted put in this home''s Zepto cart. Only this home reads it.';
create index zepto_cart_lines_home on public.zepto_cart_lines (household_id, created_at desc);
-- One open line per pack.
create unique index zepto_cart_lines_open on public.zepto_cart_lines (household_id, variant_id) where order_id is null and removed_at is null;
alter table public.zepto_cart_lines enable row level security;
revoke all on public.zepto_cart_lines from anon;
create policy "members read their zepto cart" on public.zepto_cart_lines
  for select to authenticated using (private.is_member(household_id));

-- ---------- 4. The 7 pm fill and the morning reminder: once a day each ----------

create table private.zepto_daily (
  household_id uuid not null references public.households (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('fill', 'reminder')),
  created_at timestamptz not null default now(),
  primary key (household_id, day, kind)
);
alter table private.zepto_daily enable row level security;
revoke all on private.zepto_daily from public, anon, authenticated;

-- The apps only read; every write goes through the server.
revoke insert, update, delete, truncate on public.zepto_orders, public.zepto_cart_lines from authenticated;

-- ---------- What the app reads ----------

create or replace function private.zepto_open_lines(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'list_row', l.list_row, 'item_id', l.item_id, 'wanted', l.wanted,
           'variant_id', l.variant_id, 'store_product_id', l.store_product_id, 'product_name', l.product_name, 'brand', l.brand,
           'pack', l.pack, 'price_paise', l.price_paise, 'image', l.image, 'quantity', l.quantity, 'added_by', l.added_by)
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
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', l.product_name, 'pack', l.pack, 'quantity', l.quantity, 'price_paise', l.price_paise) order by l.created_at)
                       from public.zepto_cart_lines l where l.order_id = o.id), '[]'::jsonb));
$$;

-- Everything the family's screens show about Zepto for this home. Never the sign-in itself.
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
    'quote', case when c.quote is not null and (c.quote ->> 'at')::timestamptz > now() - interval '10 minutes' then c.quote end,
    -- The order being paid for, or the latest one from the last day.
    'order', (select private.zepto_order_json(o) from public.zepto_orders o
              where o.household_id = p_household and o.created_at > now() - interval '24 hours' and (o.status <> 'failed' or o.created_at > now() - interval '15 minutes')
              order by o.created_at desc limit 1),
    'orders', coalesce((select jsonb_agg(private.zepto_order_json(o) order by o.created_at desc)
                        from public.zepto_orders o
                        where o.household_id = p_household and o.status = 'paid' and o.created_at > now() - interval '62 days'), '[]'::jsonb)
  );
end;
$$;

-- One tap: the home's Zepto sign-in is deleted from Sorted. Anyone in the home can.
create or replace function public.disconnect_zepto(p_household uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  delete from private.zepto_connections where household_id = p_household;
  delete from private.zepto_signins where household_id = p_household;
  -- Sorted stops looking after its lines; whatever is in the Zepto cart stays the person's own.
  update public.zepto_cart_lines set removed_at = now() where household_id = p_household and order_id is null and removed_at is null;
  perform private.add_event(p_household, 'zepto', 'Zepto disconnected', private.member_name(private.my_member_id(p_household)) || ' disconnected Zepto. Sorted no longer has the sign-in.', null);
end;
$$;

revoke execute on function public.zepto_facts(uuid), public.disconnect_zepto(uuid) from public, anon;
grant execute on function public.zepto_facts(uuid), public.disconnect_zepto(uuid) to authenticated, service_role;

-- ---------- The server's side (supabase/functions/zepto and the every-minute worker) ----------

-- Who is asking: the member of this home behind a signed-in phone, or nothing.
create or replace function public.zepto_srv_member(p_user uuid, p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', m.id, 'name', m.username, 'role', m.role)
  from public.members m
  where m.household_id = p_household and p_user = any (m.auth_user_ids) and m.status = 'active'
  limit 1;
$$;

create or replace function public.zepto_srv_signin_save(p_state text, p_household uuid, p_member uuid, p_sealed text)
returns void language sql volatile security definer set search_path = ''
as $$
  delete from private.zepto_signins where created_at < now() - interval '1 hour' or (household_id = p_household and member_id is not distinct from p_member);
  insert into private.zepto_signins (state, household_id, member_id, sealed) values (p_state, p_household, p_member, p_sealed);
$$;

-- Used once: reading a waiting sign-in removes it. Older than 10 minutes counts as gone.
create or replace function public.zepto_srv_signin_take(p_state text)
returns jsonb language sql volatile security definer set search_path = ''
as $$
  with gone as (delete from private.zepto_signins where state = p_state returning *)
  select jsonb_build_object('household_id', household_id, 'member_id', member_id, 'sealed', sealed)
  from gone where created_at > now() - interval '10 minutes';
$$;

create or replace function public.zepto_srv_connect(p_household uuid, p_member uuid, p_sealed text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into private.zepto_connections (household_id, sealed, connected_by)
  values (p_household, p_sealed, p_member)
  on conflict (household_id) do update
    set sealed = excluded.sealed, connected_by = excluded.connected_by, connected_at = now(), needs_signin = false, quote = null, updated_at = now();
  perform private.add_event(p_household, 'zepto', 'Zepto connected',
    coalesce(private.member_name(p_member), 'Someone at home') || ' connected Zepto. Sorted will fill the cart; nothing is ordered until someone taps Pay.', null);
end;
$$;

create or replace function public.zepto_srv_connection(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('sealed', c.sealed, 'address_id', c.address_id, 'address_label', c.address_label,
           'needs_signin', c.needs_signin, 'quote', c.quote, 'connected_by', c.connected_by)
  from private.zepto_connections c where c.household_id = p_household;
$$;

-- Save what changed: a refreshed sign-in, the chosen address, a new quote, or that the sign-in ended.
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
    perform private.add_event(p_household, 'zepto', 'Zepto needs you to sign in again', 'Zepto ended the sign-in. Open Kitchen and connect Zepto again to keep ordering.', null);
  end if;
end;
$$;

create or replace function public.zepto_srv_lines(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.zepto_open_lines(p_household); $$;

-- Add a line, or change the pack or the number on one. p_line: the line being changed (a swap), if any.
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
  insert into public.zepto_cart_lines (household_id, list_row, item_id, wanted, variant_id, store_product_id, product_name, brand, pack, price_paise, image, quantity, added_by)
  values (p_household,
          coalesce((select s.id from public.shopping_items s where s.id = nullif(p_row ->> 'list_row', '')::uuid and s.household_id = p_household), v_old.list_row),
          coalesce((select i.id from public.items i where i.id = p_row ->> 'item_id'), v_old.item_id),
          coalesce(nullif(p_row ->> 'wanted', ''), v_old.wanted, p_row ->> 'product_name'),
          p_row ->> 'variant_id', p_row ->> 'store_product_id', p_row ->> 'product_name', p_row ->> 'brand', p_row ->> 'pack',
          (p_row ->> 'price_paise')::int, p_row ->> 'image', coalesce((p_row ->> 'quantity')::int, 1), p_added_by)
  on conflict (household_id, variant_id) where order_id is null and removed_at is null
  do update set quantity = excluded.quantity, price_paise = excluded.price_paise, pack = excluded.pack, product_name = excluded.product_name
  returning id into v_id;
  update private.zepto_connections set quote = null where household_id = p_household;
  return v_id;
end;
$$;

create or replace function public.zepto_srv_line_remove(p_household uuid, p_line uuid)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.zepto_cart_lines set removed_at = now() where id = p_line and household_id = p_household and order_id is null and removed_at is null;
  update private.zepto_connections set quote = null where household_id = p_household;
$$;

-- A person tapped Pay and Zepto made the order: the open lines become that order's lines.
create or replace function public.zepto_srv_order_placed(p_household uuid, p_member uuid, p_zepto_order text, p_status text, p_zepto_status text,
                                                         p_total_paise int, p_bill jsonb, p_pay_link text)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.zepto_orders (household_id, zepto_order_id, status, zepto_status, total_paise, bill, pay_link, placed_by, placed_by_name, paid_at)
  values (p_household, p_zepto_order, 'awaiting_payment', p_zepto_status, p_total_paise, coalesce(p_bill, '[]'), p_pay_link, p_member, private.member_name(p_member), null)
  on conflict (household_id, zepto_order_id) do update set zepto_status = excluded.zepto_status, pay_link = coalesce(excluded.pay_link, public.zepto_orders.pay_link)
  returning id into v_id;
  update public.zepto_cart_lines set order_id = v_id where household_id = p_household and order_id is null and removed_at is null;
  update private.zepto_connections set quote = null where household_id = p_household;
  if p_status <> 'awaiting_payment' then perform public.zepto_srv_order_status(v_id, p_status, p_zepto_status); end if;
  return v_id;
end;
$$;

-- What Zepto says about an order now. Paid: the things it covers come off the list, and the home is told.
-- Failed: the lines go back to the cart so the home can try again.
create or replace function public.zepto_srv_order_status(p_order uuid, p_status text, p_zepto_status text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare o public.zepto_orders;
begin
  select * into o from public.zepto_orders where id = p_order for update;
  if o.id is null or o.status <> 'awaiting_payment' then
    update public.zepto_orders set zepto_status = p_zepto_status where id = p_order;
    return;
  end if;
  update public.zepto_orders set status = p_status, zepto_status = p_zepto_status, paid_at = case when p_status = 'paid' then now() end where id = p_order;
  if p_status = 'paid' then
    update public.shopping_items s set bought_at = now(), bought_by = o.placed_by
    where s.household_id = o.household_id and s.bought_at is null and s.removed_at is null
      and s.id in (select l.list_row from public.zepto_cart_lines l where l.order_id = o.id and l.list_row is not null);
    perform private.add_event(o.household_id, 'zepto',
      'Paid: Zepto is bringing ' || (select count(*) from public.zepto_cart_lines where order_id = o.id) || ' items',
      coalesce(o.placed_by_name, 'Someone at home') || ' paid ₹' || trim(to_char(o.total_paise / 100.0, 'FM99,99,990.##'), '.') || '. Zepto usually arrives in about 10 minutes.', 'zepto-paid-' || o.id);
  elsif p_status = 'failed' then
    -- Back to the cart, unless the same pack is already there again.
    update public.zepto_cart_lines l set order_id = null
    where l.order_id = o.id and not exists (select 1 from public.zepto_cart_lines x where x.household_id = l.household_id and x.variant_id = l.variant_id and x.order_id is null and x.removed_at is null);
  end if;
end;
$$;

create or replace function public.zepto_srv_orders_waiting()
returns table (id uuid, household_id uuid, zepto_order_id text)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.household_id, o.zepto_order_id from public.zepto_orders o
  where o.status = 'awaiting_payment' and o.created_at > now() - interval '2 hours';
$$;

-- An order nobody paid for in 30 minutes is over.
create or replace function public.zepto_srv_expire_orders()
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare r record;
begin
  for r in select id from public.zepto_orders where status = 'awaiting_payment' and created_at < now() - interval '30 minutes' loop
    perform public.zepto_srv_order_status(r.id, 'failed', 'Not paid in time');
  end loop;
end;
$$;

-- Homes the worker should look at now: connected, signed in, an address chosen, and either
--   'fill'      it is past 7 pm in India, today's fill has not run, and the list has things for tomorrow not yet in the cart, or
--   'reminder'  the cook comes within the hour, the cart Sorted filled is still unpaid, and no reminder went today.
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
                where s.household_id = c.household_id and s.bought_at is null and s.removed_at is null
                  and (s.for_date is null or s.for_date <= t.today + 1)
                  and not exists (select 1 from public.zepto_cart_lines l where l.list_row = s.id and l.order_id is null and l.removed_at is null))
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

-- Take today's fill or reminder for this home. True once a day; false if it was already taken,
-- so a fill that fails is not tried again every minute (the home can still tap "Build cart").
create or replace function public.zepto_srv_daily_take(p_household uuid, p_kind text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into private.zepto_daily (household_id, day, kind) values (p_household, private.today_ist(), p_kind) on conflict do nothing;
  return found;
end;
$$;

create or replace function public.zepto_srv_tell(p_household uuid, p_title text, p_body text, p_dedupe text)
returns void language sql volatile security definer set search_path = ''
as $$ select private.add_event(p_household, 'zepto', p_title, p_body, p_dedupe || '-' || private.today_ist()); $$;

-- What the 7 pm fill should look for: tomorrow's open list rows that have no cart line yet.
create or replace function public.zepto_srv_list_due(p_household uuid, p_all boolean default false)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'for_date', s.for_date,
           'names', coalesce(to_jsonb(i.names), '[]'::jsonb), 'price_per', i.price_per) order by s.needed_by nulls last, s.created_at), '[]'::jsonb)
  from public.shopping_items s left join public.items i on i.id = s.item_id
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null
    and (p_all or s.for_date is null or s.for_date <= private.today_ist() + 1)
    and not exists (select 1 from public.zepto_cart_lines l where l.list_row = s.id and l.order_id is null and l.removed_at is null);
$$;

-- Only the server may call any zepto_srv_* function.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'zepto\_srv\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
