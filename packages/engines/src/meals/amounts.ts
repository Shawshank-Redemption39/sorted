// How much to make, in the cook's words: "1½ cup toor dal", "12 roti", "2 gobi", "250 g paneer".
//
// The catalog's recipes are for 4 people ("a lot" of toor dal is 200 g for 4). Each dish's
// main ingredients come with their grams for 4 (and a piece's weight, for things counted in
// pieces), and this scales them to the people eating. Everything here is a rough guide for
// the cook, rounded the way a kitchen measures: half cups, whole pieces, 50 g steps.

import type { DishInMeal, Ingredient, Meal, MealRow } from "../../../shared/src/index.ts";

/** Grams of dry dal or rice in one cup, as most Indian kitchens measure it. */
const GRAMS_PER_CUP = 200;
/** Grams of atta in one roti. */
const GRAMS_PER_ROTI = 33;
/** Dishes that are rotis, so atta is counted as rotis. */
const ROTI_DISHES = new Set(["roti", "phulka", "chapati", "tawa_roti", "tandoori_roti", "missi_roti", "makki_roti"]);
/** Small things in a dish that the cook knows how much to add without being told. */
const NOT_WORTH_SAYING = new Set(["onion", "tomato", "garlic", "ginger", "green_chilli", "lemon", "coriander_leaves", "curry_leaves", "mint"]);
/** Which ingredients to name first: what the dish is mostly made of. */
const SHELF_ORDER: Record<string, number> = { dals: 0, grains: 1, meat_fish: 2, dairy: 3, vegetables: 4 };

/** "1½", "2", "½" */
export function halves(x: number): string {
  const h = Math.max(1, Math.round(x * 2)); // at least half
  const whole = Math.floor(h / 2);
  const half = h % 2 === 1 ? "½" : "";
  return whole ? `${whole}${half}` : half;
}

/** "250 g", "1 kg", "1.5 kg": rounded to 50 g. */
export function gramsText(g: number): string {
  const r = Math.max(50, Math.round(g / 50) * 50);
  if (r >= 1000) return `${Number((r / 1000).toFixed(1))} kg`;
  return `${r} g`;
}

/** The cook's word for an item, given by the caller (spokenName in the conversation). */
export type Speak = (i: Ingredient) => string;

/**
 * How much of one ingredient for the people eating, or null when we don't know or it isn't
 * worth saying (an onion in a dal). `dishId` lets atta become a count of rotis.
 */
export function ingredientAmount(i: Ingredient, people: number, speak: Speak, dishId: string | null = null): string | null {
  if (!i.item_id || i.grams4 == null || i.grams4 <= 0 || people <= 0) return null;
  const grams = (i.grams4 * people) / 4;
  const word = speak(i);
  if (i.item_id === "atta" && dishId && ROTI_DISHES.has(dishId)) return `${Math.max(1, Math.round(grams / GRAMS_PER_ROTI))} roti`;
  if (i.item_id === "milk") return `${gramsText(grams).replace(/kg$/, "litre").replace(/g$/, "ml")} ${word}`;
  if (i.shelf === "dals" || (i.shelf === "grains" && i.item_id !== "atta")) return `${halves(grams / GRAMS_PER_CUP)} cup ${word}`;
  if (i.counted && i.piece_g) return `${Math.max(1, Math.round(grams / i.piece_g))} ${word}`;
  if (i.shelf === "vegetables" || i.shelf === "dairy" || i.shelf === "meat_fish" || i.shelf === "grains") return `${gramsText(grams)} ${word}`;
  return null;
}

/**
 * A dish with its amounts: "Dal tadka: 1½ cup toor dal", "Roti: 12", "Aloo gobi: 2 gobi, 4 aloo".
 * At most two amounts, the main ones first. A dish we know nothing about is just its name.
 */
export function dishWithAmounts(d: DishInMeal, people: number, speak: Speak): string {
  const name = d.name.charAt(0).toUpperCase() + d.name.slice(1);
  if (d.dish_id && ROTI_DISHES.has(d.dish_id)) {
    const atta = d.ingredients.find((i) => i.item_id === "atta");
    const n = atta ? ingredientAmount(atta, people, speak, d.dish_id) : null;
    if (n) return `${name}: ${n.replace(/ roti$/, "")}`;
  }
  const main = d.ingredients
    .filter((i) => i.item_id && !NOT_WORTH_SAYING.has(i.item_id))
    .sort((a, b) => (SHELF_ORDER[a.shelf ?? ""] ?? 9) - (SHELF_ORDER[b.shelf ?? ""] ?? 9));
  const amounts = main.map((i) => ingredientAmount(i, people, speak, d.dish_id)).filter((x): x is string => !!x).slice(0, 2);
  return amounts.length ? `${name}: ${amounts.join(", ")}` : name;
}

/**
 * A dish with every ingredient she needs, for the cook's check: "Matar paneer: 250 g paneer,
 * 250 g matar, 2 tamatar". Each with how much when we know it, otherwise just its name.
 * Rotis stay a count ("Roti: 12"). Salt, oil and everyday masalas are never in a dish's list.
 */
export function dishWithIngredients(d: DishInMeal, people: number, speak: Speak): string {
  const name = d.name.charAt(0).toUpperCase() + d.name.slice(1);
  if (d.dish_id && ROTI_DISHES.has(d.dish_id)) return dishWithAmounts(d, people, speak);
  const left = new Set((d.left_out ?? []).map((i) => i.item_id ?? i.name.toLowerCase()));
  const all = d.ingredients
    .filter((i) => !left.has(i.item_id ?? i.name.toLowerCase()))
    .map((i, n) => ({ i, n }))
    .sort((a, b) => (SHELF_ORDER[a.i.shelf ?? ""] ?? 9) - (SHELF_ORDER[b.i.shelf ?? ""] ?? 9) || a.n - b.n)
    .map(({ i }) => ingredientAmount(i, people, speak, d.dish_id) ?? speak(i));
  const words = [...new Set(all)];
  return words.length ? `${name}: ${words.join(", ")}` : name;
}

export interface DayIngredient {
  i: Ingredient;
  meals: Meal[]; // the meals that need it
  amount: string | null; // for all of them together: "5", "1½ cup", "500 ml"
}

/** Everything a day's meals need, each thing once, with how much for the people eating. */
export function dayIngredients(meals: (Pick<MealRow, "meal" | "dishes"> & { people: number })[]): DayIngredient[] {
  const rows = new Map<string, { i: Ingredient; meals: Meal[]; grams: number }>();
  const key = (i: Ingredient) => i.item_id ?? i.name.toLowerCase();
  for (const m of meals)
    for (const d of m.dishes) {
      const left = new Set((d.left_out ?? []).map(key));
      for (const i of d.ingredients) {
        if (left.has(key(i))) continue;
        const r = rows.get(key(i)) ?? { i, meals: [], grams: 0 };
        if (!r.meals.includes(m.meal)) r.meals.push(m.meal);
        r.grams += ((i.grams4 ?? 0) * m.people) / 4;
        rows.set(key(i), r);
      }
    }
  return [...rows.values()].map(({ i, meals, grams }) => ({ i, meals, amount: ingredientAmount({ ...i, grams4: grams }, 4, () => "")?.trim() ?? null }));
}
