-- The cook picks what's missing from a WhatsApp list: "Kuch kam hai" opens a list of each
-- dish's ingredients, and each tap puts one thing on the home's list.
-- Outgoing messages can now carry that list (a button that opens sections of rows).

alter table public.messages add column if not exists list jsonb; -- {button, sections:[{title, rows:[{id, title}]}]}

drop function if exists public.bot_queue_out(text, text, uuid, text[]);
create function public.bot_queue_out(p_phone text, p_body text, p_household uuid default null, p_buttons text[] default null, p_list jsonb default null)
returns uuid language sql volatile security definer set search_path = ''
as $$
  insert into public.messages (phone, cook_id, household_id, direction, type, body, buttons, list, status)
  values (p_phone, (select id from public.cooks where phone = p_phone), p_household, 'out', 'text', p_body, p_buttons, p_list, 'queued')
  returning id;
$$;

drop function if exists public.bot_take_outgoing(int);
create function public.bot_take_outgoing(p_limit int default 20)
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
    order by f.created_at
    limit p_limit
    for update of m skip locked
  )
  update public.messages m set status = 'processing', attempts = m.attempts + 1, taken_at = now()
  from picked where m.id = picked.id
  returning m.id, m.phone, m.body, m.buttons, m.list;
$$;

-- Only the server may call them.
revoke execute on function public.bot_queue_out(text, text, uuid, text[], jsonb) from public, anon, authenticated;
grant execute on function public.bot_queue_out(text, text, uuid, text[], jsonb) to service_role;
revoke execute on function public.bot_take_outgoing(int) from public, anon, authenticated;
grant execute on function public.bot_take_outgoing(int) to service_role;
