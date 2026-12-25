-- 1. Two workers in the same moment can no longer take the same message: the row's state is checked again
--    after it is locked. Nothing else in these two functions changes.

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
    -- Looked at again once the row is ours: another worker may have taken it a moment ago.
    where m.status = 'queued'
      or (m.status = 'failed' and coalesce(m.taken_at, m.created_at) < now() - interval '1 minute')
      or (m.status = 'processing' and coalesce(m.taken_at, m.created_at) < now() - interval '5 minutes')
    order by f.created_at
    limit p_limit
    for update of m skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1, taken_at = now()
  from picked where m.id = picked.id
  returning m.id, m.phone, m.type, m.body, m.audio_path, m.attempts;
$$;

create or replace function public.bot_take_outgoing(p_limit int default 20)
returns table (id uuid, phone text, body text, buttons text[], list jsonb)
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
    -- Looked at again once the row is ours: another worker may have taken it a moment ago.
    where m.status = 'queued'
      or (m.status = 'failed' and coalesce(m.taken_at, m.created_at) < now() - interval '1 minute')
      or (m.status = 'processing' and coalesce(m.taken_at, m.created_at) < now() - interval '5 minutes')
    order by f.created_at
    limit p_limit
    for update of m skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1, taken_at = now()
  from picked where m.id = picked.id
  returning m.id, m.phone, m.body, m.buttons, m.list;
$$;

-- 2. "Mujhe message mat bhejo", or STOP: the bot no longer writes to this cook first. It still answers.
alter table public.cooks add column no_asking_at timestamptz;
comment on column public.cooks.no_asking_at is 'The cook asked not to be messaged first. Replies still go out.';

create function public.bot_no_asking(p_cook uuid)
returns void language sql volatile security definer set search_path = ''
as $$ update public.cooks set no_asking_at = now() where id = p_cook; $$;
revoke execute on function public.bot_no_asking(uuid) from public, anon, authenticated;
grant execute on function public.bot_no_asking(uuid) to service_role;

create or replace function public.bot_claim_ask(p_household uuid, p_key text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.links l join public.cooks c on c.id = l.cook_id
             where l.household_id = p_household and l.status = 'active' and c.no_asking_at is not null) then
    return false;
  end if;
  delete from private.bot_asks where household_id = p_household and created_at < now() - interval '7 days';
  insert into private.bot_asks (household_id, key) values (p_household, p_key) on conflict do nothing;
  return found;
end;
$$;

-- 3. The arrival question also waits for a message that is still in the queue, and for cooks who said stop.
create or replace function public.bot_arrivals_to_ask(p_now timestamptz default now())
returns table (household_id uuid, phone text)
language sql stable security definer set search_path = ''
as $$
  select l.household_id, c.phone
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.status = 'active' and l.consent_at is not null and c.no_asking_at is null and c.phone is not null
    and exists (
      select 1 from unnest(array[l.arrives_at, l.second_arrives_at]) v (at)
      where v.at is not null
        and (p_now at time zone 'Asia/Kolkata') - ((p_now at time zone 'Asia/Kolkata')::date + v.at)
            between interval '15 minutes' and interval '45 minutes'
    )
    and exists (
      select 1 from public.messages m
      where m.phone = c.phone and m.direction = 'in' and m.created_at > p_now - interval '23 hours 55 minutes'
    )
    -- Something just arrived and is still being read: it may say they are here.
    and not exists (
      select 1 from public.messages m
      where m.phone = c.phone and m.direction = 'in' and m.status in ('received', 'queued', 'processing') and m.created_at > p_now - interval '10 minutes'
    );
$$;
