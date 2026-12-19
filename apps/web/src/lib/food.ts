// The data behind the family's food estimates: every item's weight and food values, Sorted's
// recipes with amounts, and the prices this home paid on Zepto. The sums are in the pure
// engine (packages/engines/src/family/nutrition.ts). The cook's side never loads any of this.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { DAY_NEEDS, addDays, average, eatenDays, packGrams, plateOf, weekFoodCost, type EatenMeal, type ItemFacts, type Plate, type RecipeLine } from "./engines";

export interface Food {
  items: Map<string, ItemFacts>;
  recipes: Map<string, RecipeLine[]>; // Sorted's main recipe of each dish, by dish id
}

// Kept on the phone as plain lists (a Map can't be saved), and turned back into Maps when read.
interface SavedFood {
  items: [string, ItemFacts][];
  recipes: [string, RecipeLine[]][];
}
const toFood = (s: SavedFood): Food => ({ items: new Map(s.items), recipes: new Map(s.recipes) });

export function useFood(householdId: string | null | undefined) {
  return useQuery({
    queryKey: ["food", householdId],
    enabled: Boolean(householdId),
    staleTime: 10 * 60_000,
    select: toFood,
    queryFn: async (): Promise<SavedFood> => {
      const [items, recipes, zepto] = await Promise.all([
        supabase
          .from("items")
          .select("id, name, shelf, typical_price_inr, price_per, kcal_100g, protein_100g, carbs_100g, fat_100g, grams_lot, grams_little, grams_piece, grams_pack, grams_masala"),
        supabase.from("recipes").select("catalog_key, dish_id, recipe_ingredients(item_id, role, amount_kind, amount_count)").eq("author_kind", "sorted"),
        supabase.from("zepto_cart_lines").select("item_id, pack, price_paise, quantity, created_at").eq("household_id", householdId!).not("item_id", "is", null).order("created_at", { ascending: false }).limit(300),
      ]);
      if (items.error) throw items.error;
      if (recipes.error) throw recipes.error;
      // Zepto prices are a bonus: a home that never used Zepto (or can't read the table) still gets estimates.
      const paid = new Map<string, { rupees: number; grams: number }>();
      for (const l of (zepto.data ?? []) as any[]) {
        if (paid.has(l.item_id)) continue; // newest first
        const g = packGrams(l.pack);
        if (g && l.price_paise > 0) paid.set(l.item_id, { rupees: l.price_paise / 100, grams: g });
      }
      const map = new Map<string, ItemFacts>();
      for (const i of (items.data ?? []) as any[]) {
        const n =
          i.kcal_100g == null
            ? null
            : {
                per100: [Number(i.kcal_100g), Number(i.protein_100g), Number(i.carbs_100g), Number(i.fat_100g)] as [number, number, number, number],
                lot: num(i.grams_lot),
                little: num(i.grams_little),
                piece: num(i.grams_piece),
                pack: num(i.grams_pack),
                masala: num(i.grams_masala),
              };
        map.set(i.id, { id: i.id, name: i.name, shelf: i.shelf, price: i.typical_price_inr == null ? null : Number(i.typical_price_inr), per: i.price_per, n, zepto: paid.get(i.id) ?? null });
      }
      const rec = new Map<string, RecipeLine[]>();
      for (const r of (recipes.data ?? []) as any[]) {
        if (r.catalog_key !== r.dish_id) continue; // Sorted's main version only
        rec.set(
          r.dish_id,
          (r.recipe_ingredients ?? []).map((x: any) => ({ item_id: x.item_id, role: x.role, amount_kind: x.amount_kind, amount_count: x.amount_count == null ? null : Number(x.amount_count) })),
        );
      }
      return { items: [...map], recipes: [...rec] };
    },
  });
}

const num = (v: unknown) => (v == null ? undefined : Number(v));

export interface DishLike {
  dish_id: string | null;
  ingredients: { item_id: string | null; name: string }[]; // main ingredients after this home's changes
  left_out?: { item_id: string | null }[] | null;
}

/**
 * The recipe lines for one dish as this home makes it: Sorted's recipe with amounts, minus what
 * the home leaves out, plus what it added (as "a little"). A family's own dish has no amounts, so
 * each of its ingredients counts as "a lot" of it: a rougher estimate.
 */
export function linesFor(food: Food, d: DishLike): RecipeLine[] {
  const out = new Set((d.left_out ?? []).map((i) => i.item_id).filter(Boolean) as string[]);
  const base = d.dish_id ? (food.recipes.get(d.dish_id) ?? []) : [];
  const lines = base.filter((l) => !out.has(l.item_id));
  const have = new Set(base.map((l) => l.item_id));
  if (d.dish_id) {
    const now = new Set(d.ingredients.map((i) => i.item_id).filter(Boolean) as string[]);
    // a main ingredient the home took out of the recipe for good is not in d.ingredients any more
    const kept = lines.filter((l) => l.role !== "main" || now.size === 0 || now.has(l.item_id));
    for (const i of d.ingredients) if (i.item_id && !have.has(i.item_id)) kept.push({ item_id: i.item_id, role: "main", amount_kind: "little", amount_count: null });
    return kept;
  }
  return d.ingredients.filter((i) => i.item_id && !out.has(i.item_id)).map((i) => ({ item_id: i.item_id!, role: "main", amount_kind: "lot", amount_count: null }));
}

export function plateFor(food: Food, d: DishLike, people: number): Plate {
  return plateOf(linesFor(food, d), food.items, people);
}

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export interface PastMeal {
  date: string;
  meal: string;
  cooked: boolean;
  dishes: { name: string; dish_id: string | null; ingredients: { item_id: string | null; name: string }[]; left_out: { item_id: string | null }[] }[];
}

/** The home's meals between two dates (Sorted's recipes, the home's own dishes, this meal's leave-outs and additions). */
export function useMealsBetween(householdId: string | null | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["meals-between", householdId, from, to],
    enabled: Boolean(householdId),
    staleTime: 60_000,
    queryFn: async (): Promise<PastMeal[]> => {
      const { data, error } = await supabase
        .from("meals")
        .select("date, meal, no_cooking, cooked_at, meal_dishes(position, name, dish_id, home_dish_id, left_out, added, home_dishes(ingredients))")
        .eq("household_id", householdId!)
        .gte("date", from)
        .lte("date", to)
        .is("no_cooking", null)
        .order("date");
      if (error) throw error;
      return ((data ?? []) as any[]).map((m) => ({
        date: m.date,
        meal: m.meal,
        cooked: Boolean(m.cooked_at),
        dishes: ((m.meal_dishes ?? []) as any[])
          .sort((a, b) => a.position - b.position)
          .map((d) => ({
            name: d.name,
            dish_id: d.dish_id,
            ingredients: [
              ...((d.home_dishes?.ingredients ?? []) as any[]).map((i) => ({ item_id: i.item_id ?? null, name: i.name })),
              ...((d.added ?? []) as any[]).map((i) => ({ item_id: i.item_id ?? null, name: i.name ?? i.item_id ?? "" })),
            ],
            left_out: ((d.left_out ?? []) as string[]).map((id) => ({ item_id: id })),
          })),
      }));
    },
  });
}

/** One past meal as plates for `people`, ready for the week's sums. */
export function pastPlates(food: Food, m: PastMeal, people: number): Plate[] {
  return m.dishes.map((d) => {
    const mains = d.dish_id ? (food.recipes.get(d.dish_id) ?? []).filter((l) => l.role === "main").map((l) => ({ item_id: l.item_id, name: l.item_id })) : [];
    return plateFor(food, { dish_id: d.dish_id, ingredients: [...mains, ...d.ingredients], left_out: d.left_out }, people);
  });
}

/** Lunch and dinner together are about two thirds of a day's food (ICMR-NIN meal pattern). */
const SHARE: Record<string, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3 };

/** The last 7 days, per person a day, against the share of a day's need those meals cover. */
export function nutritionSummary(food: Food, past: PastMeal[], people: number, today: string) {
  const from = addDays(today, -6);
  const eaten = past.filter((m) => m.dishes.length && m.date >= from && (m.date < today || m.cooked));
  const meals: EatenMeal[] = eaten.map((m) => ({ date: m.date, meal: m.meal, people, plates: pastPlates(food, m, people) }));
  const days = eatenDays(meals);
  const avg = average(days);
  const mealKinds = ["breakfast", "lunch", "dinner"].filter((k) => eaten.some((m) => m.meal === k));
  const share = mealKinds.reduce((s, k) => s + (SHARE[k] ?? 0.3), 0) || 0.65;
  const need = { kcal: Math.round((DAY_NEEDS.kcal * share) / 50) * 50, protein: Math.round(DAY_NEEDS.protein * share), carbs: Math.round(DAY_NEEDS.carbs * share), fat: Math.round(DAY_NEEDS.fat * share) };
  const lowProtein = days.filter((d) => d.protein < need.protein * 0.8).length;
  const veg = new Set<string>();
  for (const m of meals) for (const p of m.plates) for (const l of p.lines) if (food.items.get(l.item_id)?.shelf === "vegetables" && l.role === "main") veg.add(l.item_id);
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const which = mealKinds.length ? mealKinds.join(" and ") : "lunch and dinner";
  return { days, avg, need, lowProtein, veg: veg.size, week, which };
}

/** This Monday-to-Sunday week: what was cooked and what is still planned, costed. */
export function weekSpend(food: Food, meals: PastMeal[], people: number, today: string) {
  const toEat = (ms: PastMeal[]): EatenMeal[] => ms.filter((m) => m.dishes.length).map((m) => ({ date: m.date, meal: m.meal, people, plates: pastPlates(food, m, people) }));
  const doneMeals = meals.filter((m) => m.dishes.length && (m.date < today || m.cooked));
  const restMeals = meals.filter((m) => m.dishes.length && !doneMeals.includes(m));
  return { done: weekFoodCost(toEat(doneMeals)), planned: weekFoodCost(toEat(restMeals)), cooked: doneMeals.length, stillPlanned: restMeals.length };
}

export function useFoodBudget(householdId: string | null | undefined) {
  return useQuery({
    queryKey: ["food-budget", householdId],
    enabled: Boolean(householdId),
    queryFn: async () => {
      const { data, error } = await supabase.from("households").select("food_budget_week_inr").eq("id", householdId!).single();
      if (error) throw error;
      return (data as { food_budget_week_inr: number | null }).food_budget_week_inr;
    },
  });
}
