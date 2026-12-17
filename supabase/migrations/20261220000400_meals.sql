-- Sorted pilot: meals, the shopping list, what the family is told, and every WhatsApp message.

-- Dishes a family adds for itself, with its main ingredients (catalog items or typed names).
create table public.home_dishes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  meals text[] not null default '{lunch,dinner}' check (meals <@ array['breakfast', 'lunch', 'dinner']),
  ingredients jsonb not null default '[]' check (jsonb_typeof(ingredients) = 'array'), -- [{item_id, name}]
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index home_dishes_name on public.home_dishes (household_id, lower(trim(name)));

-- One row per home, cooking day and meal. Its state is worked out from these times
-- (packages/engines/src/meals), never stored.
create table public.meals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  no_cooking text check (no_cooking in ('eating_out', 'away', 'cook_leave', 'family_cooks')),
  picked_at timestamptz,          -- the last time the dishes changed
  picked_by uuid references public.members (id) on delete set null,
  checked_at timestamptz,         -- the cook (or the family) checked the ingredients
  checked_by text check (checked_by in ('cook', 'family')),
  check_sent_at timestamptz,      -- the cook was sent these ingredients to check
  with_cook_at timestamptz,       -- she fetched it as today's menu
  menu_sent_at timestamptz,       -- the last menu (or change) she was sent
  started_at timestamptz,         -- she tapped Shuru: the meal is locked
  cooked_at timestamptz,          -- she tapped Ho gaya
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, date, meal)
);
create trigger meals_touch before update on public.meals
  for each row execute function private.touch_updated_at();

create table public.meal_dishes (
  meal_id uuid not null references public.meals (id) on delete cascade,
  position int not null,
  dish_id text references public.dishes (id),
  home_dish_id uuid references public.home_dishes (id) on delete cascade,
  name text not null,
  primary key (meal_id, position),
  check ((dish_id is null) <> (home_dish_id is null))
);

-- The shopping list. Each row says what is needed, for which cooking day and meals, and by when.
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text references public.items (id),
  name text not null,
  status text not null default 'out' check (status in ('out', 'low')),
  for_date date,
  for_meals text[] not null default '{}',
  needed_by timestamptz,
  source text not null check (source in ('cook', 'family')),
  added_by text,                  -- the cook's or member's name, as the family sees it
  bought_at timestamptz,
  bought_by uuid references public.members (id) on delete set null,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index shopping_items_home on public.shopping_items (household_id, created_at desc);
-- The same thing is on the open list once.
create unique index shopping_items_open on public.shopping_items (household_id, lower(name)) where bought_at is null and removed_at is null;

-- What the family is told in the app, the same minute: "Rekha checked Thursday's food".
create table public.home_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  unique (household_id, dedupe_key)
);
create index home_events_home on public.home_events (household_id, created_at desc);

-- Every WhatsApp message in and out. Outgoing messages are saved first, then sent (the outbox),
-- so a failed send is retried and nothing is lost.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  cook_id uuid references public.cooks (id) on delete set null,
  household_id uuid references public.households (id) on delete set null,
  direction text not null check (direction in ('in', 'out')),
  type text not null check (type in ('text', 'voice', 'button', 'system')),
  body text,                      -- text sent or received, or the voice transcript
  buttons text[],                 -- reply buttons sent with it
  wa_message_id text unique,      -- WhatsApp's own id: a message delivered twice is saved once
  audio_path text,
  understood jsonb,
  read_by text check (read_by in ('rules', 'ai')),
  status text not null default 'received' check (status in ('received', 'queued', 'processing', 'done', 'failed', 'sent', 'delivered', 'read')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index messages_cook_time on public.messages (cook_id, created_at desc);
create index messages_home_time on public.messages (household_id, created_at desc) where household_id is not null;
create index messages_queue on public.messages (status, created_at) where status in ('queued', 'failed', 'processing');
