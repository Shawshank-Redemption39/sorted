-- Sorted pilot: people. The home, the family members, the cook, and when she comes.
-- One cook per home in the pilot; the tables already allow more later.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  -- Family members join with this code. The cook never needs it: the family adds her by phone.
  house_code text not null unique default private.generate_house_code()
    check (house_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  eaters int not null default 4 check (eaters between 1 and 20),
  setup_step int not null default 1 check (setup_step between 1 and 3), -- 1 who eats, 2 the cook, 3 done
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.households is 'One row per home.';
create trigger households_touch before update on public.households
  for each row execute function private.touch_updated_at();

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  username text not null check (length(trim(username)) between 2 and 30),
  -- Pilot sign-in: every phone gets an anonymous session; the sessions this person used are kept here.
  auth_user_ids uuid[] not null default '{}',
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'waiting' check (status in ('waiting', 'active', 'removed')),
  approved_by uuid references public.members (id) on delete set null,
  approved_at timestamptz,
  tour_seen_at timestamptz,
  events_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.members is 'Family members. A username plus the house code, approved once by an admin. Phone sign-in comes before launch.';
create unique index members_username_per_home on public.members (household_id, lower(regexp_replace(trim(username), '\s+', ' ', 'g')));
create index members_auth_user_ids on public.members using gin (auth_user_ids);
create trigger members_touch before update on public.members
  for each row execute function private.touch_updated_at();

create table public.cooks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'), -- E.164, e.g. +919812345678
  consent_at timestamptz,          -- she said Haan to what Sorted keeps and why
  consent_version text,
  open_question jsonb,             -- the one question the bot is waiting on her answer for
  last_household_id uuid references public.households (id) on delete set null, -- the home she last talked about
  last_household_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.cooks is 'One row per cook, whichever homes she works in.';
create trigger cooks_touch before update on public.cooks
  for each row execute function private.touch_updated_at();

create table public.links (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  cook_id uuid not null references public.cooks (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'removed')),
  arrives_at time not null default '10:30',          -- the check deadline on her visit
  days_off text[] not null default '{sun}' check (days_off <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  leave_dates date[] not null default '{}',          -- days she said she won't come
  meals text[] not null default '{lunch,dinner}' check (meals <@ array['breakfast', 'lunch', 'dinner'] and cardinality(meals) > 0),
  added_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, cook_id)
);
comment on table public.links is 'Which cook works in which home, and when she comes. The family adds her by phone number.';
create unique index links_one_cook_per_home on public.links (household_id) where status = 'active';
create index links_cook on public.links (cook_id);
create trigger links_touch before update on public.links
  for each row execute function private.touch_updated_at();

-- Wrong house codes, for the limit of 5 an hour per phone. Internal only.
create table private.join_attempts (
  key text not null,
  at timestamptz not null default now()
);
create index join_attempts_key_time on private.join_attempts (key, at desc);
