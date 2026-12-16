// Planning meals in the family app: the facts the suggestion engine reads, and small helpers.
import { useQuery } from "@tanstack/react-query";
import { rpc, useCookLinks, type CookLinkRow } from "./data";
import type { PlanningFacts, PlannedMeal } from "./engines";
import type { Household } from "./engines";
import { clock } from "./time";

export type Meal = "breakfast" | "lunch" | "dinner";
export const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "dinner"];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };

export interface PlanMeal extends PlannedMeal {
  id: string;
  eaters: number;
  guests: number;
}

export interface Facts extends PlanningFacts {
  meals: PlanMeal[];
}

/** Everything the suggestion engine needs. Read again whenever a screen opens, and every minute. */
export function usePlanningFacts(householdId: string | undefined) {
  return useQuery({
    queryKey: ["planning", householdId],
    enabled: Boolean(householdId),
    staleTime: 0,
    refetchInterval: 60_000, // the cook and the scheduler change meals too
    queryFn: () => rpc<Facts>("planning_facts", { p_household: householdId, p_date: null }),
  });
}

/** Which meals this home plans: the ones its cook makes, or lunch and dinner. */
export function plannedMeals(links: CookLinkRow[] | undefined): Meal[] {
  const active = (links ?? []).filter((l) => l.status === "active");
  const set = new Set<Meal>(active.flatMap((l) => l.meals as Meal[]));
  if (!set.size) return ["lunch", "dinner"];
  return MEAL_ORDER.filter((m) => set.has(m));
}

export function useMealsAndCook(householdId: string | undefined) {
  const links = useCookLinks(householdId);
  const active = (links.data ?? []).filter((l) => l.status === "active");
  return {
    meals: plannedMeals(links.data),
    cookFor: (meal: Meal) => active.find((l) => l.meals.includes(meal)) ?? null,
    loading: links.isLoading,
  };
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
}

/** "Mon 14" */
export function shortDay(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "UTC" });
}

/** "Monday, 14 December" */
export function longDay(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** When this meal must be decided before the cook chooses: "5:00 PM" or "10:00 PM the night before". */
export function cutoffText(home: Household, meal: Meal): string {
  if (home.cutoff_mode === "night_before" || meal === "breakfast") return `${clock(home.night_cutoff)} the night before`;
  return clock(meal === "lunch" ? home.lunch_cutoff : home.dinner_cutoff);
}

/** The meal in the plan for a date and meal, if any. */
export function mealAt(facts: Facts | undefined, date: string, meal: Meal): PlanMeal | undefined {
  return facts?.meals.find((m) => m.date === date && m.meal === meal);
}

/** The dish names in a planned meal, as written in the catalog. */
export function dishList(facts: Facts, m: Pick<PlannedMeal, "recipe_ids">): string[] {
  return m.recipe_ids.flatMap((rid) => {
    const r = facts.recipes.find((x) => x.id === rid);
    const d = r && facts.dishes.find((x) => x.id === r.dish_id);
    return d ? [d.name] : [];
  });
}

export function dishNames(facts: Facts, m: Pick<PlannedMeal, "recipe_ids">): string {
  const names = m.recipe_ids.map((rid) => {
    const r = facts.recipes.find((x) => x.id === rid);
    const d = r && facts.dishes.find((x) => x.id === r.dish_id);
    return d ? d.name : "";
  });
  return names.filter(Boolean).map((n, i) => (i === 0 ? n : n.toLowerCase())).join(", ");
}

export function youtube(search: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(search)}`;
}

export const AVOID_LABEL: Record<string, string> = {
  vegetarian: "veg only",
  eggetarian_ok: "eggs ok",
  no_egg: "no egg",
  jain: "Jain",
  no_onion_garlic: "no onion-garlic",
  no_beef: "no beef",
  no_pork: "no pork",
  gluten_free: "gluten free",
  dairy_free: "dairy free",
  nut_free: "no nuts",
};
