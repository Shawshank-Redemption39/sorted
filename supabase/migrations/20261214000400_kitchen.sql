-- Sorted: kitchen ledger. Where each item stands now, and the add-only history
-- of how it got there. The two are always written together by
-- public.record_stock_change, so they can never disagree.

create table public.current_stock (
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text not null references public.items (id),
  count numeric check (count is null or count >= 0),          -- count items
  gauge int check (gauge is null or gauge between 0 and 100), -- level items; hidden from the family
  bought_on date,
  daily_use numeric check (daily_use is null or daily_use > 0), -- this home's own daily use, if different
  last_confirmed_at timestamptz,
  last_confirmed_by text,                                      -- "Rekha", "Anita"
  updated_at timestamptz not null default now(),
  primary key (household_id, item_id)
);
comment on table public.current_stock is 'One row per home and item. The gauge is never shown to the family; they see plenty, some, running out or out.';

create table public.stock_changes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  item_id text not null references public.items (id),
  delta_count numeric,
  delta_gauge int,
  set_count numeric,
  set_gauge int check (set_gauge is null or set_gauge between 0 and 100),
  count_before numeric,
  gauge_before int,
  count_after numeric,
  gauge_after int,
  reason text not null check (reason in ('setup', 'cooked', 'bought', 'cook_said', 'family_edit', 'daily_use', 'weekly_check', 'undo', 'spoiled')),
  note text,
  by_member uuid references public.members (id) on delete set null,
  by_cook uuid references public.cooks (id) on delete set null,
  by_name text,                                 -- kept so history still reads right if a person is removed
  link_id uuid references public.links (id) on delete set null,
  undo_of uuid references public.stock_changes (id),
  undone_by uuid,                               -- set once, when this change is undone
  meal_plan_id uuid,                            -- the cooked meal that caused it, if any
  created_at timestamptz not null default now(),
  check (num_nonnulls(delta_count, delta_gauge, set_count, set_gauge) >= 1 or reason = 'undo')
);
comment on table public.stock_changes is 'Add-only history of every stock change: who, what, why, and which cook link.';
create index stock_changes_home_time on public.stock_changes (household_id, created_at desc);
create index stock_changes_home_item on public.stock_changes (household_id, item_id, created_at desc);

-- History is add-only. The one exception is marking a change as undone (undone_by),
-- and deleting a whole home when its family asks for its data to be deleted.
create or replace function private.stock_changes_add_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('sorted.allow_purge', true), '') = 'on' then
      return old;
    end if;
    raise exception 'Stock history cannot be deleted' using errcode = 'insufficient_privilege';
  end if;
  if old.undone_by is null and new.undone_by is not null
     and (to_jsonb(new) - 'undone_by') = (to_jsonb(old) - 'undone_by') then
    return new;
  end if;
  raise exception 'Stock history cannot be changed' using errcode = 'insufficient_privilege';
end;
$$;

create trigger stock_changes_add_only before update or delete on public.stock_changes
  for each row execute function private.stock_changes_add_only();
