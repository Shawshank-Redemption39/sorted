-- Sorted: people. Who the homes, family members and cooks are,
-- and which cook works in which home.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  house_code text not null unique default private.generate_house_code()
    check (house_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  default_eaters int not null default 4 check (default_eaters between 1 and 20),
  -- When the menu must be decided. same_day: lunch by lunch_cutoff, dinner by dinner_cutoff.
  -- night_before: both meals by night_cutoff the evening before.
  cutoff_mode text not null default 'same_day' check (cutoff_mode in ('same_day', 'night_before')),
  lunch_cutoff time not null default '09:00',
  dinner_cutoff time not null default '17:00',
  night_cutoff time not null default '22:00',
  nonveg_off_days text[] not null default '{}'
    check (nonveg_off_days <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  cuisines text[] not null default '{}',
  avoid text[] not null default '{}',
  avoid_items text[] not null default '{}',        -- item ids: allergies and dislikes
  usual_dishes text[] not null default '{}',       -- dish ids ticked in setup
  week_budget_inr int check (week_budget_inr is null or week_budget_inr >= 0),
  status text not null default 'active' check (status in ('active', 'paused')),
  paused_until date,
  setup_step int not null default 1 check (setup_step between 1 and 6), -- 6 = setup finished
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'paused' or paused_until is not null)
);
comment on table public.households is 'One row per home. The house code is used by family and cooks to ask to join; the admin approves every join.';

create trigger households_touch before update on public.households
  for each row execute function private.touch_updated_at();

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  username text not null check (length(trim(username)) between 2 and 30),
  -- PoC sign-in: each phone gets an anonymous session; every session this person
  -- has used is remembered here. Phone login replaces this at launch.
  auth_user_ids uuid[] not null default '{}',
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'waiting' check (status in ('waiting', 'active', 'removed')),
  approved_by uuid references public.members (id) on delete set null,
  approved_at timestamptz,
  notifications boolean not null default true,
  consent_at timestamptz,
  consent_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.members is 'Family members. No passwords, email or OTP in the PoC: a username plus the house code, approved once by an admin.';

-- Usernames are unique within a home, ignoring case and extra spaces.
create unique index members_username_per_home on public.members (household_id, lower(regexp_replace(trim(username), '\s+', ' ', 'g')));
create index members_auth_user_ids on public.members using gin (auth_user_ids);
create index members_household on public.members (household_id);

create trigger members_touch before update on public.members
  for each row execute function private.touch_updated_at();

create table public.cooks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'), -- E.164, e.g. +919812345678
  language text not null default 'hi' check (language in ('hi', 'en')),
  auth_user_id uuid unique, -- session for the cook web view, opened from a link the bot sends
  consent_at timestamptz,
  consent_version text,
  open_question jsonb, -- the one question the bot is waiting on her answer for, with its expiry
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
  status text not null default 'waiting' check (status in ('invited', 'waiting', 'active', 'paused', 'removed')),
  meals text[] not null default '{lunch,dinner}',
  slot_start time,
  slot_end time,
  can_edit_stock boolean not null default true,
  requested_at timestamptz not null default now(),
  joined_at timestamptz,
  approved_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, cook_id) -- a cook is linked to the same home only once
);
comment on table public.links is 'One row per cook-and-home pair. Everything a cook does is recorded against her link.';
create index links_cook on public.links (cook_id);

create trigger links_touch before update on public.links
  for each row execute function private.touch_updated_at();

-- Links may only move along fixed steps (see packages/engines/src/mapping/links.ts).
create or replace function private.check_link_move()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'invited' and new.status in ('waiting', 'removed')) or
    (old.status = 'waiting' and new.status in ('active', 'removed')) or
    (old.status = 'active'  and new.status in ('paused', 'removed')) or
    (old.status = 'paused'  and new.status in ('active', 'removed')) or
    -- a removed cook can ask again; that goes back to waiting for a fresh approval
    (old.status = 'removed' and new.status = 'waiting')
  ) then
    raise exception 'A cook link cannot move from % to %', old.status, new.status
      using errcode = 'check_violation';
  end if;
  if new.status = 'active' and new.joined_at is null then
    new.joined_at := now();
  end if;
  return new;
end;
$$;

create trigger links_move before update of status on public.links
  for each row execute function private.check_link_move();
