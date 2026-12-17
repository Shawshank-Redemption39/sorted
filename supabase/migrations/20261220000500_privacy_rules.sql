-- Sorted pilot: privacy rules. The database enforces privacy, not the app.
-- Every table is locked by default; a row is returned only when a rule below allows it.
--
--   Family members  read only their own home. Writes go through the functions in the next file.
--   Waiting members see nothing of the home until an admin approves them.
--   The cook        has no app in the pilot: she only talks to the bot on WhatsApp.
--   The bot         uses the server-only service role.
--   Homes           never see each other.

create or replace function private.is_member(p_household uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = p_household and (select auth.uid()) = any (m.auth_user_ids) and m.status = 'active'
  );
$$;

create or replace function private.is_admin(p_household uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = p_household and (select auth.uid()) = any (m.auth_user_ids) and m.status = 'active' and m.role = 'admin'
  );
$$;

create or replace function private.my_member_id(p_household uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select m.id from public.members m
  where m.household_id = p_household and (select auth.uid()) = any (m.auth_user_ids) and m.status = 'active'
  limit 1;
$$;

create or replace function private.is_server()
returns boolean language sql stable set search_path = ''
-- Only the claim counts: inside a security definer function current_user is always the owner.
as $$ select coalesce((select auth.role()) = 'service_role', false) $$;

grant execute on all functions in schema private to authenticated, service_role;

alter table public.households     enable row level security;
alter table public.members        enable row level security;
alter table public.cooks          enable row level security;
alter table public.links          enable row level security;
alter table public.items          enable row level security;
alter table public.dishes         enable row level security;
alter table public.recipes        enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.home_dishes    enable row level security;
alter table public.meals          enable row level security;
alter table public.meal_dishes    enable row level security;
alter table public.shopping_items enable row level security;
alter table public.home_events    enable row level security;
alter table public.messages       enable row level security;

revoke all on all tables in schema public from anon;

-- Reads only. No table has an insert, update or delete rule for the apps:
-- every write goes through a function that checks who is asking.
create policy "members read their home" on public.households
  for select to authenticated using (private.is_member(id));

create policy "members read people in their home" on public.members
  for select to authenticated
  using (private.is_member(household_id) or (select auth.uid()) = any (auth_user_ids));

create policy "members read their cook" on public.cooks
  for select to authenticated
  using (exists (select 1 from public.links l where l.cook_id = cooks.id and l.status = 'active' and private.is_member(l.household_id)));

create policy "members read their cook link" on public.links
  for select to authenticated using (private.is_member(household_id));

create policy "everyone signed in reads items" on public.items for select to authenticated using (true);
create policy "everyone signed in reads dishes" on public.dishes for select to authenticated using (true);
create policy "everyone signed in reads Sorted's recipes" on public.recipes
  for select to authenticated using (visibility = 'shared' and review = 'approved');
create policy "read ingredients of visible recipes" on public.recipe_ingredients
  for select to authenticated using (exists (select 1 from public.recipes r where r.id = recipe_ingredients.recipe_id));

create policy "members read their dishes" on public.home_dishes
  for select to authenticated using (private.is_member(household_id));
create policy "members read their meals" on public.meals
  for select to authenticated using (private.is_member(household_id));
create policy "members read their meal dishes" on public.meal_dishes
  for select to authenticated using (exists (select 1 from public.meals m where m.id = meal_dishes.meal_id and private.is_member(m.household_id)));
create policy "members read their list" on public.shopping_items
  for select to authenticated using (private.is_member(household_id));
create policy "members read their updates" on public.home_events
  for select to authenticated using (private.is_member(household_id));
-- The family sees what their cook said about their home, and what Sorted sent her about it.
create policy "members read their home's messages" on public.messages
  for select to authenticated using (household_id is not null and private.is_member(household_id));
