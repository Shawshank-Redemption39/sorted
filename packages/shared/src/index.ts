// Data shapes shared by the web app, the WhatsApp bot and the engines.
// They mirror the database in supabase/migrations. Plain types only: no runtime
// code, so this file works the same in Node, Deno and the browser.

export type Uuid = string;
export type IsoDate = string; // "2026-12-16", always India's calendar day
export type IsoDateTime = string; // "2026-12-16T10:42:00+05:30"
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type Meal = "breakfast" | "lunch" | "dinner";

// ---------- People ----------

export type HomeDiet = "veg" | "jain" | "egg" | "nonveg";

export interface Household {
  id: Uuid;
  name: string; // "Sharma ghar"
  house_code: string; // family members join with it
  eaters: number;
  setup_step: number; // 1 who eats, 2 the cook, 3 done
  created_at?: IsoDateTime; // when the home was made; its first plan is the two cooking days after
  diet?: HomeDiet; // how the home eats; Sorted only suggests dishes that fit
  no_onion_garlic?: boolean;
  regulars?: string[]; // catalog dish ids the cook makes often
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

/** What a home said about its cook. null: not said, and the app says "they". */
export type CookGender = "female" | "male" | null;

/** The cook, and when they come. One cook per home in the pilot. */
export interface CookInfo {
  id: Uuid;
  name: string;
  phone: string | null; // E.164, "+919812345678"; null until the family adds it
  consent_at: IsoDateTime | null;
  uses_app?: boolean; // signed in to the cook's side of the app
  gender?: CookGender; // set by this home's admin; never shown to the cook
  language?: CookLanguage; // her own language: WhatsApp writes in it (English or Hinglish for now)
}

export interface CookSchedule {
  arrives_at: string; // "10:30", India time: her first visit
  second_arrives_at?: string | null; // "18:30": a cook who comes twice a day, for dinner
  days_off: Weekday[];
  leave_dates: IsoDate[]; // days she said she will not come
  extra_dates?: IsoDate[]; // days the cook comes although that weekday is off
  meals: Meal[]; // meals she cooks
}

// ---------- Meals ----------

export interface Ingredient {
  item_id: string | null; // null for something typed by the family that is not in the catalog
  name: string; // English, for the family: "Paneer"
  names: string[]; // other names, to pick the cook's word: "paneer", "tamatar"
  // For "how much to make" (catalog dishes only; a family's own dish has none of these):
  shelf?: string | null; // "dals", "grains", "vegetables", "dairy"...
  grams4?: number | null; // grams of it in Sorted's recipe for 4 people
  piece_g?: number | null; // grams of one piece (one gobi, one potato)
  counted?: boolean; // bought and used in pieces, not by weight
  role?: "main" | "garnish" | "masala"; // where it goes in Sorted's recipe
}

export interface DishInMeal {
  position: number;
  dish_id: string | null; // Sorted's catalog dish
  home_dish_id: Uuid | null; // a dish this family added
  name: string;
  ingredients: Ingredient[]; // main ingredients only: never salt, oil or everyday masalas
  made?: Made | null; // after cooking, she can say how much she made
  confirmed_at?: IsoDateTime | null; // the cook said yes to this dish by name
  left_out?: Ingredient[]; // the home asked to leave these out: she is told "X nahi"
}

/** The family's view of a dish in a meal: also Sorted's own ingredients, and whether it was changed. */
export interface FamilyDish extends DishInMeal {
  base?: Ingredient[]; // the dish's ingredients before this home's changes
  changed?: boolean;
  this_meal_only?: boolean;
}

/** How much she made of a dish: less than usual, the usual amount, or more. */
export type Made = "less" | "same" | "more";

export type NoCooking = "eating_out" | "away" | "cook_leave" | "family_cooks";

export interface MealRow {
  id: Uuid;
  date: IsoDate;
  meal: Meal;
  no_cooking: NoCooking | null;
  swapped_with?: Uuid | null; // today only: the cook made this (a later day's food), and that meal row took its place
  dishes: DishInMeal[];
  picked_at: IsoDateTime | null; // last time the dishes changed
  picked_by: string | null; // username
  picked_by_id?: Uuid | null; // who approved or picked it; anyone else asks them to change it
  suggested?: boolean; // filled in by Sorted, not yet checked by the home
  approved_by_id?: Uuid | null; // who tapped Approve for its day; picking alone never sets it
  approved_by?: string | null; // their name
  approved_at?: string | null;
  checked_at: IsoDateTime | null;
  checked_by: "cook" | "family" | null;
  check_sent_at: IsoDateTime | null; // the cook was sent these ingredients to check
  with_cook_at: IsoDateTime | null; // she fetched it as today's menu
  menu_sent_at: IsoDateTime | null; // last menu (or change) she was sent
  started_at: IsoDateTime | null; // she tapped Shuru
  cooked_at: IsoDateTime | null; // she tapped Ho gaya
  cooked_by?: string | null; // someone at home said it was cooked (null: the cook said done)
  not_cooked_at?: IsoDateTime | null; // someone at home said it was not cooked
  not_cooked_by?: string | null;
  people?: number; // how many eat: the home's number, less who is out, plus guests
  keep_food?: number; // people coming late: keep their food
  spice?: Spice | null; // how spicy the family asked for; null is as usual
}

export type Spice = "mild" | "medium" | "hot";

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
  waiting?: boolean; // the cook asked for it and the family hasn't said yes yet; not ordered until they do
  in_cart?: boolean; // an open (unpaid) Zepto cart line already covers this row, so it's no longer "to buy"
  ordered?: boolean; // in a Zepto order waiting for payment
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
  pay?: (HomePay & { upi_id: string | null }) | null; // the cook's pay for this home; her UPI ID once she said Haan
  // The family's side, part 2. Optional so older test fixtures still type-check.
  me?: { id: Uuid; username: string; role: MemberRole } | null;
  members?: { id: Uuid; name: string }[]; // everyone in this home who uses the app
  notes?: MealNote[]; // out tonight, guests, late
  away?: { id: Uuid; member_id: Uuid; name: string; from: IsoDate; back: IsoDate }[]; // trips still running or coming: out of every meal from `from`, back on `back`
  feedback?: DishFeedback[]; // the last week's taps after meals
  not_again?: string[]; // dish keys ("d:rajma", "h:<id>") someone said "not again" to lately
  dish_changes?: DishChange[]; // this home's usual way with a dish
  suggestions?: Suggestion[]; // the Table
  approvals?: WeekApproval[];
  change_requests?: ChangeRequest[]; // asks to change food someone else approved
  thanks?: { this_month: number; mine_today: boolean | null } | null;
}

// ---------- What the home spent, and who paid ----------

export type SpendWhat = "groceries" | "vegetables" | "milk" | "gas" | "other" | "cook";

/** One payment: a Zepto order paid through Sorted, the cook's pay, or something a person typed in. */
export interface SpendPayment {
  id: Uuid;
  kind: "zepto" | "cook" | "typed";
  what: SpendWhat;
  note: string | null;
  amount_inr: number;
  paid_by_id: Uuid | null;
  paid_by: string | null;
  paid_on: IsoDate;
  removable: boolean; // typed in, and yours (or you are an admin)
}

/** One month of the home's food money (public.home_spend). Real payments, never an estimate. */
export interface HomeSpend {
  month: IsoDate; // its first day
  total_inr: number;
  by_what: { what: SpendWhat; total_inr: number }[];
  people: { id: Uuid | null; name: string; total_inr: number }[]; // everyone in the home, even at zero
  payments: SpendPayment[]; // newest first
  last_month: { month: IsoDate; total_inr: number };
}

// ---------- The family's side, part 2 ----------

/** Someone asks the member who approved a meal to change it. */
export interface ChangeRequest {
  id: Uuid;
  date: IsoDate;
  meal: Meal;
  names: string[]; // the new dishes
  no_cooking: NoCooking | null;
  asked_by: string | null;
  asked_by_id: Uuid | null;
  ask_to: string | null;
  ask_to_id: Uuid | null;
  status: "open" | "allowed" | "kept" | "dropped";
  decided_at: IsoDateTime | null;
  created_at: IsoDateTime;
}

export type NoteKind = "out" | "guest" | "late";

export interface MealNote {
  id: Uuid;
  date: IsoDate;
  meal: Meal;
  kind: NoteKind;
  count: number;
  member_id: Uuid | null;
  by: string | null;
}

export type Rating = "loved" | "fine" | "not_again";

export interface DishFeedback {
  meal_id: Uuid;
  position: number;
  member_id: Uuid;
  by: string | null;
  rating: Rating;
}

export interface DishChange {
  dish_key: string;
  left_out: string[];
  added: { item_id: string | null; name: string }[];
}

export interface SuggestionComment {
  id: Uuid;
  by: string | null;
  body: string;
  created_at: IsoDateTime;
}

export interface Suggestion {
  id: Uuid;
  date: IsoDate;
  meal: Meal;
  dish_id: string | null;
  home_dish_id: Uuid | null;
  name: string;
  by: string | null;
  by_id: Uuid | null;
  status: "open" | "added" | "dropped";
  decided_by: string | null;
  created_at: IsoDateTime;
  comments: SuggestionComment[];
}

export interface WeekApproval {
  week_start: IsoDate; // a Monday
  by: string | null;
  at: IsoDateTime;
}

// ---------- The cook's pay (Hisaab) ----------

export interface PayMonth {
  month: IsoDate; // the month worked, as its first day: "2026-12-01"
  days_worked: number; // days she started or finished cooking in this home
  leave_days: number;
  amount_inr: number | null; // what was paid, or the monthly amount if not paid yet
  method: "upi" | "cash" | null;
  paid_at: IsoDateTime | null; // the family tapped "Mark as paid"
  received_at: IsoDateTime | null; // she tapped "Mil gaya"
}

export interface HomePay {
  monthly_inr: number | null; // null until the family types it
  months: PayMonth[]; // this month first, then the two before
}

// ---------- The cook's side of the app ----------

export type CookLanguage = "hinglish" | "hi" | "kn" | "te" | "ne" | "bho" | "en";

/** Something on the list for one meal: all she is told about the shopping. */
export interface Supply {
  item_id: string | null;
  name: string;
  status: "out" | "low";
  bought: boolean;
}

export interface CookDish extends DishInMeal {
  name_hi: string | null;
}

export interface CookMealRow extends Omit<MealRow, "dishes"> {
  dishes: CookDish[];
  supplies: Supply[];
}

/** One home as its cook sees it: no house code, no shopping list, no family updates. */
export interface CookHomeFacts {
  household: { id: Uuid; name: string; eaters: number };
  cook: { id: Uuid; name: string | null; consent_at: IsoDateTime | null }; // what this home calls her
  schedule: CookSchedule;
  meals: CookMealRow[];
  pay: HomePay;
  kind_words?: KindWords; // this month: thank-yous and dishes people loved. Never dislikes, never names.
}

export interface KindWords {
  thanks: number;
  loved: { name: string; name_hi: string | null; count: number }[];
}

/** Everything the cook's side shows, in one read: what cook_facts() returns. */
export interface CookFacts {
  now: IsoDateTime;
  cook: { id: Uuid; language: CookLanguage; read_aloud: boolean; upi_id: string | null; phone_tail: string | null };
  homes: CookHomeFacts[]; // only homes she said Haan for, in visit order
  pending: { household_id: Uuid; name: string }[]; // homes that added her and wait for her Haan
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

// ---------- Her taps in the app ----------
// Sent to the cook-app server function, which runs the bot's own steps for each.

export interface TapMissing {
  item_id?: string | null; // a catalog item, or
  name?: string | null; // something typed into this home's own dish
  status: "out" | "low";
}

export type CookTap =
  | { type: "consent"; household_id: Uuid } // her Haan for a home that added her
  | { type: "started"; household_id: Uuid; meal?: Meal }
  | { type: "cooked"; household_id: Uuid; meal?: Meal; made?: { meal: Meal; position: number; made: Made }[] }
  /** Her check of a cooking day. `picked` is each meal's picked_at as she saw it: a menu changed since is not checked. */
  | { type: "check"; household_id: Uuid; date: IsoDate; picked: Record<Uuid, IsoDateTime | null>; missing: TapMissing[] }
  | { type: "ran_out"; household_id: Uuid; missing: TapMissing[] }
  | { type: "leave"; date: IsoDate; household_ids: Uuid[] }
  /** One dish, by name: "Theek hai" (ok true), or "Samajh nahi aaya", which tells the family. */
  | { type: "dish"; household_id: Uuid; date: IsoDate; meal: Meal; position: number; name: string; ok: boolean }
  /** "Kuch aur banaya": today's cooked `meal` was really the later meal `other_id`; null when it was none of the planned ones. */
  | { type: "swap"; household_id: Uuid; meal: Meal; other_id: Uuid | null };

export type TapError = "not_cook" | "not_your_home" | "bad_request" | "menu_changed" | "nothing_to_report" | "bad_date";
export type TapResult = { ok: true; said: string[] } | { ok: false; error: TapError };

// ---------- Ordering from Zepto ----------

/** One line Sorted put in the home's Zepto cart. Prices are in paise. */
export interface ZeptoLine {
  id: Uuid;
  list_row: Uuid | null;
  item_id: string | null;
  wanted: string; // what the home asked for: "Onion"
  variant_id: string;
  store_product_id: string;
  product_name: string;
  brand: string | null;
  pack: string | null;
  price_paise: number;
  image: string | null;
  quantity: number;
  added_by: string; // "Sorted" (the 7 pm fill) or a member's name
  usual: boolean; // a product this home buys: chosen as "always", or bought from Zepto before
  why?: string | null; // why it was first in Zepto's list: "Top rated", "Usual pack"…
  rating?: number | null; // Zepto's stars when it was picked
  rating_count?: number | null;
}

export interface ZeptoQuoteFacts {
  cart_key: string;
  total_paise: number;
  at: IsoDateTime;
  /** `said`: Zepto's own words beside "Free delivery". */
  bill: { label: string; paise: number; said?: string }[];
  methods: string[];
  /** Things in the real Zepto cart that are not from this order, as Zepto names them. */
  others?: { variantId: string; name: string; pack: string | null; quantity: number; pricePaise: number | null }[];
}

export interface ZeptoOrderFacts {
  id: Uuid;
  status: "awaiting_payment" | "paid" | "failed";
  total_paise: number;
  bill: { label: string; paise: number }[];
  pay_link: string | null;
  placed_by: string | null;
  created_at: IsoDateTime;
  paid_at: IsoDateTime | null;
  items: { name: string; pack: string | null; quantity: number; price_paise: number; wanted: string; list_row: Uuid | null }[];
}

/** What zepto_facts() returns: everything the family's screens show about Zepto. Never the sign-in. */
export interface ZeptoFacts {
  connected: boolean;
  needs_signin: boolean;
  address_label: string | null;
  has_address: boolean;
  connected_by: string | null;
  lines: ZeptoLine[];
  usuals: Record<string, string>; // "always buy this brand": the thing (catalog id, or its name) to Zepto's product
  quote: ZeptoQuoteFacts | null;
  order: ZeptoOrderFacts | null; // the one being paid for, or the latest from the last day
  orders: ZeptoOrderFacts[]; // paid, last two months
}
