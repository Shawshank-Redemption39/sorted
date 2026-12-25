-- The kitchen's memory: a diary of everything Sorted hears about food at home.
--
-- Nobody fills it in. A paid Zepto order, a row ticked off the list, a cooked meal, and the check
-- before cooking each add a line. Lines are never rewritten: taking something back marks its line
-- undone. What is at home now is worked out from the diary by packages/engines/src/kitchen, so a
-- better way of estimating can be run over the whole history.
--
-- Private: the app reads its own home's diary only through kitchen_facts(); the cook's side never
-- does. A mistake here must never stop a meal being marked cooked or an order being paid, so the
-- triggers run at the end of the transaction and only warn if something goes wrong.

-- 1. How each item runs down (catalog/kitchen.yaml).
alter table public.items
  add column daily_g numeric check (daily_g is null or daily_g > 0),
  add column keeps_days int check (keeps_days is null or keeps_days > 0),
  add column buy_g numeric check (buy_g is null or buy_g > 0);
comment on column public.items.daily_g is 'Grams (or ml) one person uses in a day outside planned dishes: milk in tea, fruit. A starting guess.';
comment on column public.items.keeps_days is 'Days it stays good at home, when that differs from shelf_life_days.';
comment on column public.items.buy_g is 'Grams (or ml) a home usually buys at once, used when nobody said how much.';

-- 2. The diary.
create table private.kitchen_events (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text references public.items (id),     -- null: something that isn't in Sorted's catalog
  name text not null,
  what text not null check (what in ('bought', 'used', 'seen', 'plenty', 'low', 'out', 'spoiled')),
  amount_g numeric check (amount_g is null or amount_g > 0), -- grams or ml. seen: at least this much was there. out: less than this
  how text not null check (how in ('zepto', 'list', 'meal', 'cook', 'family')),
  said_by uuid references public.members (id) on delete set null,
  detail text,                                    -- the dish it was used in
  source_key text not null,                       -- what added the line: "meal:<id>", "list:<id>", "zepto:<id>"
  at timestamptz not null,                        -- when it happened
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table private.kitchen_events is 'The kitchen diary: one line each time Sorted hears something about food at home. Written by the server only.';
create index kitchen_events_home on private.kitchen_events (household_id, at);
-- The same source can say a thing about an item once, until it is taken back.
create unique index kitchen_events_once on private.kitchen_events (source_key, what, coalesce(item_id, lower(name))) where undone_at is null;
alter table private.kitchen_events enable row level security;
revoke all on private.kitchen_events from public, anon, authenticated;
grant select, insert, update, delete on private.kitchen_events to service_role;

-- "500 g", "2 x 200 ml", "1 kg", "6 pcs", "1 bunch" -> grams or ml. Null when the pack doesn't say.
create or replace function private.pack_g(p_pack text, p_item text)
returns numeric language plpgsql stable security definer set search_path = ''
as $$
declare
  t text := replace(lower(coalesce(p_pack, '')), ',', '');
  m text[];
  i public.items;
begin
  m := regexp_match(t, '(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|grams?|gms?|g|ml|litres?|liters?|ltr|l)\M');
  if m is not null then
    return nullif(coalesce(m[1], '1')::numeric * m[2]::numeric * case when m[3] in ('kg', 'l', 'ltr') or m[3] like 'lit%' then 1000 else 1 end, 0);
  end if;
  select * into i from public.items where id = p_item;
  m := regexp_match(t, '(\d+)\s*(?:pcs?|pieces?|units?|nos?|eggs?)\M');
  if m is not null then return nullif(m[1]::numeric * i.grams_piece, 0); end if;
  m := regexp_match(t, '(\d+)\s*(?:bunch(?:es)?|packs?|packets?)\M');
  if m is not null then return nullif(m[1]::numeric * i.grams_pack, 0); end if;
  return null;
end;
$$;
revoke execute on function private.pack_g(text, text) from public, anon, authenticated;

-- What one meal needs of each item, in grams for the people eating: the dish as this home makes it,
-- plus the everyday masalas and oil that are never asked about.
create or replace function private.meal_needs(p_meal uuid)
returns table (item_id text, name text, grams numeric, dishes text)
language sql stable security definer set search_path = ''
as $$
  with m as (select * from public.meals where id = p_meal),
  d as (
    select md.*, m.household_id, private.people_for(m.household_id, m.date, m.meal) as people,
           case md.made when 'less' then 0.75 when 'more' then 1.25 else 1 end as made_by
    from public.meal_dishes md join m on m.id = md.meal_id
  ),
  lines as (
    select x ->> 'item_id' as item_id, x ->> 'name' as name, d.dish_id, d.name as dish, d.people, d.made_by
    from d, jsonb_array_elements(private.dish_for_meal(d.household_id, d.dish_id, d.home_dish_id, d.left_out, d.added) -> 'ingredients') x
    union all
    select i.id, i.name, d.dish_id, d.name, d.people, d.made_by
    from d
    join public.recipes r on r.catalog_key = d.dish_id
    join public.recipe_ingredients ri on ri.recipe_id = r.id
    join public.items i on i.id = ri.item_id and i.assumed_present
  )
  select l.item_id, min(l.name),
    sum(case
          when i.id is null then null
          when ri.role = 'masala' then coalesce(i.grams_masala, i.grams_little, 3)
          when ri.amount_kind = 'count' then ri.amount_count * i.grams_piece
          when ri.amount_kind = 'lot' then coalesce(i.grams_lot, i.grams_piece * 2)
          else coalesce(i.grams_little, i.grams_lot / 4, i.grams_piece, i.grams_masala, case when i.shelf = 'masalas' then 3 end)
        end * l.people / 4.0 * l.made_by),
    string_agg(distinct lower(l.dish), ', ')
  from lines l
  left join public.items i on i.id = l.item_id
  left join public.recipes r on r.catalog_key = l.dish_id
  left join public.recipe_ingredients ri on ri.recipe_id = r.id and ri.item_id = l.item_id
  group by l.item_id, coalesce(l.item_id, lower(l.name));
$$;
revoke execute on function private.meal_needs(uuid) from public, anon, authenticated;

-- 3. What adds lines. Each function makes the diary agree with its source, and can be run again safely.

-- A cooked meal uses its food; a checked meal's food was there, except what was reported missing.
create or replace function private.kitchen_from_meal(p_meal uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  m public.meals;
  k text := 'meal:' || p_meal;
begin
  select * into m from public.meals where id = p_meal;
  update private.kitchen_events e set undone_at = now() where e.source_key = k and e.undone_at is null;
  if m.id is null then return; end if;
  if m.checked_at is not null then
    insert into private.kitchen_events (household_id, item_id, name, what, amount_g, how, source_key, at)
    select m.household_id, n.item_id, n.name, 'seen', n.grams, case when m.checked_by = 'cook' then 'cook' else 'family' end, k, m.checked_at
    from private.meal_needs(m.id) n
    where not exists (select 1 from public.items i where i.id = n.item_id and i.assumed_present) -- nobody was asked about these
      and not exists (select 1 from public.shopping_items s
                      where s.household_id = m.household_id and s.for_date = m.date -- short for one of the day's meals is short
                        and coalesce(s.item_id, lower(s.name)) = coalesce(n.item_id, lower(n.name)));
  end if;
  if m.cooked_at is not null then
    insert into private.kitchen_events (household_id, item_id, name, what, amount_g, how, said_by, detail, source_key, at)
    select m.household_id, n.item_id, n.name, 'used', n.grams, 'meal', m.cooked_by, n.dishes, k, m.cooked_at
    from private.meal_needs(m.id) n;
  end if;
end;
$$;
revoke execute on function private.kitchen_from_meal(uuid) from public, anon, authenticated;

-- A list row: the cook (or a check) said it ran out or is low; ticking it off means it was bought.
-- Someone at home simply adding a thing to the list wants more of it: that is low, not finished.
create or replace function private.kitchen_from_list(p_row uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  s public.shopping_items;
  open_row public.shopping_items;
  k text := 'list:' || p_row;
  v_what text;
begin
  select * into s from public.shopping_items where id = p_row;
  if s.id is null then return; end if;
  v_what := case when s.status = 'out' and (s.source = 'cook' or s.for_date is not null) then 'out' else 'low' end;
  update private.kitchen_events e set undone_at = now()
  where e.source_key = k and e.undone_at is null
    and ((e.what in ('out', 'low') and (e.what <> v_what or (s.removed_at is not null and s.bought_at is null)))
         or (e.what = 'bought' and s.bought_at is null));
  if s.removed_at is null or s.bought_at is not null then
    -- "Out" at a check often means "not enough for this meal": keep how much the meals needed.
    insert into private.kitchen_events (household_id, item_id, name, what, amount_g, how, source_key, at)
    values (s.household_id, s.item_id, s.name, v_what,
            case when v_what = 'out' and s.item_id is not null then (
              select sum(n.grams) from public.meals m, lateral private.meal_needs(m.id) n
              where m.household_id = s.household_id and m.date = s.for_date and m.meal = any (s.for_meals) and n.item_id = s.item_id) end,
            s.source, k, s.created_at)
    on conflict do nothing;
  end if;
  if s.bought_at is not null then
    open_row := s;
    open_row.bought_at := null;
    -- A paid Zepto order that covers this row has its own line, with the amount.
    if not exists (select 1 from public.zepto_orders o join public.zepto_cart_lines l on l.order_id = o.id
                   where o.household_id = s.household_id and o.status = 'paid' and o.paid_at = s.bought_at
                     and private.cart_line_covers(l, open_row)) then
      insert into private.kitchen_events (household_id, item_id, name, what, how, said_by, source_key, at)
      values (s.household_id, s.item_id, s.name, 'bought', 'list', s.bought_by, k, s.bought_at)
      on conflict do nothing;
    end if;
  end if;
end;
$$;
revoke execute on function private.kitchen_from_list(uuid) from public, anon, authenticated;

create or replace function private.kitchen_from_zepto(p_purchase uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  z private.zepto_purchases;
  v_item text;
  v_name text;
begin
  select * into z from private.zepto_purchases where id = p_purchase;
  if z.id is null then return; end if;
  v_item := z.item_id;
  if v_item is null then
    -- Picked by hand in the cart: the list row it covered says what it is.
    select s.item_id, s.name into v_item, v_name
    from public.shopping_items s
    join public.zepto_cart_lines l on l.order_id = z.order_id and l.variant_id = z.variant_id
    where s.household_id = z.household_id and s.bought_at = z.bought_at and s.item_id is not null
      and (l.list_row = s.id or coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(s.name), '([^[:alnum:] ])', '\\\1', 'g') || '\M'))
    limit 1;
  end if;
  insert into private.kitchen_events (household_id, item_id, name, what, amount_g, how, source_key, at)
  values (z.household_id, v_item, coalesce((select i.name from public.items i where i.id = v_item), v_name, z.product_name),
          'bought', z.quantity * private.pack_g(z.pack, v_item), 'zepto', 'zepto:' || z.id, z.bought_at)
  on conflict do nothing;
end;
$$;
revoke execute on function private.kitchen_from_zepto(uuid) from public, anon, authenticated;

create or replace function private.kitchen_note()
returns trigger language plpgsql volatile security definer set search_path = ''
as $$
begin
  begin
    if tg_table_name = 'meals' then perform private.kitchen_from_meal(new.id);
    elsif tg_table_name = 'meal_dishes' then perform private.kitchen_from_meal(new.meal_id);
    elsif tg_table_name = 'shopping_items' then perform private.kitchen_from_list(new.id);
    else perform private.kitchen_from_zepto(new.id);
    end if;
  exception when others then
    raise warning 'kitchen diary: % %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function private.kitchen_note() from public, anon, authenticated;

-- At the end of the transaction, so the dishes, the check's missing things and the order are all saved.
create constraint trigger kitchen_note_meal after update on public.meals
  deferrable initially deferred for each row
  when (old.cooked_at is distinct from new.cooked_at or old.checked_at is distinct from new.checked_at)
  execute function private.kitchen_note();
create constraint trigger kitchen_note_made after update on public.meal_dishes
  deferrable initially deferred for each row when (old.made is distinct from new.made)
  execute function private.kitchen_note();
create constraint trigger kitchen_note_list_new after insert on public.shopping_items
  deferrable initially deferred for each row execute function private.kitchen_note();
create constraint trigger kitchen_note_list after update on public.shopping_items
  deferrable initially deferred for each row
  when (old.status is distinct from new.status or old.bought_at is distinct from new.bought_at or old.removed_at is distinct from new.removed_at)
  execute function private.kitchen_note();
create constraint trigger kitchen_note_zepto after insert on private.zepto_purchases
  deferrable initially deferred for each row execute function private.kitchen_note();

-- 4. What the app reads: this home's diary, how those items run down, and what coming meals need.
create or replace function public.kitchen_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  return jsonb_build_object(
    'eaters', (select h.eaters from public.households h where h.id = p_household),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'item_id', e.item_id, 'name', e.name, 'what', e.what, 'amount_g', e.amount_g,
               'how', e.how, 'by', private.member_name(e.said_by), 'detail', e.detail, 'at', e.at) order by e.at, e.id)
      from private.kitchen_events e
      where e.household_id = p_household and e.undone_at is null and e.at > now() - interval '120 days'), '[]'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'shelf', i.shelf, 'daily_g', i.daily_g, 'buy_g', i.buy_g,
               'keeps_days', coalesce(i.keeps_days, i.shelf_life_days, case i.freshness when 'fast' then 4 when 'week' then 7 end),
               'everyday', i.assumed_present))
      from public.items i
      where i.id in (select e.item_id from private.kitchen_events e where e.household_id = p_household and e.undone_at is null)), '[]'),
    'needs', coalesce((
      select jsonb_agg(jsonb_build_object('date', m.date, 'meal', m.meal, 'item_id', n.item_id, 'name', n.name, 'grams', n.grams) order by m.date, m.meal, n.name)
      from public.meals m, lateral private.meal_needs(m.id) n
      where m.household_id = p_household and m.no_cooking is null and m.cooked_at is null and m.not_cooked_at is null
        and m.date between private.today_ist() and private.today_ist() + 7), '[]')
  );
end;
$$;
revoke execute on function public.kitchen_facts(uuid) from public, anon;
grant execute on function public.kitchen_facts(uuid) to authenticated, service_role;

-- 5. The numbers from catalog/kitchen.yaml.
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'ajwain';
update public.items set daily_g = 5, keeps_days = null, buy_g = 250 where id = 'almonds';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'amchur';
update public.items set daily_g = 30, keeps_days = null, buy_g = 600 where id = 'apple';
update public.items set daily_g = null, keeps_days = null, buy_g = 5000 where id = 'atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'bajra_atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'baking_soda';
update public.items set daily_g = 40, keeps_days = null, buy_g = 600 where id = 'banana';
update public.items set daily_g = null, keeps_days = null, buy_g = 50 where id = 'bay_leaf';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'beetroot';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'besan';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'big_brinjal';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'bitter_gourd';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'black_pepper';
update public.items set daily_g = null, keeps_days = null, buy_g = 700 where id = 'bottle_gourd';
update public.items set daily_g = 25, keeps_days = null, buy_g = 400 where id = 'bread';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'brinjal';
update public.items set daily_g = 4, keeps_days = 60, buy_g = 100 where id = 'butter';
update public.items set daily_g = 40, keeps_days = null, buy_g = 200 where id = 'buttermilk';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'cabbage';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'capsicum';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'carrot';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'cashew';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'cauliflower';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'chaat_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'chana_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'cheese';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'chicken';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'chilka_moong';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'chole_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'cluster_beans';
update public.items set daily_g = null, keeps_days = null, buy_g = 150 where id = 'coconut';
update public.items set daily_g = null, keeps_days = null, buy_g = 460 where id = 'coconut_oil';
update public.items set daily_g = 2, keeps_days = null, buy_g = 100 where id = 'coffee';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'colocasia';
update public.items set daily_g = 5, keeps_days = null, buy_g = 920 where id = 'cooking_oil';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'coriander_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'coriander_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'corn';
update public.items set daily_g = 15, keeps_days = null, buy_g = 500 where id = 'cucumber';
update public.items set daily_g = 40, keeps_days = null, buy_g = 400 where id = 'curd';
update public.items set daily_g = null, keeps_days = null, buy_g = 30 where id = 'curry_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'dalia';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'desiccated_coconut';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'dill_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'dosa_batter';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'drumstick';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'dry_ginger';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'dry_red_chilli';
update public.items set daily_g = 12, keeps_days = null, buy_g = 300 where id = 'egg';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'fenugreek_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'fish';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'french_beans';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'fresh_cream';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'frozen_peas';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'garam_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'garlic';
update public.items set daily_g = 3, keeps_days = null, buy_g = 455 where id = 'ghee';
update public.items set daily_g = 1, keeps_days = null, buy_g = 100 where id = 'ginger';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'ginger_garlic_paste';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'goda_masala';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'grapes';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'green_chilli';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'green_peas';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'groundnut_oil';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'guava';
update public.items set daily_g = null, keeps_days = null, buy_g = 50 where id = 'hing';
update public.items set daily_g = 2, keeps_days = null, buy_g = 500 where id = 'honey';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'idli_rice';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'jaggery';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'jeera';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'jeera_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'jowar_atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'kabuli_chana';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'kala_chana';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'kalonji';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'kashmiri_chilli';
update public.items set daily_g = null, keeps_days = null, buy_g = 50 where id = 'kasuri_methi';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'kitchen_king';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'kokum';
update public.items set daily_g = 3, keeps_days = null, buy_g = 160 where id = 'lemon';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'lobia';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'maida';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'masoor_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'matki';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'methi_seeds';
update public.items set daily_g = 200, keeps_days = null, buy_g = 1000 where id = 'milk';
update public.items set daily_g = null, keeps_days = null, buy_g = 50 where id = 'mint';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'moong_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'mushroom';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'mustard_greens';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'mustard_oil';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'mustard_seeds';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'mutton';
update public.items set daily_g = 8, keeps_days = null, buy_g = 280 where id = 'noodles';
update public.items set daily_g = 5, keeps_days = null, buy_g = 1000 where id = 'oats';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'okra';
update public.items set daily_g = 10, keeps_days = null, buy_g = 1000 where id = 'onion';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'orange';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'panch_phoron';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'paneer';
update public.items set daily_g = 3, keeps_days = null, buy_g = 200 where id = 'papad';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'papaya';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'parwal';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'pasta';
update public.items set daily_g = 20, keeps_days = null, buy_g = 400 where id = 'pav';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'pav_bhaji_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'peanuts';
update public.items set daily_g = 4, keeps_days = null, buy_g = 400 where id = 'pickle';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'poha';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'pomegranate';
update public.items set daily_g = null, keeps_days = null, buy_g = 50 where id = 'poppy_seeds';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'potato';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'prawns';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'pumpkin';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'radish';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'ragi_flour';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'raisins';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'rajma';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'rasam_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'raw_banana';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'raw_mango';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'red_chilli_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 5000 where id = 'rice';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'rice_flour';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'ridge_gourd';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'sabudana';
update public.items set daily_g = 2, keeps_days = null, buy_g = 1000 where id = 'salt';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'sambar_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'saunf';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'sesame';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'sev';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'soy_sauce';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'soya_chunks';
update public.items set daily_g = null, keeps_days = null, buy_g = 250 where id = 'spinach';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'spring_onion';
update public.items set daily_g = 12, keeps_days = null, buy_g = 1000 where id = 'sugar';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'suji';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750 where id = 'sweet_lime';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'sweet_potato';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'tamarind';
update public.items set daily_g = 4, keeps_days = null, buy_g = 250 where id = 'tea';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'tindora';
update public.items set daily_g = null, keeps_days = null, buy_g = 200 where id = 'tofu';
update public.items set daily_g = 8, keeps_days = 7, buy_g = 500 where id = 'tomato';
update public.items set daily_g = 4, keeps_days = null, buy_g = 1000 where id = 'tomato_ketchup';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'toor_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'turmeric';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'urad_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'vermicelli';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'whole_masoor';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'whole_moong';
update public.items set daily_g = null, keeps_days = null, buy_g = 100 where id = 'whole_spices';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000 where id = 'whole_urad';
update public.items set daily_g = null, keeps_days = null, buy_g = 500 where id = 'yam';

-- 6. Start each home's diary from what Sorted already heard, so nobody starts empty.
do $$
declare r record;
begin
  for r in select id from public.shopping_items where created_at > now() - interval '120 days' order by created_at loop
    perform private.kitchen_from_list(r.id);
  end loop;
  for r in select id from private.zepto_purchases order by bought_at loop
    perform private.kitchen_from_zepto(r.id);
  end loop;
  for r in select id from public.meals where cooked_at is not null or checked_at is not null order by date loop
    perform private.kitchen_from_meal(r.id);
  end loop;
end;
$$;
