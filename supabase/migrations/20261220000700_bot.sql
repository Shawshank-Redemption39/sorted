-- Sorted pilot: everything the WhatsApp bot does to the database. Server only.
-- The bot's code (supabase/functions/_shared/bot.ts) never writes a table directly.

-- ---------- Incoming ----------

-- Save an incoming message. A message delivered twice is saved once.
create or replace function public.bot_save_incoming(p_phone text, p_wa_id text, p_type text, p_body text, p_audio_path text default null)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.messages (phone, cook_id, direction, type, body, wa_message_id, audio_path, status)
  values (p_phone, (select id from public.cooks where phone = p_phone), 'in', p_type, p_body, p_wa_id, p_audio_path, 'queued')
  on conflict (wa_message_id) do nothing
  returning id into v_id;
  return jsonb_build_object('message_id', v_id, 'duplicate', v_id is null);
end;
$$;

-- The worker takes queued incoming messages, oldest first; a crashed run is retried.
create or replace function public.bot_take_incoming(p_limit int default 5)
returns table (id uuid, phone text, type text, body text, audio_path text, attempts int)
language sql volatile security definer set search_path = ''
as $$
  with picked as (
    select m.id from public.messages m
    where m.direction = 'in'
      and (m.status in ('queued', 'failed') or (m.status = 'processing' and m.created_at < now() - interval '5 minutes'))
      and m.attempts < 5
    order by m.created_at
    limit p_limit
    for update skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1
  from picked where m.id = picked.id
  returning m.id, m.phone, m.type, m.body, m.audio_path, m.attempts;
$$;

create or replace function public.bot_finish_incoming(p_message uuid, p_status text, p_household uuid default null, p_body text default null,
  p_understood jsonb default null, p_read_by text default null, p_error text default null)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.messages
  set status = p_status, household_id = coalesce(p_household, household_id), body = coalesce(p_body, body),
      understood = coalesce(p_understood, understood), read_by = coalesce(p_read_by, read_by), error = p_error
  where id = p_message;
$$;

-- What the bot needs about a phone: the cook, her open question, and her active homes.
create or replace function public.bot_cook(p_phone text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cook', (select jsonb_build_object('id', c.id, 'name', c.name, 'consent_at', c.consent_at) from public.cooks c where c.phone = p_phone),
    'open_question', (select c.open_question from public.cooks c where c.phone = p_phone),
    'last_home', (select case when c.last_household_id is null then null else jsonb_build_object('household_id', c.last_household_id, 'at', c.last_household_at) end
                  from public.cooks c where c.phone = p_phone),
    'household_ids', coalesce((select jsonb_agg(l.household_id order by l.arrives_at)
                               from public.cooks c join public.links l on l.cook_id = c.id
                               where c.phone = p_phone and l.status = 'active'), '[]')
  );
$$;

create or replace function public.bot_set_open_question(p_cook uuid, p_question jsonb)
returns void language sql volatile security definer set search_path = ''
as $$ update public.cooks set open_question = p_question where id = p_cook; $$;

create or replace function public.bot_set_consent(p_cook uuid, p_version text)
returns void language sql volatile security definer set search_path = ''
as $$ update public.cooks set consent_at = now(), consent_version = p_version where id = p_cook and consent_at is null; $$;

create or replace function public.bot_set_last_home(p_cook uuid, p_household uuid)
returns void language sql volatile security definer set search_path = ''
as $$ update public.cooks set last_household_id = p_household, last_household_at = now() where id = p_cook; $$;

-- ---------- What she did ----------

create or replace function public.bot_menu_given(p_household uuid, p_meal_ids uuid[])
returns void language sql volatile security definer set search_path = ''
as $$
  update public.meals set with_cook_at = coalesce(with_cook_at, now()), menu_sent_at = now()
  where household_id = p_household and id = any (p_meal_ids);
$$;

create or replace function public.bot_check_sent(p_household uuid, p_meal_ids uuid[])
returns void language sql volatile security definer set search_path = ''
as $$ update public.meals set check_sent_at = now() where household_id = p_household and id = any (p_meal_ids); $$;

-- Her check answer: the missing things go on the list, and the meals she was shown are checked.
-- p_missing: [{item_id, name, status, for_meals}]
create or replace function public.bot_check_answer(p_household uuid, p_date date, p_meal_ids uuid[], p_missing jsonb, p_needed_by timestamptz)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  x jsonb;
  v_cook text := private.cook_name(p_household);
begin
  for x in select * from jsonb_array_elements(coalesce(p_missing, '[]')) loop
    perform private.add_needed(p_household, nullif(x ->> 'item_id', ''), x ->> 'name', coalesce(x ->> 'status', 'out'), p_date,
      array(select jsonb_array_elements_text(coalesce(x -> 'for_meals', '[]'))), p_needed_by, 'cook', v_cook);
  end loop;
  -- Only meals not changed since she was shown them count as checked.
  update public.meals set checked_at = now(), checked_by = 'cook'
  where household_id = p_household and id = any (p_meal_ids) and (check_sent_at is null or picked_at is null or picked_at <= check_sent_at);
end;
$$;

-- "Kuch khatam": something ran out today. Needed as soon as possible.
create or replace function public.bot_report_missing(p_household uuid, p_date date, p_missing jsonb)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  x jsonb;
  v_cook text := private.cook_name(p_household);
begin
  for x in select * from jsonb_array_elements(coalesce(p_missing, '[]')) loop
    perform private.add_needed(p_household, nullif(x ->> 'item_id', ''), x ->> 'name', coalesce(x ->> 'status', 'out'), p_date,
      array(select jsonb_array_elements_text(coalesce(x -> 'for_meals', '[]'))), now(), 'cook', v_cook);
  end loop;
end;
$$;

create or replace function public.bot_started(p_household uuid, p_meal_ids uuid[])
returns void language sql volatile security definer set search_path = ''
as $$
  update public.meals set started_at = coalesce(started_at, now()), with_cook_at = coalesce(with_cook_at, now())
  where household_id = p_household and id = any (p_meal_ids);
$$;

create or replace function public.bot_cooked(p_household uuid, p_meal_ids uuid[])
returns void language sql volatile security definer set search_path = ''
as $$
  update public.meals set cooked_at = coalesce(cooked_at, now()), started_at = coalesce(started_at, now())
  where household_id = p_household and id = any (p_meal_ids);
$$;

create or replace function public.bot_leave(p_cook uuid, p_households uuid[], p_date date)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.links set leave_dates = array(select distinct unnest(leave_dates || p_date) order by 1)
  where cook_id = p_cook and household_id = any (p_households) and status = 'active';
$$;

create or replace function public.bot_add_event(p_household uuid, p_kind text, p_title text, p_body text, p_dedupe text default null)
returns void language sql volatile security definer set search_path = ''
as $$ select private.add_event(p_household, p_kind, p_title, p_body, p_dedupe); $$;

-- Homes worth a look every minute: the cook wrote about them in the last 45 minutes,
-- or today's menu changed after she had it.
create or replace function public.bot_homes_to_sweep()
returns table (household_id uuid, phone text)
language sql stable security definer set search_path = ''
as $$
  select distinct l.household_id, c.phone
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.status = 'active' and c.consent_at is not null
    and (
      exists (select 1 from public.messages m where m.household_id = l.household_id and m.direction = 'in' and m.created_at > now() - interval '45 minutes')
      or exists (select 1 from public.meals m where m.household_id = l.household_id and m.date = private.today_ist()
                 and m.with_cook_at is not null and m.picked_at > m.menu_sent_at and m.started_at is null)
    );
$$;

-- ---------- Outgoing: the outbox ----------

create or replace function public.bot_queue_out(p_phone text, p_body text, p_household uuid default null, p_buttons text[] default null)
returns uuid language sql volatile security definer set search_path = ''
as $$
  insert into public.messages (phone, cook_id, household_id, direction, type, body, buttons, status)
  values (p_phone, (select id from public.cooks where phone = p_phone), p_household, 'out', 'text', p_body, p_buttons, 'queued')
  returning id;
$$;

create or replace function public.bot_take_outgoing(p_limit int default 20)
returns table (id uuid, phone text, body text, buttons text[])
language sql volatile security definer set search_path = ''
as $$
  with picked as (
    select m.id from public.messages m
    where m.direction = 'out'
      and (m.status in ('queued', 'failed') or (m.status = 'processing' and m.created_at < now() - interval '5 minutes'))
      and m.attempts < 5
    order by m.created_at
    limit p_limit
    for update skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1
  from picked where m.id = picked.id
  returning m.id, m.phone, m.body, m.buttons;
$$;

create or replace function public.bot_finish_outgoing(p_message uuid, p_ok boolean, p_wa_id text default null, p_error text default null)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.messages
  set status = case when p_ok then 'sent' else 'failed' end, wa_message_id = coalesce(p_wa_id, wa_message_id), error = p_error
  where id = p_message;
$$;

create or replace function public.bot_message_status(p_wa_id text, p_status text)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.messages set status = p_status
  where wa_message_id = p_wa_id and direction = 'out' and p_status in ('delivered', 'read')
    and not (status = 'read' and p_status = 'delivered');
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

-- Internal helpers that write are for Sorted's own functions only.
revoke execute on function private.add_needed(uuid, text, text, text, date, text[], timestamptz, text, text) from public, authenticated;
revoke execute on function private.add_event(uuid, text, text, text, text) from public, authenticated;
