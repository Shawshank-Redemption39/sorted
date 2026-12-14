-- Sorted: shopping and money. Cooks never see these tables.

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text references public.items (id),
  custom_name text,                         -- for things not in the catalog
  amount text,                              -- "1 packet", "500 g"
  quantity numeric,                         -- for count items, how many to add to stock when bought
  why text,                                 -- "missing for sev tameta tonight", "running out"
  source text not null default 'manual' check (source in ('manual', 'meal', 'running_out', 'daily', 'cook')),
  for_meal_plan uuid references public.meal_plans (id) on delete set null,
  estimated_price_inr numeric,
  price_source text check (price_source in ('home_paid', 'typical', 'live')),
  bought boolean not null default false,
  bought_at timestamptz,
  paid_inr numeric check (paid_inr is null or paid_inr >= 0),
  added_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (item_id is not null or custom_name is not null)
);
comment on table public.shopping_items is 'One shared list per home. Each item appears once.';
create unique index shopping_items_once on public.shopping_items (household_id, item_id) where item_id is not null and not bought;
create index shopping_items_home on public.shopping_items (household_id, bought, created_at desc);

create trigger shopping_items_touch before update on public.shopping_items
  for each row execute function private.touch_updated_at();

create table public.spend (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null default private.today_ist(),
  shop text,                                -- Zepto, Sabziwala
  amount_inr numeric not null check (amount_inr >= 0),
  note text,
  entered_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.spend is 'One row per order or shop visit. Budget left is the week budget minus spend so far.';
create index spend_home_date on public.spend (household_id, date desc);
