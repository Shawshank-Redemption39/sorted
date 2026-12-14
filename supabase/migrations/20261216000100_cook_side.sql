-- Step 3: the cook's side. Everything the WhatsApp bot does to the database goes
-- through these server-only functions, so the bot's code never writes tables directly.

-- ---------- Login links for the cook web view ----------
-- The bot sends her a link with a secret token. Opening it ties that phone's session
-- to her cook profile. Only the token's hash is stored.
create table private.cook_login_tokens (
  token_hash text primary key,
  cook_id uuid not null references public.cooks (id) on delete cascade,
  expires_at timestamptz not null,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.bot_issue_login(p_cook uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token text := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
begin
  insert into private.cook_login_tokens (token_hash, cook_id, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_cook, now() + interval '30 days');
  return v_token;
end;
$$;

-- Called by the cook web view with the token from the link.
create or replace function public.cook_claim_login(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row private.cook_login_tokens;
  v_cook public.cooks;
begin
  if v_uid is null then
    raise exception 'Please open the link again' using errcode = 'insufficient_privilege';
  end if;
  select * into v_row from private.cook_login_tokens
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and expires_at > now();
  if v_row.cook_id is null then
    return jsonb_build_object('status', 'expired');
  end if;
  update private.cook_login_tokens set last_used_at = now() where token_hash = v_row.token_hash;
  -- One phone session per cook: opening the link on a new phone moves her there.
  update public.cooks set auth_user_id = null where auth_user_id = v_uid and id <> v_row.cook_id;
  update public.cooks set auth_user_id = v_uid where id = v_row.cook_id returning * into v_cook;
  return jsonb_build_object('status', 'signed_in', 'cook_id', v_cook.id, 'name', v_cook.name, 'language', v_cook.language);
end;
$$;

-- ---------- What the bot needs to know about a phone ----------
create or replace function public.bot_cook_facts(p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'cook', (select jsonb_build_object('id', c.id, 'name', c.name, 'language', c.language) from public.cooks c where c.phone = p_phone),
    'open_question', (select c.open_question from public.cooks c where c.phone = p_phone),
    'homes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'link_id', l.id, 'household_id', h.id, 'name', h.name,
        'slot_start', to_char(l.slot_start, 'HH24:MI'), 'slot_end', to_char(l.slot_end, 'HH24:MI'),
        'can_edit_stock', l.can_edit_stock, 'avoid', h.avoid, 'avoid_items', h.avoid_items
      ) order by l.slot_start nulls last, h.name)
      from public.cooks c join public.links l on l.cook_id = c.id join public.households h on h.id = l.household_id
      where c.phone = p_phone and l.status = 'active'), '[]'::jsonb),
    'waiting_homes', coalesce((
      select jsonb_agg(h.name order by h.name)
      from public.cooks c join public.links l on l.cook_id = c.id join public.households h on h.id = l.household_id
      where c.phone = p_phone and l.status = 'waiting'), '[]'::jsonb)
  );
$$;

-- Which home a JOIN code belongs to, before she confirms. Wrong codes count towards the limit.
create or replace function public.bot_peek_code(p_phone text, p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := private.normalize_house_code(p_code);
  v_home public.households;
  v_key text := 'phone:' || p_phone;
begin
  if private.too_many_wrong_codes(v_key) then
    return jsonb_build_object('status', 'too_many_tries');
  end if;
  if v_code is not null then
    select * into v_home from public.households where house_code = v_code;
  end if;
  if v_home.id is null then
    insert into private.join_attempts (key) values (v_key);
    return jsonb_build_object('status', 'wrong_code');
  end if;
  return jsonb_build_object('status', 'found', 'household_id', v_home.id, 'name', v_home.name);
end;
$$;

-- Save an incoming WhatsApp message. A message delivered twice is saved once.
-- A phone we have never seen gets a cook profile, so every message has an owner.
create or replace function public.bot_save_incoming(
  p_phone text, p_wa_id text, p_type text, p_body text, p_profile_name text default null,
  p_audio_path text default null, p_audio_seconds int default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cook public.cooks;
  v_id uuid;
begin
  insert into public.cooks (name, phone)
  values (coalesce(nullif(trim(p_profile_name), ''), 'Cook'), p_phone)
  on conflict (phone) do nothing;
  select * into v_cook from public.cooks where phone = p_phone;

  insert into public.messages (cook_id, direction, type, body, wa_message_id, audio_path, audio_seconds, status)
  values (v_cook.id, 'in', p_type, p_body, p_wa_id, p_audio_path, p_audio_seconds, 'queued')
  on conflict (wa_message_id) do nothing
  returning id into v_id;

  return jsonb_build_object('message_id', v_id, 'duplicate', v_id is null, 'cook_id', v_cook.id);
end;
$$;

-- The worker takes queued incoming messages one at a time; a crashed run is retried.
create or replace function public.bot_take_incoming(p_limit int default 5)
returns table (id uuid, cook_id uuid, phone text, type text, body text, audio_path text, attempts int)
language sql
volatile
security definer
set search_path = ''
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
  from picked, public.cooks c
  where m.id = picked.id and c.id = m.cook_id
  returning m.id, m.cook_id, c.phone, m.type, m.body, m.audio_path, m.attempts;
$$;

create or replace function public.bot_finish_incoming(
  p_message uuid, p_status text, p_household uuid default null, p_body text default null,
  p_understood jsonb default null, p_read_by text default null
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.messages
  set status = p_status,
      household_id = coalesce(p_household, household_id),
      body = coalesce(p_body, body),
      understood = coalesce(p_understood, understood),
      read_by = coalesce(p_read_by, read_by)
  where id = p_message;
$$;

create or replace function public.bot_mark_message(p_message uuid, p_confirmed text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.messages set confirmed = p_confirmed where id = p_message;
$$;

create or replace function public.bot_set_open_question(p_cook uuid, p_question jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.cooks set open_question = p_question where id = p_cook;
$$;

-- Ask to join after she confirms the home (wraps cook_request_join, which also
-- re-checks the code). Her WhatsApp name fills in her profile name if we had none.
create or replace function public.bot_request_join(p_phone text, p_code text, p_name text default null)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.cook_request_join(p_phone, p_code, p_name);
$$;

-- ---------- Stock changes the cook confirmed ----------
-- p_changes: the ledger's planned changes [{item, delta_count, delta_gauge, set_count, set_gauge, note, to_list}]
-- Items she says are out or running low also go on the home's shopping list.
create or replace function public.bot_apply_changes(p_cook uuid, p_household uuid, p_changes jsonb, p_message uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c jsonb;
  n int := 0;
  v_reason text;
begin
  for c in select * from jsonb_array_elements(p_changes) loop
    v_reason := coalesce(c ->> 'reason', 'cook_said');
    perform public.record_stock_change(
      p_household, c ->> 'item', v_reason,
      p_delta_count => (c ->> 'delta_count')::numeric,
      p_delta_gauge => (c ->> 'delta_gauge')::int,
      p_set_count => (c ->> 'set_count')::numeric,
      p_set_gauge => (c ->> 'set_gauge')::int,
      p_note => c ->> 'note',
      p_cook_id => p_cook
    );
    if coalesce((c ->> 'to_list')::boolean, false) then
      insert into public.shopping_items (household_id, item_id, why, source)
      values (p_household, c ->> 'item', 'cook said it is running out', 'cook')
      on conflict (household_id, item_id) where item_id is not null and not bought do nothing;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- The cook says she is not coming today: each home sees it on its Home screen.
create or replace function public.bot_note_for_homes(p_cook uuid, p_households uuid[], p_body text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
  select p_cook, l.household_id, l.id, 'in', 'system', p_body, 'done'
  from public.links l
  where l.cook_id = p_cook and l.household_id = any (p_households) and l.status = 'active';
$$;

-- ---------- Outgoing messages ----------
-- Everything Sorted sends a cook is saved first, then sent; failed sends are retried.
create or replace function public.bot_queue_out(p_cook uuid, p_body text, p_household uuid default null, p_type text default 'text')
returns uuid
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.messages (cook_id, household_id, direction, type, body, status)
  values (p_cook, p_household, 'out', p_type, p_body, 'queued')
  returning id;
$$;

create or replace function public.bot_take_outgoing(p_limit int default 20)
returns table (id uuid, cook_id uuid, phone text, body text, type text)
language sql
volatile
security definer
set search_path = ''
as $$
  with picked as (
    select m.id from public.messages m
    where m.direction = 'out' and m.status in ('queued', 'failed') and m.attempts < 5
    order by m.created_at
    limit p_limit
    for update skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1
  from picked, public.cooks c
  where m.id = picked.id and c.id = m.cook_id
  returning m.id, m.cook_id, c.phone, m.body, m.type;
$$;

create or replace function public.bot_finish_outgoing(p_message uuid, p_ok boolean, p_wa_id text default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.messages
  set status = case when p_ok then 'sent' else 'failed' end,
      wa_message_id = coalesce(p_wa_id, wa_message_id)
  where id = p_message;
$$;

-- WhatsApp tells us when a message was delivered or read.
create or replace function public.bot_message_status(p_wa_id text, p_status text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.messages set status = p_status
  where wa_message_id = p_wa_id and direction = 'out' and p_status in ('delivered', 'read')
    and not (status = 'read' and p_status = 'delivered');
$$;

-- When the family approves, pauses or removes her, she hears it on WhatsApp.
create or replace function private.tell_cook_about_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home text;
  v_body text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  select name into v_home from public.households where id = new.household_id;
  v_body := case
    when new.status = 'active' and old.status = 'waiting' then v_home || ' ne aapko jod diya. Aapka menu roz subah yahin aayega.'
    when new.status = 'active' and old.status = 'paused' then v_home || ' ne aapko phir se shuru kar diya.'
    when new.status = 'paused' then v_home || ' ne kuch din ke liye roka hai. Unke batane par phir shuru hoga.'
    when new.status = 'removed' and old.status = 'waiting' then v_home || ' ne abhi judne ki request mana kar di.'
    when new.status = 'removed' then v_home || ' ne aapko Sorted se hata diya.'
  end;
  if v_body is not null then
    insert into public.messages (cook_id, household_id, link_id, direction, type, body, status)
    values (new.cook_id, new.household_id, new.id, 'out', 'system', v_body, 'queued');
  end if;
  return new;
end;
$$;

create trigger links_tell_cook after update of status on public.links
  for each row execute function private.tell_cook_about_link();

-- ---------- Who may call what ----------
do $$
declare f text;
begin
  foreach f in array array[
    'bot_issue_login(uuid)', 'bot_cook_facts(text)', 'bot_peek_code(text, text)',
    'bot_save_incoming(text, text, text, text, text, text, int)', 'bot_take_incoming(int)',
    'bot_finish_incoming(uuid, text, uuid, text, jsonb, text)', 'bot_mark_message(uuid, text)',
    'bot_set_open_question(uuid, jsonb)', 'bot_request_join(text, text, text)',
    'bot_apply_changes(uuid, uuid, jsonb, uuid)', 'bot_note_for_homes(uuid, uuid[], text)',
    'bot_queue_out(uuid, text, uuid, text)', 'bot_take_outgoing(int)', 'bot_finish_outgoing(uuid, boolean, text)',
    'bot_message_status(text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke execute on function public.cook_claim_login(text) from public, anon;
grant execute on function public.cook_claim_login(text) to authenticated;
