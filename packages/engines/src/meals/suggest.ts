// What Sorted suggests for a meal: one main dish the home is likely to eat, plus roti or rice
// when the main needs one. Mostly the home's regular dishes, sometimes a new one that fits its
// taste, so meals don't go round the same few dishes. Never a dish that breaks the home's diet,
// was eaten in the last few days, or that someone said "not again" to.
// Pure: the same inputs on the same day give the same suggestion.

import type { HomeDiet, Meal } from "../../../shared/src/index.ts";

export interface SuggestDish {
  dish_id: string;
  meals: Meal[];
  tags: string[];
  diet: "veg" | "egg" | "nonveg";
  jain_safe: boolean;
  has_onion_garlic: boolean;
}

export interface SuggestHome {
  diet: HomeDiet;
  no_onion_garlic: boolean;
  regulars: string[];
}

/** Does this dish fit how the home eats? Jain homes only get Jain-safe dishes. */
export function fitsDiet(d: Pick<SuggestDish, "diet" | "jain_safe" | "has_onion_garlic">, h: Pick<SuggestHome, "diet" | "no_onion_garlic">): boolean {
  if (h.diet === "jain" && !(d.jain_safe && d.diet === "veg")) return false;
  if (h.diet === "veg" && d.diet !== "veg") return false;
  if (h.diet === "egg" && d.diet === "nonveg") return false;
  if (h.no_onion_garlic && d.has_onion_garlic) return false;
  return true;
}

const BASES = new Set(["roti", "plain_rice"]);
/** A main that is a meal on its own: rice dishes, one-pot dishes, breads, and snacks nobody eats with roti. */
const complete = (d: SuggestDish) => d.tags.some((t) => t === "rice" || t === "one_pot" || t === "bread") || /bhature|paratha|puri|biryani|pulao|khichdi|rice|bhakri|thepla|kulcha|naan|dosa|idli|uttapam|noodles|maggi|pasta|pav|sandwich|handvo|chilla|luchi|omelette/.test(d.dish_id);
const isSide = (d: SuggestDish) => d.tags.includes("side") || BASES.has(d.dish_id);

/** A small, steady hash so a day's suggestion doesn't change every time the app opens. */
function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export interface SuggestInput {
  home: SuggestHome;
  dishes: SuggestDish[];
  meal: Meal;
  date: string;
  /** Dish ids eaten or planned in the last few days and on the same day, most recent first. */
  recent: string[];
  /** Dish ids someone in the home said "not again" to. */
  avoid?: string[];
  /** Mains already chosen for other meals being suggested now (so lunch and dinner differ). */
  taken?: string[];
}

/** Dish ids for one meal, main first. Empty if nothing fits. */
export function suggestMeal(x: SuggestInput): string[] {
  const avoid = new Set([...(x.avoid ?? []), ...x.recent.slice(0, 6), ...(x.taken ?? [])]);
  const ok = (d: SuggestDish) => d.meals.includes(x.meal) && fitsDiet(d, x.home) && !avoid.has(d.dish_id);
  const byId = new Map(x.dishes.map((d) => [d.dish_id, d]));
  const mains = x.dishes.filter((d) => ok(d) && !isSide(d));
  const regulars = x.home.regulars.map((id) => byId.get(id)).filter((d): d is SuggestDish => Boolean(d && ok(d) && !isSide(d)));
  // Something new is an everyday dish: festive ones come only if the home picked them.
  const others = mains.filter((d) => !x.home.regulars.includes(d.dish_id) && !d.tags.includes("festive"));
  const h = hash(`${x.date}|${x.meal}`);
  // About one meal in three is something new; otherwise a regular, if one fits.
  const tryNew = regulars.length === 0 || h % 3 === 0;
  const pool = tryNew && others.length ? others : regulars.length ? regulars : others;
  if (!pool.length) return [];
  const main = pool[Math.floor(h / 3) % pool.length]!;
  if (complete(main) || x.meal === "breakfast") return [main.dish_id];
  const base = x.meal === "dinner" || h % 2 === 0 ? "roti" : "plain_rice";
  const b = byId.get(base);
  return b && fitsDiet(b, x.home) ? [main.dish_id, base] : [main.dish_id];
}

// ---------- A few whole meals to choose from ----------

/** A dish that is a whole plate by itself, by name: no roti or rice goes beside it. */
const WHOLE = /dosa|idli|uttapam|vada|pav|upma|poha|pongal|noodles|pasta|sandwich|toast|maggi|chilla|cheela|dhokl|handvo|thalipeeth|bath$|bhaat|luchi|sabudana|muthiya|roll/;
/** Eaten with rice in most homes, not roti. */
const WITH_RICE = /^rajma$|kadhi|sambar|rasam|amti|macher|fish|chingri|kolambi|dal_bengali|shukto|avial/;

/** One main made into a meal: with rice or roti beside it, when it needs one. */
export function asMeal(main: SuggestDish, x: Pick<SuggestInput, "home" | "dishes" | "meal">): string[] {
  if (complete(main) || WHOLE.test(main.dish_id) || x.meal === "breakfast") return [main.dish_id];
  const b = x.dishes.find((d) => d.dish_id === (WITH_RICE.test(main.dish_id) ? "plain_rice" : "roti"));
  return b && fitsDiet(b, x.home) ? [main.dish_id, b.dish_id] : [main.dish_id];
}

/**
 * Meals for "What's for dinner?", best first: two the home likes, then something new, and so on.
 * The same all day, so the plates don't shuffle under someone's thumb. What was eaten lately, and
 * anything "not again", is left out; festive dishes come only if the home picked them as regulars.
 */
export function mealIdeas(x: SuggestInput, n: number): string[][] {
  const avoid = new Set([...(x.avoid ?? []), ...x.recent.slice(0, 6), ...(x.taken ?? [])]);
  const ok = (d: SuggestDish) => d.meals.includes(x.meal) && fitsDiet(d, x.home) && !avoid.has(d.dish_id) && !isSide(d);
  const likes = new Set(x.home.regulars);
  const steady = (d: SuggestDish) => hash(`${x.date}|${x.meal}|${d.dish_id}`);
  const sorted = (l: SuggestDish[]) => l.sort((a, b) => steady(a) - steady(b));
  const liked = sorted(x.dishes.filter((d) => likes.has(d.dish_id) && ok(d)));
  const fresh = sorted(x.dishes.filter((d) => !likes.has(d.dish_id) && ok(d) && !d.tags.includes("festive")));
  const mains: SuggestDish[] = [];
  while (mains.length < n && (liked.length || fresh.length)) {
    const d = (mains.length % 3 === 2 ? fresh.shift() ?? liked.shift() : liked.shift() ?? fresh.shift())!;
    mains.push(d);
  }
  return mains.map((d) => asMeal(d, x));
}
