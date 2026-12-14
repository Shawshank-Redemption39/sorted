-- Sorted: privacy rules.
--
-- The database enforces privacy, not the app. Every table is locked by default
-- and a row is only returned when one of the rules below says this signed-in
-- person may see it. So even a buggy screen cannot show another home's kitchen.
--
--   Family members  read and change only their own home's data. Admins alone
--                   approve or remove people and cooks, reset the code, change the budget.
--   Waiting members see nothing of the home until an admin approves them.
--   Cooks           see only homes where their link is active, and only kitchen
--                   data there: menu, recipes, stock. Never budget, spend or prices.
--   Homes           never see each other, or a cook's other homes.
--   The bot and the scheduler use the server-only service role.

-- ---------- Who am I? ----------

create or replace function private.my_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.household_id
  from public.members m
  where (select auth.uid()) = any (m.auth_user_ids)
    and m.status = 'active';
$$;

create or replace function private.is_member(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = p_household
      and (select auth.uid()) = any (m.auth_user_ids)
      and m.status = 'active'
  );
$$;

create or replace function private.is_admin(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = p_household
      and (select auth.uid()) = any (m.auth_user_ids)
      and m.status = 'active'
      and m.role = 'admin'
  );
$$;

create or replace function private.my_member_id(p_household uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.members m
  where m.household_id = p_household
    and (select auth.uid()) = any (m.auth_user_ids)
    and m.status = 'active'
  limit 1;
$$;

create or replace function private.my_cook_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.cooks c where c.auth_user_id = (select auth.uid());
$$;

-- Homes where I am a cook with an active link.
create or replace function private.my_cook_household_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.household_id
  from public.links l
  join public.cooks c on c.id = l.cook_id
  where c.auth_user_id = (select auth.uid())
    and l.status = 'active';
$$;

-- Kitchen data (stock, menu, recipes) is visible to the home's members and its active cooks.
create or replace function private.can_see_kitchen(p_household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_member(p_household)
      or p_household in (select private.my_cook_household_ids());
$$;

grant execute on all functions in schema private to authenticated, service_role;

-- ---------- Switch on row level security everywhere ----------

alter table public.households         enable row level security;
alter table public.members            enable row level security;
alter table public.cooks              enable row level security;
alter table public.links              enable row level security;
alter table public.items              enable row level security;
alter table public.dishes             enable row level security;
alter table public.recipes            enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.current_stock      enable row level security;
alter table public.stock_changes      enable row level security;
alter table public.meal_plans         enable row level security;
alter table public.suggestions_shown  enable row level security;
alter table public.taste_profile      enable row level security;
alter table public.messages           enable row level security;
alter table public.shopping_items     enable row level security;
alter table public.spend              enable row level security;
alter table public.due_tasks          enable row level security;

-- Signed-out visitors get nothing at all.
revoke all on all tables in schema public from anon;

-- ---------- People ----------

-- Members see their own home. Cooks read homes through public.cook_homes(), which
-- returns only the name, so they never see the budget or settings.
create policy "members read their home" on public.households
  for select to authenticated
  using (private.is_member(id));

-- Any member can change everyday settings; the trigger below keeps the
-- budget, code and pause for admins only.
create policy "members update their home" on public.households
  for update to authenticated
  using (private.is_member(id))
  with check (private.is_member(id));

create or replace function private.guard_household_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The server and Sorted's own functions (which run as the database owner) may change anything.
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if new.house_code is distinct from old.house_code then
    raise exception 'The house code can only be reset from Settings by an admin' using errcode = 'insufficient_privilege';
  end if;
  if (new.week_budget_inr is distinct from old.week_budget_inr
      or new.status is distinct from old.status
      or new.paused_until is distinct from old.paused_until)
     and not private.is_admin(old.id) then
    raise exception 'Only the home''s admin can change the budget or pause the home' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger households_guard before update on public.households
  for each row execute function private.guard_household_update();

-- Members see everyone in their home (including people waiting for approval, so
-- the admin can approve them). A waiting person sees only their own row.
create policy "members read people in their home" on public.members
  for select to authenticated
  using (private.is_member(household_id) or (select auth.uid()) = any (auth_user_ids));

-- Families see the cooks linked to their home (any status, so admins can approve);
-- a cook sees her own profile.
create policy "families read their cooks" on public.cooks
  for select to authenticated
  using (
    auth_user_id = (select auth.uid())
    or exists (select 1 from public.links l where l.cook_id = cooks.id and private.is_member(l.household_id))
  );

create policy "families and the cook read links" on public.links
  for select to authenticated
  using (private.is_member(household_id) or cook_id = private.my_cook_id());

-- ---------- Catalog ----------

create policy "everyone signed in reads items" on public.items
  for select to authenticated using (true);

create policy "everyone signed in reads dishes" on public.dishes
  for select to authenticated using (true);

-- Shared, approved recipes are visible to all; a private recipe only to its home and that home's cooks.
create policy "read shared or own recipes" on public.recipes
  for select to authenticated
  using (
    (visibility = 'shared' and review = 'approved')
    or (owner_household_id is not null and private.can_see_kitchen(owner_household_id))
  );

create policy "read ingredients of visible recipes" on public.recipe_ingredients
  for select to authenticated
  using (exists (select 1 from public.recipes r where r.id = recipe_ingredients.recipe_id));

-- ---------- Kitchen ----------
-- Read by the home and its active cooks. Written only through
-- public.record_stock_change, which keeps both tables in step.

create policy "home and cooks read stock" on public.current_stock
  for select to authenticated using (private.can_see_kitchen(household_id));

create policy "home and cooks read stock history" on public.stock_changes
  for select to authenticated using (private.can_see_kitchen(household_id));

-- ---------- Meals and taste ----------

create policy "home and cooks read meal plans" on public.meal_plans
  for select to authenticated using (private.can_see_kitchen(household_id));

create policy "members add meal plans" on public.meal_plans
  for insert to authenticated with check (private.is_member(household_id));

create policy "members change meal plans" on public.meal_plans
  for update to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id));

create policy "members remove meal plans" on public.meal_plans
  for delete to authenticated using (private.is_member(household_id));

create policy "members read suggestions shown" on public.suggestions_shown
  for select to authenticated using (private.is_member(household_id));

create policy "members record suggestions shown" on public.suggestions_shown
  for insert to authenticated with check (private.is_member(household_id));

create policy "members record what they picked" on public.suggestions_shown
  for update to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id));

create policy "members read their taste profile" on public.taste_profile
  for select to authenticated using (private.is_member(household_id));

-- ---------- Cook conversation ----------
-- The family sees what their cook said about their home; a cook sees her own messages.

create policy "home and cook read messages" on public.messages
  for select to authenticated
  using (
    (household_id is not null and private.is_member(household_id))
    or cook_id = private.my_cook_id()
  );

-- ---------- Shopping and money: family only, never cooks ----------

create policy "members manage shopping" on public.shopping_items
  for all to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id));

create policy "members manage spend" on public.spend
  for all to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id));

-- ---------- Scheduler: server only ----------
-- No policies on due_tasks: only the service role (which bypasses these rules) can use it.

-- Tables with no write policy above cannot be written by the apps at all.
-- Their writes go through the functions in the next migration, which check who is asking.
