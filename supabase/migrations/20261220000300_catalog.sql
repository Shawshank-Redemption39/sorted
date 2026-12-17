-- Sorted: catalog. Shared reference data every home reads: items, dishes,
-- recipes and their ingredients. Sorted's starter catalog is loaded from
-- catalog/*.yaml by scripts/build-seed.ts.

create table public.items (
  id text primary key check (id ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  names text[] not null default '{}',           -- every other name: Hindi (both scripts), regional
  tracked_as text not null check (tracked_as in ('count', 'level')),
  unit text not null,
  shelf text not null check (shelf in ('vegetables', 'fruits', 'dairy', 'grains', 'dals', 'masalas', 'oils', 'packaged', 'meat_fish', 'bakery')),
  freshness text not null check (freshness in ('fast', 'week', 'long')),
  shelf_life_days int check (shelf_life_days is null or shelf_life_days > 0),
  daily_use numeric check (daily_use is null or daily_use > 0),
  typical_price_inr numeric check (typical_price_inr is null or typical_price_inr >= 0),
  price_per text,
  diet text not null default 'veg' check (diet in ('veg', 'egg', 'nonveg')),
  root_veg boolean not null default false,
  onion_garlic boolean not null default false,
  assumed_present boolean not null default false,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);
comment on table public.items is 'Everything a kitchen can hold, with all its names.';
create index items_names on public.items using gin (names);

create table public.dishes (
  id text primary key check (id ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  name_hi text,
  cuisine text not null check (cuisine in ('north_indian', 'south_indian', 'gujarati', 'maharashtrian', 'bengali', 'basics')),
  meals text[] not null check (meals <@ array['breakfast', 'lunch', 'dinner'] and cardinality(meals) > 0),
  tags text[] not null default '{}',
  video_search text not null,
  created_at timestamptz not null default now()
);
comment on table public.dishes is 'The dish as an idea, such as dal tadka. A dish can have several recipes.';

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  catalog_key text unique,                       -- set for Sorted's own recipes, e.g. dal_tadka.jain
  dish_id text not null references public.dishes (id),
  label text,                                     -- "Jain version", "Rekha's way"
  author_kind text not null check (author_kind in ('sorted', 'family', 'cook')),
  author_household_id uuid references public.households (id) on delete cascade,
  author_cook_id uuid references public.cooks (id) on delete set null,
  owner_household_id uuid references public.households (id) on delete cascade, -- the home a private recipe belongs to
  visibility text not null default 'private' check (visibility in ('private', 'shared')),
  review text not null default 'not_submitted' check (review in ('not_submitted', 'pending', 'approved', 'rejected')),
  -- worked out from the ingredients by the catalog engine; never typed by hand
  diet text not null check (diet in ('veg', 'egg', 'nonveg')),
  jain_safe boolean not null,
  has_onion_garlic boolean not null,
  contains text[] not null default '{}',
  steps text,                                     -- optional written method
  created_at timestamptz not null default now(),
  check (author_kind <> 'sorted' or catalog_key is not null),
  check (author_kind <> 'family' or author_household_id is not null),
  check (author_kind <> 'cook' or author_cook_id is not null),
  check (author_kind = 'sorted' or owner_household_id is not null),
  -- other homes only ever see a shared recipe once it has been reviewed
  check (visibility = 'private' or review in ('pending', 'approved', 'rejected'))
);
comment on table public.recipes is 'One version of a dish. Every recipe has an author: Sorted, a family or a cook. Private unless shared.';
create index recipes_dish on public.recipes (dish_id);
create index recipes_owner on public.recipes (owner_household_id) where owner_household_id is not null;

create table public.recipe_ingredients (
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  item_id text not null references public.items (id),
  role text not null check (role in ('main', 'garnish', 'masala')),
  amount_kind text not null check (amount_kind in ('little', 'lot', 'count')),
  amount_count numeric check (amount_count is null or amount_count > 0),
  primary key (recipe_id, item_id),
  check ((amount_kind = 'count') = (amount_count is not null))
);
comment on table public.recipe_ingredients is 'What each recipe uses, for 4 people.';
create index recipe_ingredients_item on public.recipe_ingredients (item_id);
