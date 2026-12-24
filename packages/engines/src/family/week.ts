// The week, the Table and what was eaten: plain rules for the family's tabs.

import type { DishFeedback, HomeFacts, IsoDate, Meal, MealNote, MealRow, Rating } from "../../../shared/src/index.ts";
import { addDays, weekdayOf } from "../days/days.ts";

/** The Monday on or before a date. Weeks are approved Monday to Sunday. */
export function weekStart(date: IsoDate): IsoDate {
  const back = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 }[weekdayOf(date)];
  return addDays(date, -back);
}

export function weekDays(start: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** How many eat a meal, as the database worked it out. A meal nobody has picked yet isn't in the
 *  database, so there it is the home's usual number with the day's guests and people out. */
export function peopleFor(f: HomeFacts, m: Pick<MealRow, "people"> & Partial<Pick<MealRow, "date" | "meal">>): number {
  if (m.people != null || !m.date || !m.meal) return m.people ?? f.household.eaters;
  const notes = notesFor(f, m.date, m.meal);
  return Math.max(1, f.household.eaters - notes.filter((n) => n.kind === "out").length + notes.reduce((n, x) => n + (x.kind === "guest" ? x.count : 0), 0));
}

/** The notes for one meal, and a short line: "Arjun is out · dinner for 3". */
export function notesFor(f: HomeFacts, date: IsoDate, meal: Meal): MealNote[] {
  return (f.notes ?? []).filter((n) => n.date === date && n.meal === meal);
}

export function notesLine(notes: MealNote[], people: number, meal: Meal): string | null {
  if (!notes.length) return null;
  const bits = notes.map((n) =>
    n.kind === "out" ? `${n.by ?? "Someone"} is out` : n.kind === "guest" ? `${n.count} guest${n.count > 1 ? "s" : ""}` : `keep food for ${n.by ?? "someone"}`,
  );
  return `${bits.join(", ")} · ${meal} for ${people}`;
}

export interface Tally {
  loved: number;
  fine: number;
  not_again: number;
  mine: Rating | null;
}

/** The taps on one dish after a meal, and this person's own. */
export function tally(feedback: DishFeedback[] | undefined, mealId: string, position: number, me: string | null | undefined): Tally {
  const rows = (feedback ?? []).filter((x) => x.meal_id === mealId && x.position === position);
  return {
    loved: rows.filter((x) => x.rating === "loved").length,
    fine: rows.filter((x) => x.rating === "fine").length,
    not_again: rows.filter((x) => x.rating === "not_again").length,
    mine: rows.find((x) => x.member_id === me)?.rating ?? null,
  };
}

/** Cooked meals from yesterday and today that this person hasn't rated every dish of yet. */
export function mealsToRate(f: HomeFacts, today: IsoDate): MealRow[] {
  const me = f.me?.id;
  return f.meals.filter(
    (m) => m.cooked_at && (m.date === today || m.date === addDays(today, -1)) && m.dishes.some((d) => !tally(f.feedback, m.id, d.position, me).mine),
  );
}

/** The key a dish goes by in changes and feedback: "d:rajma" or "h:<id>". */
export function dishKey(d: { dish_id: string | null; home_dish_id: string | null }): string {
  return d.dish_id ? `d:${d.dish_id}` : `h:${d.home_dish_id}`;
}
