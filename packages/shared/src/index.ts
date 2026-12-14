// Data shapes shared by the web app, the backend functions and the engines.
// They mirror the database tables in supabase/migrations. Plain types only:
// no runtime code, so this file works the same in Node, Deno and the browser.

export type Uuid = string;
export type IsoDate = string; // "2026-12-14"
export type IsoDateTime = string; // "2026-12-14T10:42:00+05:30"

// ---------- People ----------

export type HouseholdStatus = "active" | "paused" | "deleted";

export interface Household {
  id: Uuid;
  name: string;
  house_code: string;
  default_eaters: number;
  cutoff_mode: "same_day" | "night_before";
  lunch_cutoff: string; // "09:00"
  dinner_cutoff: string; // "17:00"
  night_cutoff: string; // "22:00"
  nonveg_off_days: ("mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun")[];
  usual_dishes: string[];
  setup_step: number;
  cuisines: Cuisine[];
  avoid: Avoid[];
  avoid_items: string[]; // item ids, for allergies and dislikes
  week_budget_inr: number | null;
  status: HouseholdStatus;
  paused_until: IsoDate | null;
  updated_at: IsoDateTime;
}

export type MemberRole = "admin" | "member";
export type MemberStatus = "waiting" | "active" | "removed";

export interface Member {
  id: Uuid;
  household_id: Uuid;
  username: string;
  role: MemberRole;
  status: MemberStatus;
  notifications: boolean;
  consent_at: IsoDateTime | null;
  consent_version: string | null;
}

export interface Cook {
  id: Uuid;
  name: string;
  phone: string;
  language: "hi" | "en";
  consent_at: IsoDateTime | null;
  consent_version: string | null;
}

export type LinkStatus = "invited" | "waiting" | "active" | "paused" | "removed";
export type Meal = "breakfast" | "lunch" | "dinner";

export interface CookLink {
  id: Uuid;
  household_id: Uuid;
  cook_id: Uuid;
  status: LinkStatus;
  meals: Meal[];
  slot_start: string | null; // "10:00"
  slot_end: string | null;
  can_edit_stock: boolean;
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

// ---------- Kitchen ----------

export type Level = "plenty" | "some" | "running_out" | "out";

export interface StockRow {
  household_id: Uuid;
  item_id: string;
  count: number | null; // for count items
  gauge: number | null; // 0..100, for level items; hidden from the family
  bought_on: IsoDate | null;
  daily_use: number | null; // overrides the item's usual daily use for this home
  last_confirmed_at: IsoDateTime | null;
  last_confirmed_by: string | null;
}

export type StockReason =
  | "setup"
  | "cooked"
  | "bought"
  | "cook_said"
  | "family_edit"
  | "daily_use"
  | "weekly_check"
  | "undo"
  | "spoiled";

export interface StockChange {
  id: Uuid;
  household_id: Uuid;
  item_id: string;
  delta_count: number | null;
  delta_gauge: number | null;
  set_count: number | null;
  set_gauge: number | null;
  reason: StockReason;
  note: string | null;
  by_member: Uuid | null;
  by_cook: Uuid | null;
  link_id: Uuid | null;
  undo_of: Uuid | null;
  created_at: IsoDateTime;
}
