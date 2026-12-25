-- A cook who wrote STOP was told "no message will come first from here". The sweep's own messages
-- (today's food changed, tomorrow's food to check) are messages first too, so they stop as well.
-- Replies to what the cook writes are not touched.
create or replace function public.bot_homes_to_sweep()
returns table (household_id uuid, phone text)
language sql stable security definer set search_path = ''
as $$
  select distinct l.household_id, c.phone
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.status = 'active' and l.consent_at is not null and c.no_asking_at is null and c.phone is not null
    and (
      exists (select 1 from public.messages m where m.household_id = l.household_id and m.direction = 'in' and m.created_at > now() - interval '45 minutes')
      or exists (select 1 from public.meals m where m.household_id = l.household_id and m.date = private.today_ist()
                 and m.with_cook_at is not null and m.picked_at > m.menu_sent_at and m.started_at is null)
    );
$$;
