// Suggestions: what to cook. Plain rules, no AI, run the moment someone opens the picker.
// 1. Start from the dishes the home ticked plus dishes from its cuisines.
// 2. Remove anything the home avoids, anything cooked within 3 days, and dishes it asked us to stop suggesting.
// 3. Score the rest: how much can be cooked from stock, a bonus for using up things that spoil soon,
//    a bonus for favourites, a penalty when lunch and dinner share a main ingredient.
// 4. Return 3 to 5, each with what is missing and a one-line reason. One slot can be something new.

import type { Avoid, Cuisine, FreshnessGroup, Meal, StockRow, TrackedAs } from "../../../shared/src/index.ts";
import { suitsHome } from "../catalog/diet.ts";
import { usageFor } from "../ledger/levels.ts";
import { dishCooked } from "../ledger/changes.ts";
import { viewStock, type StockView } from "../ledger/onRead.ts";

export const ENGINE_VERSION = "rules-v1";
export const NO_REPEAT_DAYS = 3;

export interface PlanItem {
  id: string;
  name: string;
  tracked_as: TrackedAs;
  freshness: FreshnessGroup;
  daily_use: number | null;
  shelf_life_days: number | null;
  assumed_present: boolean;
  typical_price_inr?: number | null;
}

export interface PlanIngredient {
  item_id: string;
  role: "main" | "garnish" | "masala";
  amount_kind: "little" | "lot" | "count";
  amount_count: number | null;
}

export interface PlanRecipe {
  id: string;
  dish_id: string;
  catalog_key: string | null;
  label: string | null;
  owner_household_id: string | null;
  diet: "veg" | "egg" | "nonveg";
  jain_safe: boolean;
  has_onion_garlic: boolean;
  contains: string[];
  ingredients: PlanIngredient[];
}

export interface PlanDish {
  id: string;
  name: string;
  name_hi: string | null;
  cuisine: Cuisine;
  meals: Meal[];
  tags: string[];
  video_search: string;
}

/** A meal already planned or eaten, near the date being planned. */
export interface PlannedMeal {
  id?: string;
  date: string; // "2026-12-14"
  meal: Meal;
  status: "not_picked" | "picked" | "sent_to_cook" | "cooked" | "skipped";
  picked_by_kind: "family" | "cook" | null;
  dish_ids: string[];
  recipe_ids: string[];
  eaters?: number;
  rating?: "up" | "down" | null;
}

export interface Taste {
  favourites: { dish_id: string; picks: number; ups: number; downs: number }[];
  stop_suggesting: { dish_id: string; why: string }[];
  recipe_scores: Record<string, number>;
}

export interface PlanningFacts {
  home: {
    id: string;
    avoid: Avoid[];
    avoid_items: string[];
    cuisines: Cuisine[];
    usual_dishes: string[];
    nonveg_off_days: string[];
    default_eaters: number;
  };
  dishes: PlanDish[];
  recipes: PlanRecipe[];
  items: PlanItem[];
  stock: StockRow[];
  meals: PlannedMeal[];
  taste: Taste;
}

export interface Suggestion {
  dish_id: string;
  recipe_id: string;
  name: string;
  tag: string | null; // light, regular, heavy
  score: number;
  missing: string[]; // item ids to buy
  uses_soon: string[]; // item ids that should be used soon
  reason: string;
  soon_text: string | null; // "Uses the palak before it spoils"
  is_new: boolean;
  video_search: string;
}

export interface SuggestOptions {
  date: string;
  meal: Meal;
  now: Date;
  count?: number; // 3 to 5, default 5
  exclude?: string[]; // dish ids already shown ("show more ideas")
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / DAY_MS);
}

export function weekdayOf(date: string): string {
  return WEEKDAYS[new Date(date + "T00:00:00Z").getUTCDay()] ?? "";
}

/** Roti and plain rice go with everything, so they are never ranked or held back by the no-repeat rule. */
export function isStaple(d: Pick<PlanDish, "tags">): boolean {
  return d.tags.includes("side") && (d.tags.includes("bread") || d.tags.includes("rice"));
}

interface Ctx {
  f: PlanningFacts;
  items: Map<string, PlanItem>;
  views: Map<string, StockView>;
  stockRows: Map<string, StockRow>;
  favs: Map<string, { picks: number; ups: number; downs: number }>;
  stop: Set<string>;
  dishById: Map<string, PlanDish>;
  recipesByDish: Map<string, PlanRecipe[]>;
}

function context(f: PlanningFacts, now: Date): Ctx {
  const items = new Map(f.items.map((i) => [i.id, i]));
  const views = new Map<string, StockView>();
  const stockRows = new Map<string, StockRow>();
  for (const r of f.stock) {
    const it = items.get(r.item_id);
    if (!it) continue;
    stockRows.set(r.item_id, r);
    views.set(r.item_id, viewStock(r, it, now));
  }
  const recipesByDish = new Map<string, PlanRecipe[]>();
  for (const r of f.recipes) {
    const list = recipesByDish.get(r.dish_id) ?? [];
    list.push(r);
    recipesByDish.set(r.dish_id, list);
  }
  return {
    f,
    items,
    views,
    stockRows,
    favs: new Map(f.taste.favourites.map((x) => [x.dish_id, x])),
    stop: new Set(f.taste.stop_suggesting.map((x) => x.dish_id)),
    dishById: new Map(f.dishes.map((d) => [d.id, d])),
    recipesByDish,
  };
}

/** Is there some of this item at home? */
function have(ctx: Ctx, itemId: string): boolean {
  const it = ctx.items.get(itemId);
  if (it?.assumed_present) return true;
  const v = ctx.views.get(itemId);
  if (!v) return false;
  if (v.freshness === "probably_spoiled") return false;
  return v.level !== "out";
}

/** Masalas are assumed to be at home unless someone said they ran out. */
function masalaMissing(ctx: Ctx, itemId: string): boolean {
  const it = ctx.items.get(itemId);
  if (it?.assumed_present) return false;
  const v = ctx.views.get(itemId);
  return Boolean(v && v.level === "out");
}

function recipeSuits(ctx: Ctx, r: PlanRecipe, date: string): boolean {
  const home = ctx.f.home;
  if (!suitsHome({ diet: r.diet, jain_safe: r.jain_safe, has_onion_garlic: r.has_onion_garlic, contains: r.contains }, home.avoid)) return false;
  if (r.ingredients.some((i) => home.avoid_items.includes(i.item_id))) return false;
  if (home.nonveg_off_days.includes(weekdayOf(date)) && r.diet !== "veg") return false;
  if (r.owner_household_id && r.owner_household_id !== home.id) return false;
  return true;
}

/** The version of a dish this home should cook: its own first, then the best rated, then Sorted's usual one. */
export function bestRecipe(ctx: Ctx, dishId: string, date: string): PlanRecipe | null {
  const options = (ctx.recipesByDish.get(dishId) ?? []).filter((r) => recipeSuits(ctx, r, date));
  if (!options.length) return null;
  const scores = ctx.f.taste.recipe_scores;
  return [...options].sort((a, b) => {
    const own = Number(b.owner_household_id === ctx.f.home.id) - Number(a.owner_household_id === ctx.f.home.id);
    if (own) return own;
    const sc = (scores[b.id] ?? 0) - (scores[a.id] ?? 0);
    if (sc) return sc;
    const plain = Number(!b.label) - Number(!a.label);
    if (plain) return plain;
    return a.id.localeCompare(b.id);
  })[0] ?? null;
}

interface Scored extends Suggestion {
  picks: number;
}

function piecesFor(ing: PlanIngredient, eaters: number): number {
  const use = usageFor(ing.amount_kind === "count" ? ing.amount_count ?? 1 : 1, eaters);
  return "count" in use ? use.count : 1;
}

function mainsOf(r: PlanRecipe): string[] {
  return r.ingredients.filter((i) => i.role === "main").map((i) => i.item_id);
}

function scoreDish(ctx: Ctx, dish: PlanDish, recipe: PlanRecipe, o: SuggestOptions): Scored {
  const f = ctx.f;
  let total = 0;
  let got = 0;
  const missing: string[] = [];
  const soon: string[] = [];
  for (const ing of recipe.ingredients) {
    const it = ctx.items.get(ing.item_id);
    if (!it || it.assumed_present) continue;
    if (ing.role === "masala") {
      if (masalaMissing(ctx, ing.item_id)) {
        missing.push(ing.item_id);
        total += 1;
      }
      continue;
    }
    const w = ing.role === "main" ? 3 : 1;
    total += w;
    if (have(ctx, ing.item_id)) {
      // Counted things must be there in enough number: one tomato is not three.
      const enough = it.tracked_as !== "count" || ing.role !== "main" || (ctx.views.get(ing.item_id)?.count ?? 0) >= piecesFor(ing, f.home.default_eaters);
      got += enough ? w : w / 2;
      if (!enough) missing.push(ing.item_id);
      if (ctx.views.get(ing.item_id)?.freshness === "use_soon") soon.push(ing.item_id);
    } else if (ing.role === "main") missing.push(ing.item_id);
    // A missing garnish does not stop the dish, so it is not put on the list.
  }
  const coverage = total ? got / total : 1;
  let score = 60 * coverage;
  score += Math.min(24, soon.length * 12);

  const fav = ctx.favs.get(dish.id);
  const picks = fav?.picks ?? 0;
  if (f.home.usual_dishes.includes(dish.id)) score += 8;
  if (fav) score += Math.min(10, picks * 2) + fav.ups * 4 - fav.downs * 6;

  // Variety: the longer since it was last eaten, the better, up to a point.
  const past = f.meals
    .filter((m) => m.status !== "skipped" && m.dish_ids.includes(dish.id) && m.date < o.date)
    .map((m) => dayDiff(o.date, m.date));
  if (past.length) score += Math.min(6, Math.min(...past) - NO_REPEAT_DAYS);

  // Lunch and dinner on the same day should not lean on the same main ingredient.
  const mains = new Set(mainsOf(recipe).filter((id) => !ctx.items.get(id)?.assumed_present));
  const sameDay = f.meals.filter((m) => m.date === o.date && m.meal !== o.meal && m.status !== "skipped");
  const clash = sameDay.some((m) => m.recipe_ids.some((rid) => {
    const r = f.recipes.find((x) => x.id === rid);
    return r ? mainsOf(r).some((id) => mains.has(id)) : false;
  }));
  if (clash) score -= 12;

  const isNew = !fav && !f.home.usual_dishes.includes(dish.id);
  const name = (id: string) => (ctx.items.get(id)?.name ?? id).replace(/\s*\(.*\)$/, "").toLowerCase();
  const soonText = soon.length ? `Uses the ${soon.map(name).join(" and ")} before it spoils` : null;
  const reason =
    soonText ??
    (missing.length
      ? `Need to buy: ${missing.map(name).join(", ")}`
      : picks >= 2
        ? "A favourite, and everything is at home"
        : isNew && (f.home.usual_dishes.length || ctx.favs.size)
          ? "Something new, and everything is at home"
          : "Everything is at home");

  return {
    dish_id: dish.id,
    recipe_id: recipe.id,
    name: dish.name,
    tag: dish.tags.find((t) => t === "light" || t === "regular" || t === "heavy") ?? null,
    score: Math.round(score * 10) / 10,
    missing,
    uses_soon: soon,
    reason,
    soon_text: soonText,
    is_new: isNew,
    video_search: dish.video_search,
    picks,
  };
}

/** Every dish that may be offered for this meal, scored, best first. */
export function rankDishes(f: PlanningFacts, o: SuggestOptions): Scored[] {
  const ctx = context(f, o.now);
  const home = f.home;
  const exclude = new Set(o.exclude ?? []);

  // Dishes eaten or planned within 3 days of this date, except this very meal.
  const recent = new Set<string>();
  for (const m of f.meals) {
    if (m.status === "skipped" || m.status === "not_picked") continue;
    if (m.date === o.date && m.meal === o.meal) continue;
    if (Math.abs(dayDiff(o.date, m.date)) <= NO_REPEAT_DAYS) m.dish_ids.forEach((d) => recent.add(d));
  }

  const out: Scored[] = [];
  for (const dish of f.dishes) {
    if (!dish.meals.includes(o.meal)) continue;
    if (isStaple(dish)) continue;
    const ticked = home.usual_dishes.includes(dish.id);
    const fromCuisine = home.cuisines.length === 0 || home.cuisines.includes(dish.cuisine);
    if (!ticked && !fromCuisine) continue;
    if (exclude.has(dish.id) || recent.has(dish.id) || ctx.stop.has(dish.id)) continue;
    const recipe = bestRecipe(ctx, dish.id, o.date);
    if (!recipe) continue;
    out.push(scoreDish(ctx, dish, recipe, o));
  }
  return out.sort((a, b) => b.score - a.score || a.dish_id.localeCompare(b.dish_id));
}

function strip(s: Scored): Suggestion {
  const { picks: _p, ...rest } = s;
  return rest;
}

/** The 3 to 5 dishes shown in the picker. One slot is kept for something new, so the menu does not shrink to five favourites. */
export function suggestMeals(f: PlanningFacts, o: SuggestOptions): Suggestion[] {
  const count = Math.min(5, Math.max(3, o.count ?? 5));
  const ranked = rankDishes(f, o);
  const top = ranked.slice(0, count);
  if (top.length === count && !top.some((s) => s.is_new)) {
    const fresh = ranked.slice(count).find((s) => s.is_new && s.missing.length <= 2);
    if (fresh) top[count - 1] = fresh;
  }
  return top.map(strip);
}

/** The cook's fallback when nobody picked by the cut-off: only dishes she can cook from what is at home, the home's usual ones first. */
export function cookFallback(f: PlanningFacts, o: Omit<SuggestOptions, "count" | "exclude">): Suggestion[] {
  return rankDishes(f, o)
    .filter((s) => s.missing.length === 0)
    .sort((a, b) => b.picks - a.picks || b.score - a.score || a.dish_id.localeCompare(b.dish_id))
    .slice(0, 3)
    .map(strip);
}

/** Fill the empty meals of a week, one at a time, so each choice knows about the ones before it. */
export function planWeek(f: PlanningFacts, slots: { date: string; meal: Meal }[], now: Date): { date: string; meal: Meal; suggestion: Suggestion | null }[] {
  const meals = [...f.meals];
  const out: { date: string; meal: Meal; suggestion: Suggestion | null }[] = [];
  for (const s of slots) {
    const [best] = rankDishes({ ...f, meals }, { date: s.date, meal: s.meal, now });
    out.push({ date: s.date, meal: s.meal, suggestion: best ? strip(best) : null });
    if (best) meals.push({ date: s.date, meal: s.meal, status: "picked", picked_by_kind: "family", dish_ids: [best.dish_id], recipe_ids: [best.recipe_id] });
  }
  return out;
}

export interface ToBuy {
  item_id: string;
  quantity: number | null; // pieces, for count items
  why: string;
}

/** What to add to the shopping list for these recipes, scaled to the people eating. Each item once. */
export function toBuyFor(f: PlanningFacts, recipeIds: string[], eaters: number, label: string, now: Date): ToBuy[] {
  const ctx = context(f, now);
  const need = new Map<string, { wanted: number; level: boolean; dishes: string[] }>();
  for (const rid of recipeIds) {
    const r = f.recipes.find((x) => x.id === rid);
    if (!r) continue;
    const dishName = (ctx.dishById.get(r.dish_id)?.name ?? r.dish_id).toLowerCase();
    for (const ing of r.ingredients) {
      const it = ctx.items.get(ing.item_id);
      if (!it || it.assumed_present || ing.role === "garnish") continue;
      const e = need.get(ing.item_id) ?? { wanted: 0, level: it.tracked_as === "level", dishes: [] };
      if (it.tracked_as === "count") {
        if (ing.role === "masala" && !masalaMissing(ctx, ing.item_id) && ctx.views.has(ing.item_id) === false) continue;
        e.wanted += piecesFor(ing, eaters);
      } else {
        const short = ing.role === "masala" ? masalaMissing(ctx, ing.item_id) : !have(ctx, ing.item_id);
        if (!short) continue;
      }
      if (!e.dishes.includes(dishName)) e.dishes.push(dishName);
      need.set(ing.item_id, e);
    }
  }
  const out: ToBuy[] = [];
  for (const [item_id, e] of need) {
    const why = `for ${e.dishes.join(" and ")}, ${label}`;
    if (e.level) {
      out.push({ item_id, quantity: null, why });
      continue;
    }
    const athome = have(ctx, item_id) ? Math.floor(ctx.views.get(item_id)?.count ?? (ctx.items.get(item_id)?.assumed_present ? Infinity : 0)) : 0;
    const short = e.wanted - athome;
    if (short > 0) out.push({ item_id, quantity: short, why });
  }
  return out;
}

export interface CookedIngredientRow extends PlanIngredient {
  tracked_as: TrackedAs;
  assumed_present: boolean;
}

/** A meal was cooked: what comes out of stock, scaled to the people who ate. Uses the kitchen ledger's rule. */
export function cookedChanges(ings: CookedIngredientRow[], eaters: number, dishes: string) {
  return dishCooked(
    ings.map((i) => ({
      item: i.item_id,
      tracked_as: i.tracked_as,
      amount: i.amount_kind === "count" ? i.amount_count ?? 1 : i.amount_kind,
      assumed_present: i.assumed_present || (i.role === "masala" && i.tracked_as === "level"),
    })),
    eaters,
    dishes,
  ).map((c) => ({ item: c.item_id, delta_count: c.delta_count, delta_gauge: c.delta_gauge, set_count: c.set_count, set_gauge: c.set_gauge, note: c.note }));
}

/** The same, for a meal in the planning facts. */
export function cookedChangesFor(f: PlanningFacts, recipeIds: string[], eaters: number) {
  const items = new Map(f.items.map((i) => [i.id, i]));
  const names: string[] = [];
  const rows: CookedIngredientRow[] = [];
  for (const rid of recipeIds) {
    const r = f.recipes.find((x) => x.id === rid);
    if (!r) continue;
    names.push((f.dishes.find((d) => d.id === r.dish_id)?.name ?? r.dish_id).toLowerCase());
    for (const ing of r.ingredients) {
      const it = items.get(ing.item_id);
      if (it) rows.push({ ...ing, tracked_as: it.tracked_as, assumed_present: it.assumed_present });
    }
  }
  return cookedChanges(rows, eaters, names.join(", "));
}

/** Items at home that should be used in the next day or two, for the morning nudge. */
export function useSoonItems(f: PlanningFacts, now: Date): { item_id: string; name: string }[] {
  const ctx = context(f, now);
  const out: { item_id: string; name: string }[] = [];
  for (const [id, v] of ctx.views) {
    if (v.freshness !== "use_soon" || v.level === "out") continue;
    out.push({ item_id: id, name: ctx.items.get(id)?.name ?? id });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** "palak", "palak and paneer", "palak, paneer and 2 more" */
export function nameList(names: string[]): string {
  const n = names.map((x) => x.toLowerCase());
  if (n.length <= 1) return n[0] ?? "";
  if (n.length === 2) return `${n[0]} and ${n[1]}`;
  if (n.length === 3) return `${n[0]}, ${n[1]} and ${n[2]}`;
  return `${n[0]}, ${n[1]} and ${n.length - 2} more`;
}
