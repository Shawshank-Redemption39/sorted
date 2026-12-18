-- Two fixes from the pre-pilot review.
--
-- 1. The cook belongs to each home separately.
--    What a home calls her ("Rekha didi") is kept on that home's link and only that home sees it.
--    Her "Haan" is kept per home too: a new home that adds her number gets nothing from Sorted
--    until she says Haan for that home. Families can no longer read the cook's internal row
--    (her open question or last home could be about another home).
--
-- 2. Each cook's messages are handled one at a time, in the order she sent them,
--    and Sorted's replies to her go out one at a time, in order.
--
-- Also: private.bot_health(), which the hourly "Bot health" check reads.

-- ---------- 1. The cook, per home ----------

alter table public.links
  add column cook_name text check (cook_name is null or length(trim(cook_name)) between 1 and 60),
  add column consent_at timestamptz,
  add column consent_version text;
comment on column public.links.cook_name is 'What this home calls the cook. Only this home sees it.';
comment on column public.links.consent_at is 'When she said Haan to Sorted for this home.';

-- Carry over what is there today.
update public.links l
set cook_name = c.name, consent_at = c.consent_at, consent_version = c.consent_version
from public.cooks c where c.id = l.cook_id;

-- The shared row no longer holds a name any home typed.
alter table public.cooks alter column name drop not null;
update public.cooks set name = null;
comment on column public.cooks.name is 'Unused: each home keeps its own name for her on links.cook_name.';
comment on column public.cooks.consent_at is 'Unused: her Haan is kept per home on links.consent_at.';

-- Families see only her id and number (they typed the number themselves), never the bot's working notes.
revoke select on public.cooks from authenticated;
grant select (id, phone) on public.cooks to authenticated;

create or replace function private.cook_name(p_household uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select coalesce((select l.cook_name from public.links l
                   where l.household_id = p_household and l.status = 'active'), 'Your cook')
$$;

create or replace function public.set_cook(
  p_household uuid, p_name text, p_phone text, p_arrives_at time, p_days_off text[], p_meals text[]
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_has_phone boolean := nullif(trim(coalesce(p_phone, '')), '') is not null;
  v_phone text := private.normalize_phone(p_phone);
  v_current public.cooks;
  v_cook public.cooks;
  v_link public.links;
begin
  perform private.require_admin(p_household);
  if v_has_phone and v_phone is null then
    raise exception 'That phone number doesn''t look right. Use her 10-digit mobile number' using errcode = 'check_violation';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Add her name' using errcode = 'check_violation';
  end if;

  -- This home's cook today, if any.
  select c.* into v_current
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.household_id = p_household and l.status = 'active'
  limit 1;

  if v_phone is not null then
    select * into v_cook from public.cooks where phone = v_phone;
    if v_cook.id is null and v_current.id is not null and v_current.phone is null then
      -- Her number, added later.
      update public.cooks set phone = v_phone where id = v_current.id returning * into v_cook;
    elsif v_cook.id is null then
      insert into public.cooks (phone) values (v_phone) returning * into v_cook;
    end if;
  elsif v_current.id is not null and v_current.phone is null then
    v_cook := v_current;
  else
    -- No number yet: a cook only this home knows about.
    insert into public.cooks (phone) values (null) returning * into v_cook;
  end if;

  -- One cook per home in the pilot: any other cook stops getting this home.
  update public.links set status = 'removed' where household_id = p_household and cook_id <> v_cook.id and status = 'active';

  -- The name is this home's own word for her. It never changes what other homes call her.
  insert into public.links (household_id, cook_id, cook_name, status, arrives_at, days_off, meals, added_by)
  values (p_household, v_cook.id, trim(p_name), 'active', coalesce(p_arrives_at, '10:30'), coalesce(p_days_off, '{}'), coalesce(p_meals, '{lunch,dinner}'), private.my_member_id(p_household))
  on conflict (household_id, cook_id) do update
    set status = 'active', cook_name = excluded.cook_name, arrives_at = excluded.arrives_at, days_off = excluded.days_off, meals = excluded.meals
  returning * into v_link;

  update public.households set setup_step = 3 where id = p_household;
  return jsonb_build_object('cook_id', v_cook.id, 'phone', v_cook.phone, 'link_id', v_link.id);
end;
$$;

-- What the bot needs about a phone. Her name and her Haan are per home, in each home's facts.
create or replace function public.bot_cook(p_phone text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cook', (select jsonb_build_object('id', c.id) from public.cooks c where c.phone = p_phone),
    'open_question', (select c.open_question from public.cooks c where c.phone = p_phone),
    'last_home', (select case when c.last_household_id is null then null else jsonb_build_object('household_id', c.last_household_id, 'at', c.last_household_at) end
                  from public.cooks c where c.phone = p_phone),
    'household_ids', coalesce((select jsonb_agg(l.household_id order by l.arrives_at)
                               from public.cooks c join public.links l on l.cook_id = c.id
                               where c.phone = p_phone and l.status = 'active'), '[]')
  );
$$;

-- She said Haan for these homes.
drop function if exists public.bot_set_consent(uuid, text);
create function public.bot_set_consent(p_cook uuid, p_version text, p_households uuid[])
returns void language sql volatile security definer set search_path = ''
as $$
  update public.links set consent_at = now(), consent_version = p_version
  where cook_id = p_cook and household_id = any (p_households) and status = 'active' and consent_at is null;
$$;

-- Homes worth a look every minute: only homes she said Haan for.
create or replace function public.bot_homes_to_sweep()
returns table (household_id uuid, phone text)
language sql stable security definer set search_path = ''
as $$
  select distinct l.household_id, c.phone
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.status = 'active' and l.consent_at is not null and c.phone is not null
    and (
      exists (select 1 from public.messages m where m.household_id = l.household_id and m.direction = 'in' and m.created_at > now() - interval '45 minutes')
      or exists (select 1 from public.meals m where m.household_id = l.household_id and m.date = private.today_ist()
                 and m.with_cook_at is not null and m.picked_at > m.menu_sent_at and m.started_at is null)
    );
$$;

-- ---------- 2. One message at a time per cook ----------

alter table public.messages add column taken_at timestamptz; -- when a worker took it
create index messages_phone_time on public.messages (phone, direction, created_at);

-- The worker takes, for each phone, only the oldest message waiting, and only when none of
-- that phone's messages is being handled right now. Two workers running at once therefore
-- never handle the same cook's messages side by side, or out of order.
-- A message that failed (a voice note while speech-to-text was down) is tried again a minute
-- later, after anything newer from her.
create or replace function public.bot_take_incoming(p_limit int default 5)
returns table (id uuid, phone text, type text, body text, audio_path text, attempts int)
language sql volatile security definer set search_path = ''
as $$
  with waiting as (
    select m.id, m.phone, m.status, m.created_at from public.messages m
    where m.direction = 'in' and m.attempts < 5
      and (m.status = 'queued'
           -- a failure is tried again a minute later, not straight away
           or (m.status = 'failed' and coalesce(m.taken_at, m.created_at) < now() - interval '1 minute')
           or (m.status = 'processing' and coalesce(m.taken_at, m.created_at) < now() - interval '5 minutes'))
  ),
  firsts as (
    select distinct on (w.phone) w.id, w.created_at from waiting w
    where not exists (select 1 from public.messages p
                      where p.phone = w.phone and p.direction = 'in' and p.status = 'processing'
                        and coalesce(p.taken_at, p.created_at) >= now() - interval '5 minutes')
    order by w.phone, (w.status = 'failed'), w.created_at
  ),
  picked as (
    select m.id from public.messages m join firsts f on f.id = m.id
    order by f.created_at
    limit p_limit
    for update of m skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1, taken_at = now()
  from picked where m.id = picked.id
  returning m.id, m.phone, m.type, m.body, m.audio_path, m.attempts;
$$;

-- The same for Sorted's replies: one at a time per phone, oldest first.
create or replace function public.bot_take_outgoing(p_limit int default 20)
returns table (id uuid, phone text, body text, buttons text[])
language sql volatile security definer set search_path = ''
as $$
  with waiting as (
    select m.id, m.phone, m.status, m.created_at from public.messages m
    where m.direction = 'out' and m.attempts < 5
      and (m.status = 'queued'
           -- a failure is tried again a minute later, not straight away
           or (m.status = 'failed' and coalesce(m.taken_at, m.created_at) < now() - interval '1 minute')
           or (m.status = 'processing' and coalesce(m.taken_at, m.created_at) < now() - interval '5 minutes'))
  ),
  firsts as (
    select distinct on (w.phone) w.id, w.created_at from waiting w
    where not exists (select 1 from public.messages p
                      where p.phone = w.phone and p.direction = 'out' and p.status = 'processing'
                        and coalesce(p.taken_at, p.created_at) >= now() - interval '5 minutes')
    order by w.phone, (w.status = 'failed'), w.created_at
  ),
  picked as (
    select m.id from public.messages m join firsts f on f.id = m.id
    order by f.created_at
    limit p_limit
    for update of m skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1, taken_at = now()
  from picked where m.id = picked.id
  returning m.id, m.phone, m.body, m.buttons;
$$;

-- ---------- 3. Is the bot healthy? ----------

-- Read by the hourly "Bot health" check on GitHub. Plain-English problems, newest window only.
create or replace function private.bot_health(p_minutes int default 65)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_since timestamptz := now() - make_interval(mins => p_minutes);
  v_problems text[] := '{}';
  n int;
  v_err text;
begin
  select count(*), max(error) into n, v_err from public.messages
  where direction = 'in' and status = 'failed' and created_at > v_since;
  if n > 0 then
    v_problems := v_problems || format('%s message(s) from a cook could not be understood or answered. Last error: %s', n, coalesce(v_err, 'none given'));
  end if;

  select count(*), max(error) into n, v_err from public.messages
  where direction = 'out' and status = 'failed' and created_at > v_since;
  if n > 0 then
    v_problems := v_problems || format('%s reply(ies) could not be sent on WhatsApp. Last error: %s', n, coalesce(v_err, 'none given'));
  end if;

  select count(*) into n from public.messages
  where status in ('queued', 'processing') and created_at < now() - interval '10 minutes' and attempts < 5;
  if n > 0 then
    v_problems := v_problems || format('%s message(s) have been waiting more than 10 minutes. The every-minute bot run may have stopped.', n);
  end if;

  -- The every-minute wake-up, where the scheduler is installed (it is on Supabase, not in tests).
  if to_regclass('cron.job_run_details') is not null then
    execute $q$select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
               where j.jobname = 'bot-worker' and d.status = 'failed' and d.start_time > $1$q$ into n using v_since;
    if n > 0 then
      v_problems := v_problems || format('The every-minute bot run failed %s time(s).', n);
    end if;
    execute $q$select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
               where j.jobname = 'bot-worker' and d.start_time > now() - interval '10 minutes'$q$ into n;
    if n = 0 then
      v_problems := v_problems || 'The every-minute bot run has not run in the last 10 minutes.'::text;
    end if;
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$select count(*) from net._http_response where created > $1 and coalesce(status_code, 0) <> 200$q$ into n using v_since;
    if n > 0 then
      v_problems := v_problems || format('The bot worker answered with an error %s time(s).', n);
    end if;
  end if;

  return jsonb_build_object('ok', cardinality(v_problems) = 0, 'problems', to_jsonb(v_problems), 'checked_at', now());
end;
$$;
revoke execute on function private.bot_health(int) from public, authenticated;

-- ---------- The home's facts: the cook as this home knows her ----------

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
    'cook', (select jsonb_build_object('id', c.id, 'name', l.cook_name, 'phone', c.phone, 'consent_at', l.consent_at)
             from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    'schedule', (select jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                          'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals))
                 from public.links l where l.household_id = p_household and l.status = 'active'),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'ingredients', private.dish_ingredients(d.dish_id, d.home_dish_id)) order by d.position)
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
    'last_cook_message_at', (select max(created_at) from public.messages where household_id = p_household and direction = 'in')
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
