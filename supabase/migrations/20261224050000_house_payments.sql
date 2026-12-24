-- What the home spent on food, and who paid.
--
-- Home used to show an estimate worked out from recipes, and calories per person, which nobody
-- can know (we don't know who ate what). The owner asked for real money instead: how much the
-- house spent this month and who paid it. Two kinds of payment were already recorded:
--   - a Zepto order paid through Sorted (public.zepto_orders, placed_by)
--   - the cook's pay marked as paid (public.cook_payments, paid_by)
-- This adds the third: something a person bought outside Zepto and typed in themselves.
--
-- Nobody owes anybody anything here. It is a plain record of who paid what, which a
-- "split the costs" page can use later.

create table public.house_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  amount_inr int not null check (amount_inr between 1 and 200000),
  what text not null check (what in ('groceries', 'vegetables', 'milk', 'gas', 'other')),
  note text check (note is null or length(note) <= 60),
  paid_by uuid references public.members (id) on delete set null,
  paid_by_name text not null,          -- kept, so the record still reads right if they leave
  paid_on date not null,
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.house_payments is 'Food money a person in the home paid outside Zepto and typed in. Only this home reads it.';
create index house_payments_home on public.house_payments (household_id, paid_on desc);
alter table public.house_payments enable row level security;
revoke all on public.house_payments from anon;
create policy "members read their home's house payments" on public.house_payments
  for select to authenticated using (private.is_member(household_id));
-- Read only for the app; every write goes through the checked functions below.
grant select on public.house_payments to authenticated;
grant select, insert, update, delete on public.house_payments to service_role;

-- Someone at home paid for something. Anyone in the home can add it, for themselves or for
-- another person in the home (the one who went to the shop often isn't the one holding the phone).
create or replace function public.add_payment(
  p_household uuid, p_amount_inr int, p_what text,
  p_paid_by uuid default null, p_note text default null, p_paid_on date default null)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_me uuid;
  v_payer public.members;
  v_on date := coalesce(p_paid_on, private.today_ist());
  v_id uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  if p_amount_inr is null or p_amount_inr < 1 or p_amount_inr > 200000 then
    raise exception 'Type an amount between 1 and 2,00,000 rupees' using errcode = 'check_violation';
  end if;
  if p_what is null or p_what not in ('groceries', 'vegetables', 'milk', 'gas', 'other') then
    raise exception 'Say what it was for' using errcode = 'check_violation';
  end if;
  if v_on > private.today_ist() or v_on < private.today_ist() - 62 then
    raise exception 'Pick a day in the last two months' using errcode = 'check_violation';
  end if;
  select * into v_payer from public.members
  where id = coalesce(p_paid_by, v_me) and household_id = p_household and status = 'active';
  if v_payer.id is null then
    raise exception 'Pick someone in this home' using errcode = 'check_violation';
  end if;
  insert into public.house_payments (household_id, amount_inr, what, note, paid_by, paid_by_name, paid_on, created_by)
  values (p_household, p_amount_inr, p_what, nullif(left(trim(coalesce(p_note, '')), 60), ''), v_payer.id, v_payer.username, v_on, v_me)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.add_payment(uuid, int, text, uuid, text, date) from public, anon;
grant execute on function public.add_payment(uuid, int, text, uuid, text, date) to authenticated, service_role;

-- Take a typed-in payment back: the person who typed it, the person it says paid, or an admin.
create or replace function public.remove_payment(p_payment uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  p public.house_payments;
  v_me uuid;
begin
  select * into p from public.house_payments where id = p_payment;
  if p.id is null then
    raise exception 'That payment is already gone' using errcode = 'check_violation';
  end if;
  perform private.require_member(p.household_id);
  v_me := private.my_member_id(p.household_id);
  if not (private.is_server() or v_me = p.created_by or v_me = p.paid_by
          or exists (select 1 from public.members m where m.id = v_me and m.role = 'admin')) then
    raise exception 'Only the person who added this, or an admin, can remove it' using errcode = 'insufficient_privilege';
  end if;
  delete from public.house_payments where id = p.id;
end;
$$;
revoke execute on function public.remove_payment(uuid) from public, anon;
grant execute on function public.remove_payment(uuid) to authenticated, service_role;

-- One month of the home's food money: the total, what each person paid, and the payments
-- themselves, newest first. Real payments only: paid Zepto orders, the cook's pay once marked
-- paid, and what people typed in. A payment belongs to the month the money left (IST).
create or replace function public.home_spend(p_household uuid, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_from date := date_trunc('month', coalesce(p_month, v_today))::date;
  v_to date := (date_trunc('month', coalesce(p_month, v_today)) + interval '1 month')::date;
  v_me uuid;
  v_admin boolean;
  v jsonb;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  v_admin := exists (select 1 from public.members m where m.id = v_me and m.role = 'admin');
  with pay as (
    select 'zepto'::text as kind, o.id, round(o.total_paise / 100.0)::int as amount_inr,
           'groceries'::text as what, null::text as note,
           o.placed_by as by_id, coalesce(m.username, o.placed_by_name) as by_name,
           (o.paid_at at time zone 'Asia/Kolkata')::date as paid_on, o.paid_at as at, false as removable
    from public.zepto_orders o left join public.members m on m.id = o.placed_by
    where o.household_id = p_household and o.status = 'paid' and o.paid_at is not null
    union all
    select 'cook', c.id, c.amount_inr, 'cook', null,
           c.paid_by, m.username,
           (c.paid_at at time zone 'Asia/Kolkata')::date, c.paid_at, false
    from public.cook_payments c left join public.members m on m.id = c.paid_by
    where c.household_id = p_household and c.paid_at is not null and c.amount_inr > 0
    union all
    select 'typed', h.id, h.amount_inr, h.what, h.note,
           h.paid_by, coalesce(m.username, h.paid_by_name),
           h.paid_on, h.created_at,
           (v_admin or h.created_by = v_me or h.paid_by = v_me)
    from public.house_payments h left join public.members m on m.id = h.paid_by
    where h.household_id = p_household
  ),
  mine as (select * from pay where paid_on >= v_from and paid_on < v_to),
  people as (
    -- Everyone in the home who uses the app, even at zero, then anyone else who paid this month.
    select m.id, m.username as name, coalesce((select sum(x.amount_inr) from mine x where x.by_id = m.id), 0)::int as total_inr, m.created_at as joined
    from public.members m where m.household_id = p_household and m.status = 'active'
    union all
    select null::uuid, coalesce(x.by_name, 'Someone'), sum(x.amount_inr)::int, null::timestamptz
    from mine x
    where x.by_id is null or not exists (select 1 from public.members m where m.id = x.by_id and m.household_id = p_household and m.status = 'active')
    group by coalesce(x.by_name, 'Someone')
  )
  select jsonb_build_object(
    'month', v_from,
    'total_inr', coalesce((select sum(amount_inr) from mine), 0),
    'by_what', coalesce((select jsonb_agg(jsonb_build_object('what', w.what, 'total_inr', w.total) order by w.total desc, w.what)
                         from (select what, sum(amount_inr)::int as total from mine group by what) w), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'total_inr', p.total_inr) order by p.joined nulls last, p.name) from people p), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', x.id, 'kind', x.kind, 'what', x.what, 'note', x.note, 'amount_inr', x.amount_inr,
                    'paid_by_id', x.by_id, 'paid_by', x.by_name, 'paid_on', x.paid_on, 'removable', x.removable)
                  order by x.paid_on desc, x.at desc) from mine x), '[]'::jsonb),
    'last_month', jsonb_build_object(
      'month', (v_from - interval '1 month')::date,
      'total_inr', coalesce((select sum(amount_inr) from pay where paid_on >= (v_from - interval '1 month')::date and paid_on < v_from), 0))
  ) into v;
  return v;
end;
$$;
revoke execute on function public.home_spend(uuid, date) from public, anon;
grant execute on function public.home_spend(uuid, date) to authenticated, service_role;
