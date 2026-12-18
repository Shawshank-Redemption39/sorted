// Data shapes shared by the web app, the WhatsApp bot and the engines.
// They mirror the database in supabase/migrations. Plain types only: no runtime
// code, so this file works the same in Node, Deno and the browser.

export type Uuid = string;
export type IsoDate = string; // "2026-12-16", always India's calendar day
export type IsoDateTime = string; // "2026-12-16T10:42:00+05:30"
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type Meal = "breakfast" | "lunch" | "dinner";

// ---------- People ----------

export interface Household {
  id: Uuid;
  name: string; // "Sharma ghar"
  house_code: string; // family members join with it
  eaters: number;
  setup_step: number; // 1 who eats, 2 the cook, 3 done
}

export type MemberRole = "admin" | "member";
export type MemberStatus = "waiting" | "active" | "removed";

export interface Member {
  id: Uuid;
  household_id: Uuid;
  username: string;
  role: MemberRole;
  status: MemberStatus;
  tour_seen_at: IsoDateTime | null;
  events_seen_at: IsoDateTime | null;
}

/** The cook, and when she comes. One cook per home in the pilot. */
export interface CookInfo {
  id: Uuid;
  name: string;
  phone: string | null; // E.164, "+919812345678"; null until the family adds it
  consent_at: IsoDateTime | null;
}

export interface CookSchedule {
  arrives_at: string; // "10:30", India time
  days_off: Weekday[];
  leave_dates: IsoDate[]; // days she said she will not come
  meals: Meal[]; // meals she cooks
}

// ---------- Meals ----------

export interface Ingredient {
  item_id: string | null; // null for something typed by the family that is not in the catalog
  name: string; // English, for the family: "Paneer"
  names: string[]; // other names, to pick the cook's word: "paneer", "tamatar"
}

export interface DishInMeal {
  position: number;
  dish_id: string | null; // Sorted's catalog dish
  home_dish_id: Uuid | null; // a dish this family added
  name: string;
  ingredients: Ingredient[]; // main ingredients only: never salt, oil or everyday masalas
}

export type NoCooking = "eating_out" | "away" | "cook_leave" | "family_cooks";

export interface MealRow {
  id: Uuid;
  date: IsoDate;
  meal: Meal;
  no_cooking: NoCooking | null;
  dishes: DishInMeal[];
  picked_at: IsoDateTime | null; // last time the dishes changed
  picked_by: string | null; // username
  checked_at: IsoDateTime | null;
  checked_by: "cook" | "family" | null;
  check_sent_at: IsoDateTime | null; // the cook was sent these ingredients to check
  with_cook_at: IsoDateTime | null; // she fetched it as today's menu
  menu_sent_at: IsoDateTime | null; // last menu (or change) she was sent
  started_at: IsoDateTime | null; // she tapped Shuru
  cooked_at: IsoDateTime | null; // she tapped Ho gaya
}

// ---------- Shopping list ----------

export interface ListRow {
  id: Uuid;
  item_id: string | null;
  name: string;
  status: "out" | "low";
  for_date: IsoDate | null;
  for_meals: Meal[];
  needed_by: IsoDateTime | null;
  source: "cook" | "family";
  added_by: string | null;
  created_at: IsoDateTime;
  bought_at: IsoDateTime | null;
  bought_by: string | null;
}

export interface HomeEvent {
  id: Uuid;
  kind: string;
  title: string;
  body: string | null;
  created_at: IsoDateTime;
}

/** Everything about one home in one read: what home_facts() returns. */
export interface HomeFacts {
  now: IsoDateTime;
  household: Household;
  cook: CookInfo | null;
  schedule: CookSchedule | null;
  meals: MealRow[]; // yesterday to 10 days ahead
  list: ListRow[]; // open items, and items bought in the last 3 days
  events: HomeEvent[]; // the latest 30
  last_cook_message_at: IsoDateTime | null; // her latest message about this home
}

/** Something that has to be bought, as the cook or family said it. */
export interface Missing {
  item_id: string | null;
  name: string;
  status: "out" | "low";
}

// ---------- Catalog ----------

export type Cuisine =
  | "north_indian"
  | "south_indian"
  | "gujarati"
  | "maharashtrian"
  | "bengali"
  | "basics";

export type Avoid =
  | "vegetarian" // no meat, fish
  | "eggetarian_ok" // marker only: vegetarian but eggs allowed
  | "no_egg"
  | "jain"
  | "no_onion_garlic"
  | "no_beef"
  | "no_pork"
  | "gluten_free"
  | "dairy_free"
  | "nut_free";

export type TrackedAs = "count" | "level";
export type FreshnessGroup = "fast" | "week" | "long";
export type Shelf =
  | "vegetables"
  | "fruits"
  | "dairy"
  | "grains"
  | "dals"
  | "masalas"
  | "oils"
  | "packaged"
  | "meat_fish"
  | "bakery";

export interface Item {
  id: string; // slug, e.g. "tomato"
  name: string;
  names: string[]; // every other name: Hindi (both scripts), regional, spellings
  tracked_as: TrackedAs;
  unit: string; // what one count means, or how it is bought: "pcs", "packet", "kg"
  shelf: Shelf;
  freshness: FreshnessGroup;
  daily_use: number | null; // counts per day for daily items (milk, bread)
  typical_price_inr: number | null;
  price_per: string | null; // "kg", "500 g", "packet", "dozen"
  diet: "veg" | "egg" | "nonveg";
  root_veg: boolean; // not Jain-safe
  onion_garlic: boolean; // onion, garlic, and things made of them
  assumed_present: boolean; // basic masalas: assumed in stock unless marked out
}

export type IngredientRole = "main" | "garnish" | "masala";
export type Amount = "little" | "lot" | number; // little/lot for level items, a number for count items

export interface RecipeIngredient {
  item: string;
  role: IngredientRole;
  amount: Amount;
}

export interface Dish {
  id: string;
  name: string;
  name_hi: string | null;
  cuisine: Cuisine;
  meals: Meal[];
  tags: string[]; // light, regular, heavy, quick, festive, one_pot, kids
  video_search: string;
}

export type RecipeAuthorKind = "sorted" | "family" | "cook";
export type RecipeVisibility = "private" | "shared";
export type RecipeReview = "not_submitted" | "pending" | "approved" | "rejected";

export interface Recipe {
  id: Uuid | string;
  dish_id: string;
  author_kind: RecipeAuthorKind;
  visibility: RecipeVisibility;
  review: RecipeReview;
  ingredients: RecipeIngredient[];
  // Diet flags, worked out from the ingredients by the catalog engine.
  diet: "veg" | "egg" | "nonveg";
  jain_safe: boolean;
  has_onion_garlic: boolean;
}
