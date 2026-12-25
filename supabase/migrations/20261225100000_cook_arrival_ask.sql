-- The bot asks the cook twice at most, each once: "have you reached the home?" 15 minutes after
-- the usual time, and one polite reminder when a read-back of missing things got no answer.

-- What was already asked, so two workers in the same minute never ask twice.
create table private.bot_asks (
  household_id uuid not null references public.households (id) on delete cascade,
  key text not null,
  created_at timestamptz not null default now(),
  primary key (household_id, key)
);
comment on table private.bot_asks is 'Questions the bot sent the cook on its own, each at most once. Kept for a week.';
alter table private.bot_asks enable row level security;
revoke all on private.bot_asks from public, anon, authenticated;

-- True for the one caller that may send it.
create function public.bot_claim_ask(p_household uuid, p_key text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from private.bot_asks where household_id = p_household and created_at < now() - interval '7 days';
  insert into private.bot_asks (household_id, key) values (p_household, p_key) on conflict do nothing;
  return found;
end;
$$;

-- Homes whose cook's time (first or second visit) was 15 to 45 minutes ago. Only cooks who said Haan
-- for this home and wrote in the last 24 hours: after that WhatsApp allows only wording Meta has approved.
-- Days off, the food and what the cook already wrote are decided in the engine (arrivalAsk).
create function public.bot_arrivals_to_ask(p_now timestamptz default now())
returns table (household_id uuid, phone text)
language sql stable security definer set search_path = ''
as $$
  select l.household_id, c.phone
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.status = 'active' and l.consent_at is not null and c.phone is not null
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
      where m.phone = c.phone and m.direction = 'in' and m.status in ('received', 'processing') and m.created_at > p_now - interval '10 minutes'
    );
$$;

revoke execute on function public.bot_claim_ask(uuid, text) from public, anon, authenticated;
grant execute on function public.bot_claim_ask(uuid, text) to service_role;
revoke execute on function public.bot_arrivals_to_ask(timestamptz) from public, anon, authenticated;
grant execute on function public.bot_arrivals_to_ask(timestamptz) to service_role;
