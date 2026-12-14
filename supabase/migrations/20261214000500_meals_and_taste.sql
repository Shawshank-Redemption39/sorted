-- Sorted: meals and taste. What was offered, chosen, cooked and liked.

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  recipe_id uuid references public.recipes (id),
  eaters int not null check (eaters between 0 and 40),   -- 0 means nobody is eating at home
  guests int not null default 0 check (guests >= 0),
  picked_by_kind text check (picked_by_kind in ('family', 'cook')),
  picked_by_member uuid references public.members (id) on delete set null,
  picked_by_cook uuid references public.cooks (id) on delete set null,
  status text not null default 'not_picked' check (status in ('not_picked', 'picked', 'sent_to_cook', 'cooked', 'skipped')),
  sent_at timestamptz,
  cooked_at timestamptz,
  rating text check (rating in ('up', 'down')),
  rated_by uuid references public.members (id) on delete set null,
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, date, meal),
  -- a rating can only exist on a meal that was actually cooked
  check (rating is null or status = 'cooked'),
  check (status = 'not_picked' or status = 'skipped' or recipe_id is not null)
);
comment on table public.meal_plans is 'What is being cooked, per home, day and meal, with the thumbs up or down once it is eaten.';
create index meal_plans_recipe_rated on public.meal_plans (recipe_id) where rating is not null;

create trigger meal_plans_touch before update on public.meal_plans
  for each row execute function private.touch_updated_at();

create table public.suggestions_shown (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  for_date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  shown_to text not null check (shown_to in ('family', 'cook')),
  options jsonb not null,           -- [{recipe_id, dish_id, score, missing: [...], reason}] in the order shown
  picked_recipe_id uuid references public.recipes (id),
  engine_version text not null default 'rules-v1',
  created_at timestamptz not null default now()
);
comment on table public.suggestions_shown is 'Every list of options offered, in order, and what was picked.';
create index suggestions_shown_home on public.suggestions_shown (household_id, created_at desc);

create table public.taste_profile (
  household_id uuid primary key references public.households (id) on delete cascade,
  favourites jsonb not null default '[]',        -- [{dish_id, picks, ups}]
  cuisine_share jsonb not null default '{}',     -- {"gujarati": 0.6, "north_indian": 0.4}
  stop_suggesting jsonb not null default '[]',   -- [{dish_id, why}]
  recipe_scores jsonb not null default '{}',     -- {recipe_id: score} from picks and ratings
  usually_picked_by text check (usually_picked_by in ('family', 'cook')),
  picks_ahead_days numeric,
  updated_at timestamptz not null default now()
);
comment on table public.taste_profile is 'One row per home, kept up to date from meal plans and suggestions shown. Makes suggestions quick and readable.';
