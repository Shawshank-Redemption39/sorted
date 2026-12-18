-- The family's side, part 2: Week, Table, Kitchen, Money, the dish screen and after-meal feedback.
--
-- 1. Dish changes: leave an ingredient out, or add one, for one meal or always for this home.
--    The cook's menu and her check follow the change; she is told what to leave out.
-- 2. After the meal: loved it, fine, not again, per person per dish. The cook only ever sees
--    the kind part, as a count ("Dal tadka ko 5 thumbs up"), never names and never dislikes.
-- 3. The Table: dish suggestions with comments and "Add to plan"; anyone can approve a week;
--    notes for the kitchen (out tonight, guest, keep my food) that change how many eat.
-- 4. Thank-yous to the cook, counted in her Hisaab.
--
-- Every new table has row level security: a home reads only its own rows. Every write is a
-- function that checks who is asking. Money still never passes through Sorted.

-- ---------- 1. Dish changes ----------

-- "Always for this home": keyed by the dish ("d:rajma" or "h:<home dish id>").
create table public.dish_changes (
  household_id uuid not null references public.households (id) on delete cascade,
  dish_key text not null check (dish_key ~ '^(d:[a-z][a-z0-9_]*|h:[0-9a-f-]{36})$'),
  left_out text[] not null default '{}',       -- item ids (or lower-case names) not to use
  added jsonb not null default '[]' check (jsonb_typeof(added) = 'array'), -- [{item_id, name}]
  updated_by uuid references public.members (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (household_id, dish_key)
);
comment on table public.dish_changes is 'How this home always wants a dish: ingredients left out or added. Only this home reads it.';
alter table public.dish_changes enable row level security;
revoke all on public.dish_changes from anon;
create policy "members read their dish changes" on public.dish_changes
  for select to authenticated using (private.is_member(household_id));

-- "This meal only": when set, these replace the home's standing change for this one meal.
alter table public.meal_dishes
  add column left_out text[],
  add column added jsonb check (added is null or jsonb_typeof(added) = 'array');
comment on column public.meal_dishes.left_out is 'This meal only: ingredients left out. Null means the home''s usual way.';

-- The ingredients of one dish in one meal, after the home's and this meal's changes.
-- Returns {ingredients: [...], left_out: [...]} so the cook can be told what not to use.
create or replace function private.dish_for_meal(p_household uuid, p_dish text, p_home_dish uuid, p_left_out text[], p_added jsonb)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with base as (
    select x, ord from jsonb_array_elements(private.dish_ingredients(p_dish, p_home_dish)) with ordinality as b(x, ord)
  ),
  change as (
    select coalesce(p_left_out, c.left_out, '{}') as left_out,
           coalesce(p_added, c.added, '[]'::jsonb) as added
    from (select 1) one
    left join public.dish_changes c
      on c.household_id = p_household
     and c.dish_key = case when p_dish is not null then 'd:' || p_dish else 'h:' || p_home_dish::text end
     and p_left_out is null and p_added is null
  ),
  keyed as (
    select x, ord, coalesce(x ->> 'item_id', lower(x ->> 'name')) as k from base
  )
  select jsonb_build_object(
    'ingredients', coalesce((select jsonb_agg(x order by ord) from keyed, change where not (k = any (change.left_out))), '[]'::jsonb)
                   || coalesce((select jsonb_agg(jsonb_build_object('item_id', a ->> 'item_id', 'name', a ->> 'name',
                                     'names', coalesce((select to_jsonb(i.names) from public.items i where i.id = a ->> 'item_id'), '[]'::jsonb)) order by o)
                                from change, jsonb_array_elements(change.added) with ordinality as e(a, o)
                                where not exists (select 1 from keyed where keyed.k = coalesce(a ->> 'item_id', lower(a ->> 'name')) and not (keyed.k = any (change.left_out)))), '[]'::jsonb),
    'left_out', coalesce((select jsonb_agg(x order by ord) from keyed, change where k = any (change.left_out)), '[]'::jsonb),
    'changed', (select cardinality(change.left_out) > 0 or jsonb_array_length(change.added) > 0 from change),
    'this_meal_only', p_left_out is not null or p_added is not null
  );
$$;
revoke execute on function private.dish_for_meal(uuid, text, uuid, text[], jsonb) from public, anon, authenticated;

-- Save a change to a dish. p_meal null with p_always true changes the home's usual way only.
-- p_left_out: item ids (or names) of the dish's own ingredients. p_added: [{item_id} or {name}].
-- p_always true: from now on, for this home (and this meal goes back to the usual way).
-- p_always false: this meal only.
create or replace function public.save_dish_change(
  p_household uuid, p_meal uuid, p_position int, p_dish_id text, p_home_dish_id uuid,
  p_left_out text[], p_added jsonb, p_always boolean
)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_meal public.meals;
  v_key text;
  v_added jsonb := '[]';
  a jsonb;
  v_name text;
  v_left text[] := array(select distinct lower(trim(x)) from unnest(coalesce(p_left_out, '{}')) x where trim(x) <> '');
begin
  perform private.require_member(p_household);
  if (p_dish_id is null) = (p_home_dish_id is null) then
    raise exception 'Unknown dish' using errcode = 'check_violation';
  end if;
  if p_dish_id is not null and not exists (select 1 from public.dishes where id = p_dish_id) then
    raise exception 'Unknown dish' using errcode = 'check_violation';
  end if;
  if p_home_dish_id is not null and not exists (select 1 from public.home_dishes where id = p_home_dish_id and household_id = p_household) then
    raise exception 'Unknown dish' using errcode = 'check_violation';
  end if;
  v_key := case when p_dish_id is not null then 'd:' || p_dish_id else 'h:' || p_home_dish_id::text end;
  if cardinality(v_left) > 20 or jsonb_array_length(coalesce(p_added, '[]')) > 10 then
    raise exception 'That is too many changes for one dish' using errcode = 'check_violation';
  end if;
  for a in select * from jsonb_array_elements(coalesce(p_added, '[]')) loop
    if nullif(a ->> 'item_id', '') is not null then
      select name into v_name from public.items where id = a ->> 'item_id';
      if v_name is null then raise exception 'Unknown ingredient' using errcode = 'check_violation'; end if;
      v_added := v_added || jsonb_build_array(jsonb_build_object('item_id', a ->> 'item_id', 'name', v_name));
    else
      v_name := trim(coalesce(a ->> 'name', ''));
      if length(v_name) not between 1 and 40 then raise exception 'Type the ingredient''s name' using errcode = 'check_violation'; end if;
      v_added := v_added || jsonb_build_array(jsonb_build_object('item_id', null, 'name', v_name));
    end if;
  end loop;

  if p_meal is not null then
    select * into v_meal from public.meals where id = p_meal and household_id = p_household;
    if v_meal.id is null or not exists (select 1 from public.meal_dishes d where d.meal_id = p_meal and d.position = p_position
                                          and d.dish_id is not distinct from p_dish_id and d.home_dish_id is not distinct from p_home_dish_id) then
      raise exception 'That dish is no longer in this meal' using errcode = 'check_violation';
    end if;
    if private.meal_locked(v_meal) then
      raise exception '% has already started cooking. This meal can''t be changed now', private.cook_name(p_household) using errcode = 'check_violation';
    end if;
  elsif not p_always then
    raise exception 'Choose a meal, or keep the change always' using errcode = 'check_violation';
  end if;

  if p_always then
    insert into public.dish_changes (household_id, dish_key, left_out, added, updated_by)
    values (p_household, v_key, v_left, v_added, private.my_member_id(p_household))
    on conflict (household_id, dish_key) do update
      set left_out = excluded.left_out, added = excluded.added, updated_by = excluded.updated_by, updated_at = now();
    delete from public.dish_changes where household_id = p_household and dish_key = v_key and left_out = '{}' and added = '[]';
    -- Every meal ahead that has this dish follows the new way, unless it is already cooking.
    update public.meal_dishes d set left_out = null, added = null
    from public.meals m
    where m.id = d.meal_id and m.household_id = p_household and m.date >= private.today_ist() and not private.meal_locked(m)
      and d.dish_id is not distinct from p_dish_id and d.home_dish_id is not distinct from p_home_dish_id
      and (p_meal is null or d.meal_id = p_meal or d.left_out is null);
    -- A changed menu is a change: the cook is told, and an old check no longer counts.
    update public.meals m set picked_at = now(), picked_by = private.my_member_id(p_household)
    where m.household_id = p_household and m.date >= private.today_ist() and not private.meal_locked(m)
      and exists (select 1 from public.meal_dishes d where d.meal_id = m.id
                  and d.dish_id is not distinct from p_dish_id and d.home_dish_id is not distinct from p_home_dish_id and d.left_out is null);
  else
    update public.meal_dishes set left_out = v_left, added = v_added where meal_id = p_meal and position = p_position;
    update public.meals set picked_at = now(), picked_by = private.my_member_id(p_household) where id = p_meal;
  end if;
end;
$$;

-- ---------- 2. After the meal ----------

create table public.dish_feedback (
  meal_id uuid not null references public.meals (id) on delete cascade,
  position int not null,
  member_id uuid not null references public.members (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  dish_key text not null,
  dish_name text not null,
  rating text not null check (rating in ('loved', 'fine', 'not_again')),
  created_at timestamptz not null default now(),
  primary key (meal_id, position, member_id)
);
comment on table public.dish_feedback is 'One tap per person per dish after a meal. The cook sees only the count of "loved", never who said what.';
create index dish_feedback_home on public.dish_feedback (household_id, created_at desc);
alter table public.dish_feedback enable row level security;
revoke all on public.dish_feedback from anon;
create policy "members read their feedback" on public.dish_feedback
  for select to authenticated using (private.is_member(household_id));

-- p_rating null takes the tap back.
create or replace function public.rate_dish(p_meal uuid, p_position int, p_rating text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_meal public.meals;
  v_dish public.meal_dishes;
  v_me uuid;
begin
  select * into v_meal from public.meals where id = p_meal;
  perform private.require_member(v_meal.household_id);
  v_me := private.my_member_id(v_meal.household_id);
  if v_meal.cooked_at is null then
    raise exception 'You can say how it was once it''s cooked' using errcode = 'check_violation';
  end if;
  select * into v_dish from public.meal_dishes where meal_id = p_meal and position = p_position;
  if v_dish.meal_id is null then raise exception 'Unknown dish' using errcode = 'check_violation'; end if;
  if p_rating is null then
    delete from public.dish_feedback where meal_id = p_meal and position = p_position and member_id = v_me;
    return;
  end if;
  if p_rating not in ('loved', 'fine', 'not_again') then
    raise exception 'Unknown rating' using errcode = 'check_violation';
  end if;
  insert into public.dish_feedback (meal_id, position, member_id, household_id, dish_key, dish_name, rating)
  values (p_meal, p_position, v_me, v_meal.household_id,
          case when v_dish.dish_id is not null then 'd:' || v_dish.dish_id else 'h:' || v_dish.home_dish_id::text end, v_dish.name, p_rating)
  on conflict (meal_id, position, member_id) do update set rating = excluded.rating, created_at = now();
end;
$$;

-- ---------- 3. The Table ----------

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  dish_id text references public.dishes (id),
  home_dish_id uuid references public.home_dishes (id) on delete cascade,
  name text not null,
  suggested_by uuid references public.members (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'added', 'dropped')),
  decided_by uuid references public.members (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((dish_id is null) <> (home_dish_id is null))
);
comment on table public.suggestions is 'A dish someone at home suggests for a meal. Anyone can add it to the plan; others comment.';
create index suggestions_home on public.suggestions (household_id, date);
alter table public.suggestions enable row level security;
revoke all on public.suggestions from anon;
create policy "members read their suggestions" on public.suggestions
  for select to authenticated using (private.is_member(household_id));

create table public.suggestion_comments (
  id uuid primary key default gen_random_uuid(),
  suggestion_id uuid not null references public.suggestions (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid references public.members (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 200),
  created_at timestamptz not null default now()
);
create index suggestion_comments_suggestion on public.suggestion_comments (suggestion_id, created_at);
alter table public.suggestion_comments enable row level security;
revoke all on public.suggestion_comments from anon;
create policy "members read their comments" on public.suggestion_comments
  for select to authenticated using (private.is_member(household_id));

create table public.week_approvals (
  household_id uuid not null references public.households (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1), -- a Monday
  approved_by uuid references public.members (id) on delete set null,
  approved_at timestamptz not null default now(),
  primary key (household_id, week_start)
);
comment on table public.week_approvals is 'Anyone at home said the week looks good.';
alter table public.week_approvals enable row level security;
revoke all on public.week_approvals from anon;
create policy "members read their approvals" on public.week_approvals
  for select to authenticated using (private.is_member(household_id));

-- Out tonight, a guest, or late (keep my food). These change how many eat, and the cook is told.
create table public.meal_notes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  kind text not null check (kind in ('out', 'guest', 'late')),
  count int not null default 1 check (count between 1 and 10),
  member_id uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index meal_notes_one_each on public.meal_notes (household_id, date, meal, kind, member_id);
alter table public.meal_notes enable row level security;
revoke all on public.meal_notes from anon;
create policy "members read their notes" on public.meal_notes
  for select to authenticated using (private.is_member(household_id));

-- How many eat this meal: the home's usual number, less who is out, plus guests. Never below 1.
create or replace function private.people_for(p_household uuid, p_date date, p_meal text)
returns int language sql stable security definer set search_path = ''
as $$
  select greatest(1, h.eaters
    - coalesce((select sum(n.count) from public.meal_notes n where n.household_id = h.id and n.date = p_date and n.meal = p_meal and n.kind = 'out'), 0)::int
    + coalesce((select sum(n.count) from public.meal_notes n where n.household_id = h.id and n.date = p_date and n.meal = p_meal and n.kind = 'guest'), 0)::int)
  from public.households h where h.id = p_household;
$$;
revoke execute on function private.people_for(uuid, date, text) from public, anon, authenticated;

create or replace function public.suggest_dish(p_household uuid, p_date date, p_meal text, p_dish jsonb)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_name text;
  v_id uuid;
  v_me uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  if p_date < private.today_ist() then raise exception 'That day has passed' using errcode = 'check_violation'; end if;
  if p_meal not in ('breakfast', 'lunch', 'dinner') then raise exception 'Unknown meal' using errcode = 'check_violation'; end if;
  if nullif(p_dish ->> 'home_dish_id', '') is not null then
    select name into v_name from public.home_dishes where id = (p_dish ->> 'home_dish_id')::uuid and household_id = p_household;
  else
    select name into v_name from public.dishes where id = p_dish ->> 'dish_id';
  end if;
  if v_name is null then raise exception 'Unknown dish' using errcode = 'check_violation'; end if;
  insert into public.suggestions (household_id, date, meal, dish_id, home_dish_id, name, suggested_by)
  values (p_household, p_date, p_meal, case when nullif(p_dish ->> 'home_dish_id', '') is null then p_dish ->> 'dish_id' end,
          nullif(p_dish ->> 'home_dish_id', '')::uuid, v_name, v_me)
  returning id into v_id;
  perform private.add_event(p_household, 'suggestion', private.member_name(v_me) || ' suggested ' || v_name, null);
  return v_id;
end;
$$;

create or replace function public.comment_suggestion(p_suggestion uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_home uuid := (select household_id from public.suggestions where id = p_suggestion);
begin
  perform private.require_member(v_home);
  if length(trim(coalesce(p_body, ''))) not between 1 and 200 then
    raise exception 'Keep it to a line or two' using errcode = 'check_violation';
  end if;
  insert into public.suggestion_comments (suggestion_id, household_id, member_id, body)
  values (p_suggestion, v_home, private.my_member_id(v_home), trim(p_body));
end;
$$;

-- Anyone at home can put a suggestion into the plan. It joins the meal's dishes.
create or replace function public.add_suggestion_to_plan(p_suggestion uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_s public.suggestions;
  v_meal public.meals;
  v_me uuid;
begin
  select * into v_s from public.suggestions where id = p_suggestion;
  perform private.require_member(v_s.household_id);
  v_me := private.my_member_id(v_s.household_id);
  if v_s.status <> 'open' then raise exception 'This suggestion is already decided' using errcode = 'check_violation'; end if;
  if v_s.date < private.today_ist() then raise exception 'That day has passed' using errcode = 'check_violation'; end if;
  insert into public.meals (household_id, date, meal) values (v_s.household_id, v_s.date, v_s.meal)
  on conflict (household_id, date, meal) do update set updated_at = now()
  returning * into v_meal;
  if private.meal_locked(v_meal) then
    raise exception '% has already started cooking. This meal can''t be changed now', private.cook_name(v_s.household_id) using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.meal_dishes d where d.meal_id = v_meal.id
                 and d.dish_id is not distinct from v_s.dish_id and d.home_dish_id is not distinct from v_s.home_dish_id) then
    insert into public.meal_dishes (meal_id, position, dish_id, home_dish_id, name)
    values (v_meal.id, coalesce((select max(position) + 1 from public.meal_dishes where meal_id = v_meal.id), 0), v_s.dish_id, v_s.home_dish_id, v_s.name);
  end if;
  update public.meals set picked_at = now(), picked_by = v_me, no_cooking = null where id = v_meal.id;
  update public.suggestions set status = 'added', decided_by = v_me, decided_at = now() where id = p_suggestion;
end;
$$;

-- The person who suggested it, or an admin, can take it off the Table.
create or replace function public.drop_suggestion(p_suggestion uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_s public.suggestions;
begin
  select * into v_s from public.suggestions where id = p_suggestion;
  perform private.require_member(v_s.household_id);
  if v_s.suggested_by is distinct from private.my_member_id(v_s.household_id) and not private.is_admin(v_s.household_id) then
    raise exception 'Only the person who suggested it can take it back' using errcode = 'insufficient_privilege';
  end if;
  update public.suggestions set status = 'dropped', decided_by = private.my_member_id(v_s.household_id), decided_at = now()
  where id = p_suggestion and status = 'open';
end;
$$;

-- Anyone can approve a week (a Monday). p_on false takes it back.
create or replace function public.approve_week(p_household uuid, p_week_start date, p_on boolean default true)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare v_me uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'A week starts on a Monday' using errcode = 'check_violation';
  end if;
  if p_on then
    insert into public.week_approvals (household_id, week_start, approved_by) values (p_household, p_week_start, v_me)
    on conflict (household_id, week_start) do nothing;
    perform private.add_event(p_household, 'week_approved',
      private.member_name(v_me) || ' approved the week of ' || trim(to_char(p_week_start, 'FMDD Mon')), null,
      'week:' || p_week_start::text);
  else
    delete from public.week_approvals where household_id = p_household and week_start = p_week_start;
    delete from public.home_events where household_id = p_household and dedupe_key = 'week:' || p_week_start::text;
  end if;
end;
$$;

-- Out tonight, a guest, or late. p_count 0 removes your note.
create or replace function public.set_meal_note(p_household uuid, p_date date, p_meal text, p_kind text, p_count int default 1)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_me uuid;
  v_meal public.meals;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  if p_kind not in ('out', 'guest', 'late') or p_meal not in ('breakfast', 'lunch', 'dinner') then
    raise exception 'Unknown note' using errcode = 'check_violation';
  end if;
  if p_date < private.today_ist() then raise exception 'That day has passed' using errcode = 'check_violation'; end if;
  select * into v_meal from public.meals where household_id = p_household and date = p_date and meal = p_meal;
  if v_meal.id is not null and v_meal.started_at is not null and p_kind <> 'late' then
    raise exception '% has already started cooking', private.cook_name(p_household) using errcode = 'check_violation';
  end if;
  if coalesce(p_count, 0) <= 0 then
    delete from public.meal_notes where household_id = p_household and date = p_date and meal = p_meal and kind = p_kind and member_id = v_me;
  else
    insert into public.meal_notes (household_id, date, meal, kind, count, member_id)
    values (p_household, p_date, p_meal, p_kind, case when p_kind = 'guest' then least(p_count, 10) else 1 end, v_me)
    on conflict (household_id, date, meal, kind, member_id) do update set count = excluded.count, created_at = now();
  end if;
end;
$$;

-- ---------- 4. Thank-yous ----------

create table public.cook_thanks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  cook_id uuid not null references public.cooks (id) on delete cascade,
  member_id uuid references public.members (id) on delete set null,
  day date not null default private.today_ist(),
  created_at timestamptz not null default now()
);
create unique index cook_thanks_once_a_day on public.cook_thanks (household_id, cook_id, member_id, day);
alter table public.cook_thanks enable row level security;
revoke all on public.cook_thanks from anon;
create policy "members read their thanks" on public.cook_thanks
  for select to authenticated using (private.is_member(household_id));

-- Once a day per person. She sees the count in her Hisaab; Sorted never messages her for it.
create or replace function public.thank_cook(p_household uuid)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link public.links;
  v_n int;
begin
  perform private.require_member(p_household);
  select * into v_link from public.links where household_id = p_household and status = 'active';
  if v_link.id is null then raise exception 'Add your cook first' using errcode = 'check_violation'; end if;
  insert into public.cook_thanks (household_id, cook_id, member_id) values (p_household, v_link.cook_id, private.my_member_id(p_household))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

-- What the cook sees of a home's feedback this month: counts only, and only the kind part.
create or replace function private.kind_words(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'thanks', (select count(*) from public.cook_thanks t
               where t.household_id = l.household_id and t.cook_id = l.cook_id and t.day >= date_trunc('month', private.today_ist())::date),
    'loved', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.dish_name, 'name_hi', x.name_hi, 'count', x.n) order by x.n desc, x.dish_name)
      from (select f.dish_name, (select d.name_hi from public.dishes d where 'd:' || d.id = f.dish_key) as name_hi, count(*) as n
            from public.dish_feedback f join public.meals m on m.id = f.meal_id
            where f.household_id = l.household_id and f.rating = 'loved' and m.date >= date_trunc('month', private.today_ist())::date
              and m.date >= (l.created_at at time zone 'Asia/Kolkata')::date
            group by f.dish_name, f.dish_key order by count(*) desc, f.dish_name limit 3) x), '[]')
  )
  from public.links l where l.id = p_link;
$$;
revoke execute on function private.kind_words(uuid) from public, anon, authenticated;

-- ---------- What each side reads ----------

-- One home as its cook sees it, now with how many eat each meal, what to leave out, and kind words.
create or replace function private.cook_home_facts(p_link uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'household', jsonb_build_object('id', h.id, 'name', h.name, 'eaters', h.eaters),
    'cook', jsonb_build_object('id', l.cook_id, 'name', l.cook_name, 'consent_at', l.consent_at),
    'schedule', jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                  'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals)),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'people', private.people_for(h.id, m.date, m.meal),
        'keep_food', coalesce((select sum(n.count) from public.meal_notes n where n.household_id = h.id and n.date = m.date and n.meal = m.meal and n.kind = 'late'), 0),
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'name_hi', (select x.name_hi from public.dishes x where x.id = d.dish_id), 'made', d.made,
                                'ingredients', dm -> 'ingredients', 'left_out', dm -> 'left_out') order by d.position)
                            from public.meal_dishes d,
                                 lateral (select private.dish_for_meal(h.id, d.dish_id, d.home_dish_id, d.left_out, d.added) as dm) z
                            where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', null,
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at,
        'supplies', coalesce((select jsonb_agg(jsonb_build_object('item_id', s.item_id, 'name', s.name, 'status', s.status, 'bought', s.bought_at is not null) order by s.created_at, s.name)
                              from public.shopping_items s
                              where s.household_id = h.id and s.removed_at is null and s.for_date = m.date and m.meal = any (s.for_meals)), '[]')
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = h.id and m.date between private.today_ist() - 1 and private.today_ist() + 10), '[]'),
    'pay', private.pay_facts(l.id),
    'kind_words', private.kind_words(l.id)
  )
  from public.links l join public.households h on h.id = l.household_id
  where l.id = p_link;
$$;
revoke execute on function private.cook_home_facts(uuid) from public, anon, authenticated;

create or replace function public.home_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.today_ist();
  v_me uuid;
begin
  perform private.require_member(p_household);
  v_me := private.my_member_id(p_household);
  return jsonb_build_object(
    'now', now(),
    'household', (select jsonb_build_object('id', h.id, 'name', h.name, 'house_code', h.house_code, 'eaters', h.eaters, 'setup_step', h.setup_step)
                  from public.households h where h.id = p_household),
    'cook', (select jsonb_build_object('id', c.id, 'name', l.cook_name, 'phone', c.phone, 'consent_at', l.consent_at,
                      'uses_app', cardinality(c.auth_user_ids) > 0)
             from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    'schedule', (select jsonb_build_object('arrives_at', to_char(l.arrives_at, 'HH24:MI'), 'days_off', to_jsonb(l.days_off),
                          'leave_dates', to_jsonb(l.leave_dates::text[]), 'meals', to_jsonb(l.meals))
                 from public.links l where l.household_id = p_household and l.status = 'active'),
    'meals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'date', m.date, 'meal', m.meal, 'no_cooking', m.no_cooking,
        'people', private.people_for(p_household, m.date, m.meal),
        'keep_food', coalesce((select sum(n.count) from public.meal_notes n where n.household_id = p_household and n.date = m.date and n.meal = m.meal and n.kind = 'late'), 0),
        'dishes', coalesce((select jsonb_agg(jsonb_build_object('position', d.position, 'dish_id', d.dish_id, 'home_dish_id', d.home_dish_id,
                                'name', d.name, 'made', d.made, 'ingredients', dm -> 'ingredients', 'left_out', dm -> 'left_out',
                                'base', private.dish_ingredients(d.dish_id, d.home_dish_id),
                                'changed', dm -> 'changed', 'this_meal_only', dm -> 'this_meal_only') order by d.position)
                            from public.meal_dishes d,
                                 lateral (select private.dish_for_meal(p_household, d.dish_id, d.home_dish_id, d.left_out, d.added) as dm) z
                            where d.meal_id = m.id), '[]'),
        'picked_at', m.picked_at, 'picked_by', private.member_name(m.picked_by),
        'checked_at', m.checked_at, 'checked_by', m.checked_by, 'check_sent_at', m.check_sent_at,
        'with_cook_at', m.with_cook_at, 'menu_sent_at', m.menu_sent_at, 'started_at', m.started_at, 'cooked_at', m.cooked_at
      ) order by m.date, m.meal)
      from public.meals m
      where m.household_id = p_household and m.date between v_today - 1 and v_today + 10), '[]'),
    'list', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'status', s.status, 'for_date', s.for_date,
               'for_meals', to_jsonb(s.for_meals), 'needed_by', s.needed_by, 'source', s.source, 'added_by', s.added_by,
               'created_at', s.created_at, 'bought_at', s.bought_at, 'bought_by', private.member_name(s.bought_by))
             order by s.needed_by nulls last, s.created_at)
      from public.shopping_items s
      where s.household_id = p_household and s.removed_at is null and (s.bought_at is null or s.bought_at > now() - interval '3 days')), '[]'),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'body', e.body, 'created_at', e.created_at) order by e.created_at desc)
      from (select * from public.home_events where household_id = p_household order by created_at desc limit 30) e), '[]'),
    'last_cook_message_at', (select max(created_at) from public.messages where household_id = p_household and direction = 'in'),
    'pay', (select private.pay_facts(l.id) || jsonb_build_object('upi_id', case when l.consent_at is not null then c.upi_id end)
            from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = p_household and l.status = 'active'),
    -- The family's side, part 2.
    'me', (select jsonb_build_object('id', m.id, 'username', m.username, 'role', m.role) from public.members m where m.id = v_me),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'date', n.date, 'meal', n.meal, 'kind', n.kind, 'count', n.count,
               'member_id', n.member_id, 'by', private.member_name(n.member_id)) order by n.date, n.meal, n.created_at)
      from public.meal_notes n where n.household_id = p_household and n.date between v_today and v_today + 10), '[]'),
    'feedback', coalesce((
      select jsonb_agg(jsonb_build_object('meal_id', f.meal_id, 'position', f.position, 'member_id', f.member_id,
               'by', private.member_name(f.member_id), 'rating', f.rating) order by f.created_at)
      from public.dish_feedback f join public.meals m on m.id = f.meal_id
      where f.household_id = p_household and m.date >= v_today - 7), '[]'),
    -- Dishes someone here said "not again" to, so picking can show it.
    'not_again', coalesce((
      select jsonb_agg(distinct f.dish_key) from public.dish_feedback f
      where f.household_id = p_household and f.rating = 'not_again' and f.created_at > now() - interval '60 days'), '[]'),
    'dish_changes', coalesce((
      select jsonb_agg(jsonb_build_object('dish_key', c.dish_key, 'left_out', to_jsonb(c.left_out), 'added', c.added))
      from public.dish_changes c where c.household_id = p_household), '[]'),
    'suggestions', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.date, 'meal', s.meal, 'dish_id', s.dish_id, 'home_dish_id', s.home_dish_id,
               'name', s.name, 'by', private.member_name(s.suggested_by), 'by_id', s.suggested_by, 'status', s.status,
               'decided_by', private.member_name(s.decided_by), 'created_at', s.created_at,
               'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'by', private.member_name(c.member_id), 'body', c.body, 'created_at', c.created_at) order by c.created_at)
                                     from public.suggestion_comments c where c.suggestion_id = s.id), '[]'))
             order by s.date, s.created_at)
      from public.suggestions s
      where s.household_id = p_household and s.status <> 'dropped' and s.date >= v_today
        and (s.status = 'open' or s.decided_at > now() - interval '2 days')), '[]'),
    'approvals', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', a.week_start, 'by', private.member_name(a.approved_by), 'at', a.approved_at) order by a.week_start)
      from public.week_approvals a where a.household_id = p_household and a.week_start >= v_today - 7), '[]'),
    'thanks', (select jsonb_build_object(
                 'this_month', count(*) filter (where t.day >= date_trunc('month', v_today)::date),
                 'mine_today', bool_or(t.member_id = v_me and t.day = v_today))
               from public.cook_thanks t where t.household_id = p_household)
  );
end;
$$;

-- Signed-out visitors can call none of these; signed-in people pass the checks inside.
revoke execute on function public.save_dish_change(uuid, uuid, int, text, uuid, text[], jsonb, boolean), public.rate_dish(uuid, int, text),
  public.suggest_dish(uuid, date, text, jsonb), public.comment_suggestion(uuid, text), public.add_suggestion_to_plan(uuid),
  public.drop_suggestion(uuid), public.approve_week(uuid, date, boolean), public.set_meal_note(uuid, date, text, text, int),
  public.thank_cook(uuid)
  from public, anon;
grant execute on function public.save_dish_change(uuid, uuid, int, text, uuid, text[], jsonb, boolean), public.rate_dish(uuid, int, text),
  public.suggest_dish(uuid, date, text, jsonb), public.comment_suggestion(uuid, text), public.add_suggestion_to_plan(uuid),
  public.drop_suggestion(uuid), public.approve_week(uuid, date, boolean), public.set_meal_note(uuid, date, text, text, int),
  public.thank_cook(uuid)
  to authenticated, service_role;

-- The apps only read these tables; every write goes through the functions above.
revoke insert, update, delete, truncate on public.dish_changes, public.dish_feedback, public.suggestions, public.suggestion_comments,
  public.week_approvals, public.meal_notes, public.cook_thanks from authenticated;
