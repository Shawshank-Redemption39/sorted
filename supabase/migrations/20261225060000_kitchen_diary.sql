-- The kitchen's memory: a diary of what Sorted hears about food at home.
--
-- Nobody fills it in. A paid Zepto order and a row on the shopping list each add a line, and so does a
-- tap on At home. What cooking used and what a check saw are not stored again: meals already say it,
-- so kitchen_facts() works those lines out when it is read. Lines are never rewritten: taking something
-- back marks its line undone. What is at home now is worked out by packages/engines/src/kitchen, so a
-- better way of estimating can be run over the whole history.
--
-- Private: the app reads its own home's diary only through kitchen_facts(); the cook's side never
-- does. A mistake here must never stop an order being paid or the list being changed, so the
-- triggers run at the end of the transaction and only warn if something goes wrong.

-- 1. How each item runs down (catalog/kitchen.yaml).
alter table public.items
  add column daily_g numeric check (daily_g is null or daily_g > 0),
  add column keeps_days int check (keeps_days is null or keeps_days > 0),
  add column buy_g numeric check (buy_g is null or buy_g > 0),
  add column track text not null default 'yesno' check (track in ('amount', 'yesno', 'no'));
comment on column public.items.daily_g is 'Grams (or ml) one person uses in a day outside planned dishes: milk in tea, fruit. A starting guess.';
comment on column public.items.keeps_days is 'Days it stays good at home, when that differs from shelf_life_days.';
comment on column public.items.buy_g is 'Grams (or ml) a home usually buys at once, used when nobody said how much.';

comment on column public.items.track is 'How closely At home follows it. amount: how much is left. yesno: there until cooked or too old. no: only what someone says.';

-- 2. The diary.
create table private.kitchen_events (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text references public.items (id),     -- null: something that isn't in Sorted's catalog
  name text not null,
  what text not null check (what in ('bought', 'seen', 'low', 'out')),
  amount_g numeric check (amount_g is null or amount_g > 0), -- grams or ml. out: less than this was there
  how text not null check (how in ('zepto', 'list', 'cook', 'family')),
  said_by uuid references public.members (id) on delete set null,
  source_key text not null,                       -- what added the line: "list:<id>", "zepto:<id>", "say:<id>"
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
  if (s.removed_at is null or s.bought_at is not null)
     -- Put there by Finished on At home, which has its own line.
     and not exists (select 1 from private.kitchen_events e where e.source_key = 'say:' || s.id and e.what = 'out') then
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
    if not exists (select 1 from public.zepto_orders o join public.zepto_cart_lines l on l.order_id = o.id and l.household_id = o.household_id
                   where l.household_id = s.household_id and o.household_id = s.household_id and o.status = 'paid' and o.paid_at = s.bought_at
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
    if tg_table_name = 'shopping_items' then perform private.kitchen_from_list(new.id);
    else perform private.kitchen_from_zepto(new.id);
    end if;
  exception when others then
    raise warning 'kitchen diary: % %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function private.kitchen_note() from public, anon, authenticated;

-- At the end of the transaction, so the check's missing things and the order are all saved.
create constraint trigger kitchen_note_list_new after insert on public.shopping_items
  deferrable initially deferred for each row execute function private.kitchen_note();
create constraint trigger kitchen_note_list after update on public.shopping_items
  deferrable initially deferred for each row
  when (old.status is distinct from new.status or old.bought_at is distinct from new.bought_at or old.removed_at is distinct from new.removed_at)
  execute function private.kitchen_note();
create constraint trigger kitchen_note_zepto after insert on private.zepto_purchases
  deferrable initially deferred for each row execute function private.kitchen_note();

-- 4. At home: a member says a thing is finished, low, or there after all.
create or replace function public.kitchen_say(p_household uuid, p_item text, p_name text, p_what text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_name text := coalesce((select i.name from public.items i where i.id = p_item), nullif(trim(p_name), ''));
  v_key text := coalesce(p_item, lower(v_name));
  v_what text := case p_what when 'have' then 'seen' else p_what end;
  v_me uuid;
  v_row uuid;
begin
  perform private.require_member(p_household);
  if v_name is null or p_what is null or p_what not in ('out', 'low', 'have') then
    raise exception 'Say what it is, and whether it is out, low or there' using errcode = 'invalid_parameter_value';
  end if;
  perform 1 from public.households where id = p_household for update; -- two taps at once count as one
  v_me := private.my_member_id(p_household);

  if p_what = 'out' then
    select s.id into v_row from public.shopping_items s
    where s.household_id = p_household and s.bought_at is null and s.removed_at is null
      and (coalesce(s.item_id, lower(s.name)) = v_key or lower(s.name) = lower(v_name));
    if v_row is not null then
      -- Already on the list: that row stays as it is.
      v_row := null;
    else
      v_row := private.add_needed(p_household, p_item, v_name, 'out', null, '{}', null, 'family', private.member_name(v_me));
    end if;
  elsif p_what = 'have' then
    -- It is at home, so it comes off the list, whoever put it there (Finished, someone at home, or the cook).
    update public.shopping_items s set removed_at = now()
    where s.household_id = p_household and s.bought_at is null and s.removed_at is null
      and (coalesce(s.item_id, lower(s.name)) = v_key or lower(s.name) = lower(v_name));
  end if;

  -- A second tap within the hour adds nothing.
  if v_row is null and (
      select e.what from private.kitchen_events e
      where e.household_id = p_household and coalesce(e.item_id, lower(e.name)) = v_key and e.undone_at is null and e.at > now() - interval '1 hour'
      order by e.at desc, e.id desc limit 1) = v_what then return; end if;
  insert into private.kitchen_events (household_id, item_id, name, what, how, said_by, source_key, at)
  values (p_household, p_item, v_name, v_what, 'family', v_me,
          'say:' || coalesce(v_row, gen_random_uuid()), now());
end;
$$;
revoke execute on function public.kitchen_say(uuid, text, text, text) from public, anon;
grant execute on function public.kitchen_say(uuid, text, text, text) to authenticated, service_role;

-- 5. What the app reads: this home's diary, how those items run down, and what coming meals need.
-- The last 60 days: several packs of dal or atta, and quick to read. A cooked meal used its food; a checked meal's food was there, except what was reported missing.
create or replace function public.kitchen_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v jsonb;
begin
  perform private.require_member(p_household);
  with m as materialized (
    select x.* from public.meals x
    where x.household_id = p_household and x.date > private.today_ist() - 60 and x.date <= private.today_ist() + 7
      and (x.cooked_at is not null or x.checked_at is not null
           or (x.no_cooking is null and x.not_cooked_at is null and x.date >= private.today_ist()))
  ),
  n as materialized (
    select m.id as meal_id, m.date, m.meal, m.cooked_at, m.cooked_by, m.checked_at, m.checked_by, m.no_cooking, m.not_cooked_at,
           x.item_id, x.name, x.grams, x.dishes, coalesce(i.track, 'yesno') as track, coalesce(i.assumed_present, false) as everyday
    from m cross join lateral private.meal_needs(m.id) x left join public.items i on i.id = x.item_id
  ),
  e as materialized (
    select k.id, k.item_id, k.name, k.what, k.amount_g, k.how, private.member_name(k.said_by) as by, null::text as detail, k.at
    from private.kitchen_events k
    where k.household_id = p_household and k.undone_at is null and k.at > now() - interval '60 days'
    union all
    select 0, n.item_id, n.name, 'seen', n.grams, case when n.checked_by = 'cook' then 'cook' else 'family' end, null, null, n.checked_at
    from n
    where n.checked_at is not null and not n.everyday -- nobody was asked about everyday things
      and not exists (select 1 from public.shopping_items s
                      where s.household_id = p_household and s.for_date = n.date -- short for one of the day's meals is short
                        and coalesce(s.item_id, lower(s.name)) = coalesce(n.item_id, lower(n.name)))
    union all
    select 0, n.item_id, n.name, 'used', n.grams, 'meal', private.member_name(n.cooked_by), n.dishes, n.cooked_at
    from n where n.cooked_at is not null and n.track <> 'no'
  ),
  needs as (
    select * from n where n.no_cooking is null and n.cooked_at is null and n.not_cooked_at is null and n.date >= private.today_ist()
  )
  select jsonb_build_object(
    'eaters', (select h.eaters from public.households h where h.id = p_household),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'item_id', e.item_id, 'name', e.name, 'what', e.what, 'amount_g', e.amount_g,
               'how', e.how, 'by', e.by, 'detail', e.detail, 'at', e.at) order by e.at, e.id) from e), '[]'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'shelf', i.shelf, 'daily_g', i.daily_g, 'buy_g', i.buy_g,
               'keeps_days', coalesce(i.keeps_days, i.shelf_life_days, case i.freshness when 'fast' then 4 when 'week' then 7 end),
               'everyday', i.assumed_present, 'track', i.track))
      from public.items i
      where i.id in (select e.item_id from e union select needs.item_id from needs)), '[]'),
    'needs', coalesce((
      select jsonb_agg(jsonb_build_object('date', x.date, 'meal', x.meal, 'item_id', x.item_id, 'name', x.name, 'grams', x.grams) order by x.date, x.meal, x.name)
      from needs x), '[]')
  ) into v;
  return v;
end;
$$;
revoke execute on function public.kitchen_facts(uuid) from public, anon;
grant execute on function public.kitchen_facts(uuid) to authenticated, service_role;

-- 6. The numbers from catalog/kitchen.yaml.
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'ajwain';
update public.items set daily_g = 5, keeps_days = null, buy_g = 250, track = 'no' where id = 'almonds';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'amchur';
update public.items set daily_g = 30, keeps_days = null, buy_g = 600, track = 'yesno' where id = 'apple';
update public.items set daily_g = null, keeps_days = null, buy_g = 5000, track = 'amount' where id = 'atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'bajra_atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'baking_soda';
update public.items set daily_g = 40, keeps_days = null, buy_g = 600, track = 'yesno' where id = 'banana';
update public.items set daily_g = null, keeps_days = null, buy_g = 50, track = 'no' where id = 'bay_leaf';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'beetroot';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'amount' where id = 'besan';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'big_brinjal';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'bitter_gourd';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'black_pepper';
update public.items set daily_g = null, keeps_days = null, buy_g = 700, track = 'yesno' where id = 'bottle_gourd';
update public.items set daily_g = 25, keeps_days = null, buy_g = 400, track = 'yesno' where id = 'bread';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'brinjal';
update public.items set daily_g = 4, keeps_days = 60, buy_g = 100, track = 'amount' where id = 'butter';
update public.items set daily_g = 40, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'buttermilk';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'cabbage';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'capsicum';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'carrot';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'cashew';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'cauliflower';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'chaat_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'chana_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'cheese';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'chicken';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'chilka_moong';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'chole_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'cluster_beans';
update public.items set daily_g = null, keeps_days = null, buy_g = 150, track = 'yesno' where id = 'coconut';
update public.items set daily_g = null, keeps_days = null, buy_g = 460, track = 'amount' where id = 'coconut_oil';
update public.items set daily_g = 2, keeps_days = null, buy_g = 100, track = 'amount' where id = 'coffee';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'colocasia';
update public.items set daily_g = 5, keeps_days = null, buy_g = 920, track = 'amount' where id = 'cooking_oil';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'coriander_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'coriander_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'yesno' where id = 'corn';
update public.items set daily_g = 15, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'cucumber';
update public.items set daily_g = 40, keeps_days = null, buy_g = 400, track = 'amount' where id = 'curd';
update public.items set daily_g = null, keeps_days = null, buy_g = 30, track = 'yesno' where id = 'curry_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'dalia';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'desiccated_coconut';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'dill_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'yesno' where id = 'dosa_batter';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'drumstick';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'dry_ginger';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'dry_red_chilli';
update public.items set daily_g = 12, keeps_days = null, buy_g = 300, track = 'amount' where id = 'egg';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'fenugreek_leaves';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'fish';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'french_beans';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'yesno' where id = 'fresh_cream';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'no' where id = 'frozen_peas';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'garam_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'garlic';
update public.items set daily_g = 3, keeps_days = null, buy_g = 455, track = 'amount' where id = 'ghee';
update public.items set daily_g = 1, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'ginger';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'no' where id = 'ginger_garlic_paste';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'goda_masala';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'grapes';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'green_chilli';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'green_peas';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'groundnut_oil';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'guava';
update public.items set daily_g = null, keeps_days = null, buy_g = 50, track = 'no' where id = 'hing';
update public.items set daily_g = 2, keeps_days = null, buy_g = 500, track = 'no' where id = 'honey';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'idli_rice';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'no' where id = 'jaggery';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'jeera';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'jeera_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'jowar_atta';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'kabuli_chana';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'kala_chana';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'kalonji';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'kashmiri_chilli';
update public.items set daily_g = null, keeps_days = null, buy_g = 50, track = 'no' where id = 'kasuri_methi';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'kitchen_king';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'kokum';
update public.items set daily_g = 3, keeps_days = null, buy_g = 160, track = 'yesno' where id = 'lemon';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'lobia';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'amount' where id = 'maida';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'masoor_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'matki';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'methi_seeds';
update public.items set daily_g = 200, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'milk';
update public.items set daily_g = null, keeps_days = null, buy_g = 50, track = 'yesno' where id = 'mint';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'moong_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'mushroom';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'yesno' where id = 'mustard_greens';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'mustard_oil';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'mustard_seeds';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'mutton';
update public.items set daily_g = 8, keeps_days = null, buy_g = 280, track = 'no' where id = 'noodles';
update public.items set daily_g = 5, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'oats';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'okra';
update public.items set daily_g = 10, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'onion';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'orange';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'panch_phoron';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'paneer';
update public.items set daily_g = 3, keeps_days = null, buy_g = 200, track = 'no' where id = 'papad';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'papaya';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'parwal';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'pasta';
update public.items set daily_g = 20, keeps_days = null, buy_g = 400, track = 'yesno' where id = 'pav';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'pav_bhaji_masala';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'amount' where id = 'peanuts';
update public.items set daily_g = 4, keeps_days = null, buy_g = 400, track = 'no' where id = 'pickle';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'amount' where id = 'poha';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'pomegranate';
update public.items set daily_g = null, keeps_days = null, buy_g = 50, track = 'no' where id = 'poppy_seeds';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'potato';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'prawns';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'pumpkin';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'radish';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'ragi_flour';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'raisins';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'rajma';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'rasam_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'raw_banana';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'raw_mango';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'red_chilli_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 5000, track = 'amount' where id = 'rice';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'rice_flour';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'ridge_gourd';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'sabudana';
update public.items set daily_g = 2, keeps_days = null, buy_g = 1000, track = 'no' where id = 'salt';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'sambar_powder';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'saunf';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'sesame';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'sev';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'soy_sauce';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'no' where id = 'soya_chunks';
update public.items set daily_g = null, keeps_days = null, buy_g = 250, track = 'yesno' where id = 'spinach';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'yesno' where id = 'spring_onion';
update public.items set daily_g = 12, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'sugar';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'amount' where id = 'suji';
update public.items set daily_g = 20, keeps_days = null, buy_g = 750, track = 'yesno' where id = 'sweet_lime';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'sweet_potato';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'no' where id = 'tamarind';
update public.items set daily_g = 4, keeps_days = null, buy_g = 250, track = 'amount' where id = 'tea';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'tindora';
update public.items set daily_g = null, keeps_days = null, buy_g = 200, track = 'yesno' where id = 'tofu';
update public.items set daily_g = 8, keeps_days = 7, buy_g = 500, track = 'amount' where id = 'tomato';
update public.items set daily_g = 4, keeps_days = null, buy_g = 1000, track = 'no' where id = 'tomato_ketchup';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'toor_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'turmeric';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'urad_dal';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'vermicelli';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'whole_masoor';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'whole_moong';
update public.items set daily_g = null, keeps_days = null, buy_g = 100, track = 'no' where id = 'whole_spices';
update public.items set daily_g = null, keeps_days = null, buy_g = 1000, track = 'amount' where id = 'whole_urad';
update public.items set daily_g = null, keeps_days = null, buy_g = 500, track = 'yesno' where id = 'yam';

-- 7. Start each home's diary from what Sorted already heard, so nobody starts empty.
do $$
declare r record;
begin
  for r in select id from public.shopping_items where created_at > now() - interval '60 days' order by created_at loop
    perform private.kitchen_from_list(r.id);
  end loop;
  for r in select id from private.zepto_purchases where bought_at > now() - interval '60 days' order by bought_at loop
    perform private.kitchen_from_zepto(r.id);
  end loop;
end;
$$;
