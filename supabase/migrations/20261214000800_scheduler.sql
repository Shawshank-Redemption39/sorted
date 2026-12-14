-- Sorted: the scheduler's to-do list, checked every 5 minutes by one job.

create table public.due_tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households (id) on delete cascade,
  cook_id uuid references public.cooks (id) on delete cascade,
  task text not null check (task in ('morning_menu', 'menu_cutoff', 'use_soon_nudge', 'weekly_check', 'budget_warning', 'cook_leave', 'delete_audio', 'refresh_taste')),
  payload jsonb not null default '{}',
  due_at timestamptz not null,
  state text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'cancelled', 'failed')),
  attempts int not null default 0,
  last_error text,
  dedupe_key text unique,           -- one cut-off per home per day, one morning menu per cook per day
  created_at timestamptz not null default now(),
  done_at timestamptz,
  check (household_id is not null or cook_id is not null)
);
comment on table public.due_tasks is 'What is due when: cut-offs, morning messages, nudges, weekly checks. Server only.';
create index due_tasks_waiting on public.due_tasks (due_at) where state = 'waiting';
