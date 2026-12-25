// The one thing the home does next. The owner: "I want the user to see the action he needs to do
// only: select meal, place order. The flow should be super simple."
//
// Today asks for a single step at a time, for the soonest meal that still needs someone:
//   pick    nothing is chosen for it yet (or only Sorted's idea is): "What's for dinner?"
//   order   it is chosen, and something has to be bought or looked at
//   pay     what was missing is in the Zepto cart, not paid yet
//   calm    nothing: the next meal is on its way
// Everything else (requests, the week, money) lives behind one button, never on this screen.

import type { HomeFacts, Ingredient, IsoDate, ListRow, Meal, MealRow } from "../../../shared/src/index.ts";
import { clock, dayName, ist } from "../days/days.ts";
import { kitchenLines } from "../family/kitchen.ts";
import { homePlan, type HomeMeal } from "./home.ts";
import { mealsOfDay, needsApproval, rowsForMeal, toBuy } from "./meals.ts";

export type NextStep =
  | { kind: "pick"; meal: MealRow; what: string }
  | { kind: "order"; meal: MealRow; what: string }
  | { kind: "pay"; meal: MealRow; what: string }
  | { kind: "calm"; meal: MealRow | null; what: string; at: string | null; cooking: boolean };

/** "lunch" or "dinner" today, "Saturday lunch" on another day. */
export const mealWhat = (date: IsoDate, meal: Meal, now: Date): string => (date === ist(now).date ? meal : `${dayName(date)} ${meal}`);

/** Someone chose this meal: Sorted's own idea doesn't count. */
const chosen = (m: MealRow) => m.dishes.length > 0 && !m.suggested;

export function nextStep(f: HomeFacts, now: Date, firstDays: IsoDate[] = []): NextStep {
  const plan = homePlan(f, now, firstDays);
  const today = ist(now).date;
  const what = (m: MealRow) => mealWhat(m.date, m.meal, now);
  // Still to come, and still open to change.
  const ahead = plan.meals.filter((x) => !x.card.locked && !x.card.askCooked && !["cooked", "not_cooked", "no_cooking", "cooking", "with_cook"].includes(x.card.state));
  let pay: MealRow | null = null;
  for (const x of ahead) {
    const m = x.card.meal;
    if (!m.dishes.length) {
      if (x.tone === "act") return { kind: "pick", meal: m, what: what(m) };
      continue; // the cook is off, or the time to pick it has gone by
    }
    if (m.suggested && needsApproval(m)) return { kind: "pick", meal: m, what: what(m) };
    const rows = rowsForMeal(m, f.list);
    if (["check_yourself", "needs_buying"].includes(x.card.state) || rows.some(toBuy)) return { kind: "order", meal: m, what: what(m) };
    if (rows.some((r) => !r.bought_at && r.in_cart)) {
      if (m.date === today) return { kind: "pay", meal: m, what: what(m) };
      pay ??= m;
      continue;
    }
    // Chosen by someone, with the rest of its day chosen too, but nobody has said yes to the day.
    if (needsApproval(m) && mealsOfDay(f, m.date).every((o) => o.no_cooking || chosen(o))) return { kind: "order", meal: m, what: what(m) };
  }
  if (pay) return { kind: "pay", meal: pay, what: what(pay) };
  const next = plan.meals[plan.hero];
  const m = next && next.card.meal.dishes.length && !["cooked", "not_cooked", "no_cooking"].includes(next.card.state) ? next.card.meal : null;
  return { kind: "calm", meal: m, what: m ? what(m) : "", at: m ? visitAt(f, m.meal) : null, cooking: next?.card.state === "cooking" };
}

function visitAt(f: HomeFacts, meal: Meal): string | null {
  const s = f.schedule;
  if (!s) return null;
  if (meal === "dinner") return s.second_arrives_at ? clock(s.second_arrives_at) : s.arrives_at >= "15:00" ? clock(s.arrives_at) : null;
  return clock(s.arrives_at);
}

// ---------- What a meal needs ----------

/** need: to buy. cart: on Zepto already. home: Sorted has a reason to believe it is in the kitchen. */
export interface NeedLine {
  key: string;
  item: Ingredient;
  where: "need" | "cart" | "home";
  row: ListRow | null; // its line on the shopping list, when it has one
}

/** What was seen in the kitchen longer ago than this may well be finished. */
const SEEN_FOR_MS = 10 * 86_400_000;
export const itemKey = (i: { item_id: string | null; name: string }): string => (i.item_id ?? i.name).toLowerCase();

/**
 * A meal's ingredients, each to buy, on Zepto already, or at home. Sorted says "at home" only when it
 * heard so (the cook saw it, someone bought it, it was cooked with lately); anything else is to buy
 * until the person taps it away.
 */
export function needLines(f: HomeFacts, m: Pick<MealRow, "date" | "meal" | "checked_at" | "picked_at">, ingredients: Ingredient[], now: Date): NeedLine[] {
  const known = new Map(kitchenLines(f, now).map((l) => [l.key.toLowerCase(), l]));
  // Looked at since it was picked: whatever isn't on the list for it is there.
  const checked = Boolean(m.checked_at && Date.parse(m.checked_at) >= Date.parse(m.picked_at ?? m.checked_at));
  const seen = new Set<string>();
  const out: NeedLine[] = [];
  for (const item of ingredients) {
    const key = itemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    const row = f.list.find((r) => !r.bought_at && itemKey(r) === key) ?? null;
    const k = known.get(key);
    const home = !row && (checked || (k?.status === "have" && now.getTime() - k.at < SEEN_FOR_MS));
    out.push({ key, item, row, where: row ? (row.in_cart || row.ordered ? "cart" : "need") : home ? "home" : "need" });
  }
  const order = { need: 0, cart: 1, home: 2 };
  return out.sort((a, b) => order[a.where] - order[b.where]);
}

export type { HomeMeal };
