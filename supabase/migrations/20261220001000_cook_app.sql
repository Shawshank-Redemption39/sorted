-- The cook's side of the app.
--
-- 1. "WhatsApp se login": she sends Login to the bot, the bot replies with a link that works
--    once, for 15 minutes. Opening it ties that phone's session to her, the same way a family
--    member's phone is tied to them. Sorted still never messages her first.
-- 2. What she can read: cook_facts(), her own view of each home she said Haan for. Menus,
--    ingredients, timings and her own pay. Never the house code, the shopping list, the family's
--    updates, or another home.
-- 3. Her settings: language, read aloud, her UPI ID.
-- 4. Pay records (Hisaab): what each home pays her a month, "Mark as paid" for the family and
--    "Mil gaya" for her. Money never passes through Sorted.
-- 5. "Kitna bana": after Ban gaya she can say less, as usual or more for each dish.
--
-- Her taps in the app (Shuru, Ban gaya, what's missing, chhutti) go through the cook-app server
-- function, which runs the bot's own rules and the bot_* functions below. She has no direct
-- write to any table.

-- ---------- 1. Signing in ----------

alter table public.cooks
  add column auth_user_ids uuid[] not null default '{}',
  add column language text not null default 'hinglish' check (language in ('hinglish', 'hi', 'kn', 'te', 'ne', 'bho', 'en')),
  add column read_aloud boolean not null default false,
  add column upi_id text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9.-]{1,63}$');
comment on column public.cooks.auth_user_ids is 'The phone sessions she signed in on with a WhatsApp login link.';
comment on column public.cooks.upi_id is 'Her UPI ID, typed by her. Shown only to homes she said Haan for, so they can pay her directly.';
create index cooks_auth_user_ids on public.cooks using gin (auth_user_ids);

-- One row per login link. Only a hash of the link's secret is kept.
create table private.cook_logins (
  token_hash bytea primary key,
  cook_id uuid not null references public.cooks (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid
);
alter table private.cook_logins enable row level security;
revoke all on private.cook_logins from public, anon, authenticated;
create index cook_logins_cook on private.cook_logins (cook_id);

-- The bot makes a link's secret for her. Any earlier unused link stops working.
create or replace function public.bot_login_link(p_cook uuid)
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from private.cook_logins
  where cook_id = p_cook and (used_at is null or created_at < now() - interval '30 days');
  insert into private.cook_logins (token_hash, cook_id, expires_at)
  values (sha256(convert_to(v_token, 'UTF8')), p_cook, now() + interval '15 minutes');
  return v_token;
end;
$$;

-- The app hands in the link's secret. It works once, for 15 minutes.
create or replace function public.cook_login(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row private.cook_logins;
  v_key text;
begin
  if v_uid is null then
    raise exception 'Please open Sorted again to sign in' using errcode = 'insufficient_privilege';
  end if;
  v_key := 'cook-login:' || v_uid::text;
  if private.too_many_wrong_codes(v_key) then
    return jsonb_build_object('status', 'too_many_tries');
  end if;
  select * into v_row from private.cook_logins
  where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
  for update;
  if v_row.cook_id is null then
    insert into private.join_attempts (key) values (v_key);
    return jsonb_build_object('status', 'wrong');
  end if;
  if v_row.used_at is not null then
    -- The same phone opening its own link again is fine; anyone else is refused.
    if v_row.used_by = v_uid and exists (select 1 from public.cooks c where c.id = v_row.cook_id and v_uid = any (c.auth_user_ids)) then
      return jsonb_build_object('status', 'ok');
    end if;
    return jsonb_build_object('status', 'used');
  end if;
  if v_row.expires_at < now() then
    return jsonb_build_object('status', 'expired');
  end if;
  update private.cook_logins set used_at = now(), used_by = v_uid where token_hash = v_row.token_hash;
  -- A phone is one cook at a time.
  update public.cooks set auth_user_ids = array_remove(auth_user_ids, v_uid)
  where v_uid = any (auth_user_ids) and id <> v_row.cook_id;
  update public.cooks set auth_user_ids = array_append(auth_user_ids, v_uid)
  where id = v_row.cook_id and not (v_uid = any (auth_user_ids));
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.cook_sign_out()
returns void language sql volatile security definer set search_path = ''
as $$
  update public.cooks set auth_user_ids = array_remove(auth_user_ids, (select auth.uid()))
  where (select auth.uid()) = any (auth_user_ids);
$$;

create or replace function private.my_cook_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select c.id from public.cooks c where (select auth.uid()) = any (c.auth_user_ids) limit 1 $$;

-- ---------- 4. Pay records ----------

alter table public.links
  add column monthly_pay_inr int check (monthly_pay_inr is null or monthly_pay_inr between 0 and 200000);
comment on column public.links.monthly_pay_inr is 'What this home pays her a month, typed by the family. Only this home and she see it.';

create table public.cook_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  cook_id uuid not null references public.cooks (id) on delete cascade,
  month date not null check (extract(day from month) = 1),   -- the month worked, as its first day
  amount_inr int not null check (amount_inr between 0 and 200000),
  method text check (method in ('upi', 'cash')),
  paid_at timestamptz,          -- the family tapped "Mark as paid"
  paid_by uuid references public.members (id) on delete set null,
  received_at timestamptz,      -- she tapped "Mil gaya"
  created_at timestamptz not null default now(),
  unique (household_id, cook_id, month),
  check (paid_at is not null or received_at is not null)
);
comment on table public.cook_payments is 'A record that a home paid its cook for a month. The money itself goes straight from the family to her.';
alter table public.cook_payments enable row level security;
revoke all on public.cook_payments from anon;
create policy "members read their home's payments" on public.cook_payments
  for select to authenticated using (private.is_member(household_id));

-- The first day of a month, from any day in it. Never a month in the future.
create or replace function private.pay_month(p_month date)
returns date language plpgsql stable set search_path = ''
as $$
declare v date := date_trunc('month', p_month)::date;
begin
  if p_month is null or v > private.today_ist() then
    raise exception 'That month hasn''t started' using errcode = 'check_violation';
  end if;
  return v;
end;
$$;

create or replace function public.set_cook_pay(p_household uuid, p_monthly_inr int)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin(p_household);
  update public.links set monthly_pay_inr = p_monthly_inr where household_id = p_household and status = 'active';
  if not found then raise exception 'Add your cook first' using errcode = 'check_violation'; end if;
end;
$$;

-- The family paid her, by UPI or cash, outside Sorted.
create or replace function public.mark_cook_paid(p_household uuid, p_month date, p_method text, p_amount_inr int default null)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link public.links;
  v_amount int;
begin
  perform private.require_member(p_household);
  if p_method is null or p_method not in ('upi', 'cash') then
    raise exception 'Say how you paid: UPI or cash' using errcode = 'check_violation';
  end if;
  select * into v_link from public.links where household_id = p_household and status = 'active';
  if v_link.id is null then raise exception 'Add your cook first' using errcode = 'check_violation'; end if;
  v_amount := coalesce(p_amount_inr, v_link.monthly_pay_inr);
  if v_amount is null then raise exception 'Add how much you pay her first' using errcode = 'check_violation'; end if;
  insert into public.cook_payments (household_id, cook_id, month, amount_inr, method, paid_at, paid_by)
  values (p_household, v_link.cook_id, private.pay_month(p_month), v_amount, p_method, now(), private.my_member_id(p_household))
  on conflict (household_id, cook_id, month) do update
    set amount_inr = excluded.amount_inr, method = excluded.method,
        paid_at = coalesce(public.cook_payments.paid_at, excluded.paid_at), paid_by = coalesce(public.cook_payments.paid_by, excluded.paid_by);
end;
$$;

-- Undo "Mark as paid", until she has confirmed it.
create or replace function public.unmark_cook_paid(p_household uuid, p_month date)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_member(p_household);
  delete from public.cook_payments p
  where p.household_id = p_household and p.month = date_trunc('month', p_month)::date and p.received_at is null
    and p.cook_id = (select l.cook_id from public.links l where l.household_id = p_household and l.status = 'active');
end;
$$;

-- "Mil gaya": she got the month's pay from this home. p_on false takes the tick back.
create or replace function public.cook_pay_received(p_household uuid, p_month date, p_on boolean default true)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_cook uuid := private.my_cook_id();
  v_link public.links;
  v_month date := private.pay_month(p_month);
begin
  select * into v_link from public.links
  where household_id = p_household and cook_id = v_cook and status = 'active' and consent_at is not null;
  if v_cook is null or v_link.id is null then
    raise exception 'Yeh ghar aapse juda nahi hai' using errcode = 'insufficient_privilege';
  end if;
  if p_on then
    if v_link.monthly_pay_inr is null and not exists (select 1 from public.cook_payments where household_id = p_household and cook_id = v_cook and month = v_month) then
      raise exception 'Is ghar ne abhi tankhwah nahi likhi' using errcode = 'check_violation';
    end if;
    insert into public.cook_payments (household_id, cook_id, month, amount_inr, received_at)
    values (p_household, v_cook, v_month, coalesce(v_link.monthly_pay_inr, 0), now())
    on conflict (household_id, cook_id, month) do update set received_at = coalesce(public.cook_payments.received_at, now());
  else
    update public.cook_payments set received_at = null
    where household_id = p_household and cook_id = v_cook and month = v_month and paid_at is not null;
    delete from public.cook_payments
    where household_id = p_household and cook_id = v_cook and month = v_month and paid_at is null;
  end if;
end;
$$;

-- One home's pay as both sides see it: the monthly amount, and this month and the two before.
create or replace function private.pay_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'monthly_inr', l.monthly_pay_inr,
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'days_worked', (select count(distinct m.date) from public.meals m
                        where m.household_id = l.household_id and m.date >= mo.m and m.date < (mo.m + interval '1 month')::date
                          and m.date >= (l.created_at at time zone 'Asia/Kolkata')::date
                          and (m.cooked_at is not null or m.started_at is not null)),
        'leave_days', (select count(*) from unnest(l.leave_dates) d where d >= mo.m and d < (mo.m + interval '1 month')::date and d <= private.today_ist()),
        'amount_inr', coalesce(p.amount_inr, l.monthly_pay_inr),
        'method', p.method, 'paid_at', p.paid_at, 'received_at', p.received_at
      ) order by mo.m desc)
      from (select (date_trunc('month', private.today_ist()) - make_interval(months => g))::date as m from generate_series(0, 2) g) mo
      left join public.cook_payments p on p.household_id = l.household_id and p.cook_id = l.cook_id and p.month = mo.m
      where mo.m >= date_trunc('month', (l.created_at at time zone 'Asia/Kolkata')::date)::date or p.id is not null
    ), '[]'))
  from public.links l where l.id = p_link;
$$;
revoke execute on function private.pay_facts(uuid) from public, anon, authenticated;

-- ---------- 5. Kitna bana ----------

alter table public.meal_dishes add column made text check (made in ('less', 'same', 'more'));
comment on column public.meal_dishes.made is 'After cooking, she can say she made less, the usual amount, or more.';

-- p_made: [{meal_id, position, made}]
create or replace function public.bot_made(p_household uuid, p_made jsonb)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.meal_dishes d set made = x.made
  from jsonb_to_recordset(coalesce(p_made, '[]')) as x(meal_id uuid, "position" int, made text), public.meals m
  where m.id = x.meal_id and m.household_id = p_household and m.cooked_at is not null
    and d.meal_id = m.id and d.position = x."position" and x.made in ('less', 'same', 'more');
$$;

-- ---------- 2. What she can read ----------

-- One home as its cook sees it. No house code, no shopping list, no family updates, no member names.
-- "supplies" are only the things on the list for that very meal (what she or the family found
-- missing for it): the bot already tells her these, as "paneer aa gaya hai".
create or replace function private.cook_home_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'household', jsonb_build_object('id', h.id, 'name', h.name, 'eaters', h.eaters),
    'cook', jsonb_build_object('id', l.cook_id, 'name', l.cook_name, 'consent_at', l.consent_at),
    'schedule', jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                  'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals)),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'name_hi', (select x.name_hi from public.dishes x where x.id = d.dish_id), 'made', d.made,
                                'ingredients', private.dish_ingredients(d.dish_id, d.home_dish_id)) order by d.position)
                            from public.meal_dishes d where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', null,
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at,
        'supplies', coalesce((select jsonb_agg(jsonb_build_object('item_id', s.item_id, 'name', s.name, 'status', s.status, 'bought', s.bought_at is not null) order by s.created_at, s.name)
                              from public.shopping_items s
                              where s.household_id = h.id and s.removed_at is null and s.for_date = m.date and m.meal = any (s.for_meals)), '[]')
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = h.id and m.date between private.today_ist() - 1 and private.today_ist() + 10), '[]'),
    'pay', private.pay_facts(l.id)
  )
  from public.links l join public.households h on h.id = l.household_id
  where l.id = p_link;
$$;
revoke execute on function private.cook_home_facts(uuid) from public, anon, authenticated;

-- Everything the cook's side of the app shows, in one read. Null for anyone who isn't a signed-in cook.
-- Shape: CookFacts in packages/shared.
create or replace function public.cook_facts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cook public.cooks;
begin
  select * into v_cook from public.cooks c where c.id = private.my_cook_id();
  if v_cook.id is null then return null; end if;
  return jsonb_build_object(
    'now', now(),
    'cook', jsonb_build_object('id', v_cook.id, 'language', v_cook.language, 'read_aloud', v_cook.read_aloud,
                               'upi_id', v_cook.upi_id, 'phone_tail', right(v_cook.phone, 3)),
    -- Only homes she said Haan for.
    'homes', coalesce((select jsonb_agg(private.cook_home_facts(l.id) order by l.arrives_at, l.created_at)
                       from public.links l
                       where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is not null), '[]'),
    -- Homes that added her and wait for her Haan: the name only, as the bot would say it.
    'pending', coalesce((select jsonb_agg(jsonb_build_object('household_id', h.id, 'name', h.name) order by l.created_at)
                         from public.links l join public.households h on h.id = l.household_id
                         where l.cook_id = v_cook.id and l.status = 'active' and l.consent_at is null), '[]')
  );
end;
$$;

-- ---------- 3. Her settings ----------

-- Null leaves a setting as it is. An empty UPI ID clears it.
create or replace function public.cook_save_settings(p_language text default null, p_read_aloud boolean default null, p_upi_id text default null)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_cook uuid := private.my_cook_id();
  v_upi text := lower(trim(coalesce(p_upi_id, '')));
begin
  if v_cook is null then
    raise exception 'Pehle WhatsApp se login kijiye' using errcode = 'insufficient_privilege';
  end if;
  if p_upi_id is not null and v_upi <> '' and v_upi !~ '^[a-z0-9._-]{2,255}@[a-z][a-z0-9.-]{1,63}$' then
    raise exception 'UPI ID aisa hota hai: naam@bank' using errcode = 'check_violation';
  end if;
  update public.cooks
  set language = coalesce(p_language, language),
      read_aloud = coalesce(p_read_aloud, read_aloud),
      upi_id = case when p_upi_id is null then upi_id else nullif(v_upi, '') end
  where id = v_cook;
end;
$$;

-- ---------- For the cook-app server function ----------

-- Who a signed-in phone is: the cook, her open WhatsApp question and her active homes.
create or replace function public.bot_cook_for_user(p_user uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cook', jsonb_build_object('id', c.id),
    'phone', c.phone,
    'open_question', c.open_question,
    'household_ids', coalesce((select jsonb_agg(l.household_id order by l.arrives_at)
                               from public.links l where l.cook_id = c.id and l.status = 'active'), '[]')
  )
  from public.cooks c where p_user = any (c.auth_user_ids)
  limit 1;
$$;

-- ---------- The home's facts for the family: now with her pay and how much was made ----------

create or replace function public.home_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
begin
  perform private.require_member(p_household);
  return jsonb_build_object(
    'now', now(),
    'household', (select jsonb_build_object('id', h.id, 'name', h.name, 'house_code', h.house_code, 'eaters', h.eaters, 'setup_step', h.setup_step)
                  from public.households h where h.id = p_household),
    'cook', (select jsonb_build_object('id', c.id, 'name', l.cook_name, 'phone', c.phone, 'consent_at', l.consent_at,
                      'uses_app', cardinality(c.auth_user_ids) > 0)
             from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    'schedule', (select jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                          'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals))
                 from public.links l where l.household_id = p_household and l.status = 'active'),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'made', d.made, 'ingredients', private.dish_ingredients(d.dish_id, d.home_dish_id)) order by d.position)
                            from public.meal_dishes d where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', private.member_name(m.picked_by),
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = p_household and m.date between v_today - 1 and v_today + 10), '[]'),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'status', s.status, 'for_date', s.for_date,
               'for_meals', to_jsonb(s.for_meals), 'needed_by', s.needed_by, 'source', s.source, 'added_by', s.added_by,
               'created_at', s.created_at, 'bought_at', s.bought_at, 'bought_by', private.member_name(s.bought_by))
             order by s.needed_by nulls last, s.created_at)
      from public.shopping_items s
      where s.household_id = p_household and s.removed_at is null and (s.bought_at is null or s.bought_at > now() - interval '3 days')), '[]'),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'body', e.body, 'created_at', e.created_at) order by e.created_at desc)
      from (select * from public.home_events where household_id = p_household order by created_at desc limit 30) e), '[]'),
    'last_cook_message_at', (select max(created_at) from public.messages where household_id = p_household and direction = 'in'),
    -- Her pay for this home only, and her UPI ID once she has said Haan for this home.
    'pay', (select private.pay_facts(l.id) || jsonb_build_object('upi_id', case when l.consent_at is not null then c.upi_id end)
            from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active')
  );
end;
$$;

-- Only the server may call any bot_* function.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'bot\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- Signed-out visitors can call nothing new.
revoke execute on function public.cook_login(text), public.cook_sign_out(), public.cook_facts(),
  public.cook_save_settings(text, boolean, text), public.cook_pay_received(uuid, date, boolean),
  public.set_cook_pay(uuid, int), public.mark_cook_paid(uuid, date, text, int), public.unmark_cook_paid(uuid, date)
  from public, anon;
grant execute on function public.cook_login(text), public.cook_sign_out(), public.cook_facts(),
  public.cook_save_settings(text, boolean, text), public.cook_pay_received(uuid, date, boolean),
  public.set_cook_pay(uuid, int), public.mark_cook_paid(uuid, date, text, int), public.unmark_cook_paid(uuid, date)
  to authenticated, service_role;
revoke execute on function private.my_cook_id() from public, anon;
grant execute on function private.my_cook_id() to authenticated, service_role;
