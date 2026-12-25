// One meal, one set of states (build spec, section 2). The app, the bot and the
// database all use these. A state is worked out from facts, never stored, so it
// can never drift from what actually happened.

import type { CookSchedule, HomeFacts, Ingredient, IsoDate, ListRow, Meal, MealRow, Missing } from "../../../shared/src/index.ts";
import { atIst, checkDeadline, dayLabel, ist, isCookDay, MEAL_ORDER, nextCookingDay, neededBy, whenLabel } from "../days/days.ts";

export type MealState =
  | "not_picked" // nothing chosen
  | "waiting_check" // picked before the deadline; the cook checks it on her visit
  | "check_yourself" // picked late, or she never checked: the family checks from the list
  | "all_there" // checked, nothing missing
  | "needs_buying" // checked, something to buy
  | "in_cart" // checked; what's missing is in the Zepto cart or ordered, not paid yet
  | "ready" // everything that was missing is bought
  | "with_cook" // she fetched today's menu
  | "cooking" // she tapped Shuru, or 30 minutes passed: locked
  | "cooked" // she tapped Ho gaya, or someone at home said it was cooked
  | "not_cooked" // someone at home said it wasn't cooked
  | "no_cooking"; // eating out, away, family cooks, cook on leave

/** A meal locks when she taps Shuru, or 30 minutes after she fetched today's menu. */
export const LOCK_AFTER_MS = 30 * 60_000;
/** She counts as "here now" for this long after her last message about the home. */
export const PRESENT_FOR_MS = 45 * 60_000;
/** A check sent and not answered for this long falls to the family. */
export const CHECK_UNANSWERED_MS = 3 * 3600_000;
/** After the deadline, a meal not yet checked waits this long for a late cook. */
const LATE_GRACE_MS = 60 * 60_000;

const t = (s: string | null) => (s ? Date.parse(s) : null);

export function isLocked(m: MealRow, now: Date): boolean {
  if (m.cooked_at || m.started_at) return true;
  const w = t(m.with_cook_at);
  return w !== null && now.getTime() >= w + LOCK_AFTER_MS;
}

export function cookPresent(f: Pick<HomeFacts, "last_cook_message_at">, now: Date): boolean {
  const last = t(f.last_cook_message_at);
  return last !== null && now.getTime() - last < PRESENT_FOR_MS;
}

/** Still to buy: not bought, and not already in the Zepto cart or an order. */
export const toBuy = (r: ListRow): boolean => !r.bought_at && !r.in_cart && !r.ordered;

/** Shopping rows that belong to this meal. */
export function rowsForMeal(m: Pick<MealRow, "date" | "meal">, list: ListRow[]): ListRow[] {
  return list.filter((r) => r.for_date === m.date && r.for_meals.includes(m.meal));
}

export interface StateContext {
  now: Date;
  schedule: CookSchedule | null;
  list: ListRow[];
  cookPresent: boolean;
}

export function mealState(m: MealRow, c: StateContext): MealState {
  if (m.no_cooking) return "no_cooking";
  if (m.cooked_at) return "cooked";
  if (m.not_cooked_at) return "not_cooked";
  if (isLocked(m, c.now)) return "cooking";
  if (m.with_cook_at && m.dishes.length) return "with_cook";
  if (!m.dishes.length) return "not_picked";

  const picked = t(m.picked_at) ?? 0;
  const checked = t(m.checked_at);
  if (checked !== null && checked >= picked) {
    const rows = rowsForMeal(m, c.list);
    if (rows.some(toBuy)) return "needs_buying";
    if (rows.some((r) => !r.bought_at)) return "in_cart";
    return rows.length ? "ready" : "all_there";
  }
  const sent = t(m.check_sent_at);
  if (sent !== null && sent >= picked) {
    return c.now.getTime() - sent < CHECK_UNANSWERED_MS ? "waiting_check" : "check_yourself";
  }
  // No cook, or she is not coming before this day: the family checks.
  if (!c.schedule) return "check_yourself";
  const deadline = checkDeadline(m.date, c.schedule);
  if (!deadline) return "check_yourself";
  const now = c.now.getTime();
  if (now <= deadline.getTime() || c.cookPresent) return "waiting_check";
  if (picked > deadline.getTime() || now > deadline.getTime() + LATE_GRACE_MS) return "check_yourself";
  return "waiting_check";
}

/** The main ingredients of a set of dishes, each once, in order. */
export function ingredientsOf(dishes: { ingredients: Ingredient[] }[]): Ingredient[] {
  const seen = new Set<string>();
  const out: Ingredient[] = [];
  for (const d of dishes) {
    for (const i of d.ingredients) {
      const key = i.item_id ?? i.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(i);
    }
  }
  return out;
}

export function sortMeals<T extends Pick<MealRow, "date" | "meal">>(meals: T[]): T[] {
  return [...meals].sort((a, b) => a.date.localeCompare(b.date) || (MEAL_ORDER[a.meal] ?? 0) - (MEAL_ORDER[b.meal] ?? 0));
}

/** Whether the cook makes this meal in this home (lunch and dinner when nothing is set). */
export function cooksMeal(f: Pick<HomeFacts, "schedule">, meal: Meal): boolean {
  const wanted: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  return wanted.includes(meal);
}

/**
 * The meal slots of a day: only the meals the cook makes, filled from the rows that exist.
 * A row for a meal the cook doesn't make (say lunch, in a dinner-only home) is never shown
 * to the family or sent to the cook.
 */
export function mealsOfDay(f: HomeFacts, date: IsoDate): MealRow[] {
  const wanted: Meal[] = f.schedule?.meals.length ? f.schedule.meals : ["lunch", "dinner"];
  const rows = f.meals.filter((m) => m.date === date);
  const slots = new Set<Meal>(wanted);
  return sortMeals(
    [...slots].map(
      (meal) =>
        rows.find((r) => r.meal === meal) ?? {
          id: "",
          date,
          meal,
          no_cooking: null,
          dishes: [],
          picked_at: null,
          picked_by: null,
          checked_at: null,
          checked_by: null,
          check_sent_at: null,
          with_cook_at: null,
          menu_sent_at: null,
          started_at: null,
          cooked_at: null,
        },
    ),
  );
}

/** The day the family should be picking for now: the next day the cook comes after today. */
export function nextDay(f: HomeFacts, now: Date): IsoDate {
  const today = ist(now).date;
  if (!f.schedule) return today;
  return nextCookingDay(today, f.schedule) ?? today;
}

// ---------- What the family sees ----------

export interface MealCard {
  meal: MealRow;
  state: MealState;
  title: string; // "Thursday lunch"
  line: string; // the one sentence under it
  locked: boolean;
  missing: ListRow[]; // still to buy for this meal
  ingredients: Ingredient[];
  askCooked: boolean; // after mealtime, nobody has said whether it was cooked: ask the home
  canUndoCooked: boolean; // someone at home answered today; they can take it back
}

/** When to ask "Was it cooked?" if nobody has said: a while after the meal. */
export function askCookedAt(m: Pick<MealRow, "date" | "meal">, schedule: CookSchedule | null): Date {
  const usual: Record<string, string> = { breakfast: "10:30", lunch: "14:30", dinner: "21:30" };
  let at = atIst(m.date, usual[m.meal] ?? "21:30");
  const visit = schedule ? (m.meal === "dinner" && schedule.second_arrives_at ? schedule.second_arrives_at : schedule.arrives_at) : null;
  if (visit) {
    const after = new Date(atIst(m.date, visit).getTime() + 2 * 3600_000);
    if (after > at) at = after;
  }
  return at;
}

const ASK_COOKED: MealState[] = ["waiting_check", "check_yourself", "all_there", "needs_buying", "in_cart", "ready", "with_cook", "cooking"];

/** Who stands behind a day's food: the person who approved it, or that it still needs an Approve. */
export function dayApproval(meals: MealRow[]): { by: string | null; waiting: boolean } | null {
  const food = meals.filter((m) => m.dishes.length && !m.no_cooking);
  if (!food.length) return null;
  if (food.some(needsApproval)) return { by: null, waiting: !food.some((m) => m.cooked_at || m.started_at) };
  const names = [...new Set(food.map((m) => m.approved_by).filter((x): x is string => Boolean(x)))];
  return names.length ? { by: listWords(names), waiting: false } : null;
}

/** The cook's last visit of today is over: an hour past its time, in case the cook is late. */
function visitsOver(s: CookSchedule | null, now: Date): boolean {
  const today = ist(now).date;
  if (!s || !isCookDay(today, s)) return false;
  const last = s.second_arrives_at && s.second_arrives_at > s.arrives_at ? s.second_arrives_at : s.arrives_at;
  return now.getTime() > atIst(today, last).getTime() + LATE_GRACE_MS;
}

export function mealCard(f: HomeFacts, m: MealRow, now: Date): MealCard {
  const today = ist(now).date;
  const cook = f.cook?.name ?? "Your cook";
  const ctx: StateContext = { now, schedule: f.schedule, list: f.list, cookPresent: cookPresent(f, now) };
  const state = mealState(m, ctx);
  const day = dayLabel(m.date, today);
  const title = m.date === today ? `Today's ${m.meal}` : `${day} ${m.meal}`;
  const deadline = f.schedule ? checkDeadline(m.date, f.schedule) : null;
  const rows = rowsForMeal(m, f.list);
  const missing = rows.filter(toBuy);
  const away = f.schedule && !isCookDay(m.date, f.schedule);
  let line: string;
  switch (state) {
    case "not_picked":
      if (away) line = f.schedule!.leave_dates.includes(m.date) ? `${cook} is on leave` : `${cook} is off`;
      else if (deadline && now < deadline) line = `Pick by ${whenLabel(deadline)} so ${cook} can check it`;
      else if (m.date === today && now >= askCookedAt(m, f.schedule)) line = "Nothing was picked";
      else line = "Not picked yet";
      break;
    case "waiting_check":
      line = ctx.cookPresent || (m.check_sent_at && Date.parse(m.check_sent_at) >= Date.parse(m.picked_at ?? "")) ? `${cook} is checking this now` : deadline ? `${cook} checks this on ${whenLabel(deadline)}` : `${cook} checks this on the next visit`;
      break;
    case "check_yourself":
      if (!f.cook) line = "Check these yourself";
      else if (away) line = `${cook} isn't coming before this. Check these yourself`;
      else if (m.check_sent_at) line = `${cook} didn't answer. Check these yourself`;
      else line = `${visitsOver(f.schedule, now) ? `${cook} has left for today` : "Not checked yet"}. Check these yourself`;
      break;
    case "all_there":
      line = `Everything is at home for ${m.date === today ? `today's ${m.meal}` : title}`;
      break;
    case "needs_buying": {
      const names = missing.map((r) => r.name);
      // The buy-by time is only worth saying while it is still ahead.
      const due = f.schedule ? neededBy(m.date, f.schedule) : null;
      const by = due && now < due ? whenLabel(due) : null;
      line = `${listWords(names)} ${names.length > 1 ? "are" : "is"} needed${by ? `. Buy by ${by}` : due ? " now" : ""}`;
      break;
    }
    case "in_cart": {
      const cart = rows.filter((r) => !r.bought_at && r.in_cart).map((r) => r.name);
      const ordered = rows.filter((r) => !r.bought_at && !r.in_cart && r.ordered).map((r) => r.name);
      const be = (n: string[]) => (n.length > 1 ? "are" : "is");
      line = [cart.length ? `${listWords(cart)} ${be(cart)} in your Zepto cart` : "", ordered.length ? `${listWords(ordered)} ${be(ordered)} ordered on Zepto, waiting for payment` : ""].filter(Boolean).join(". ");
      break;
    }
    case "ready": {
      const bought = rows.map((r) => r.name);
      line = `${listWords(bought)} ${bought.length > 1 ? "are" : "is"} bought. ${title} is sorted`;
      break;
    }
    case "with_cook":
      line = `${cook} has today's menu`;
      break;
    case "cooking":
      line = m.started_at ? `${cook} started at ${clockOf(m.started_at)}. This meal can't be changed now` : "On the stove. This meal can't be changed now";
      break;
    case "cooked":
      line = m.cooked_by ? `Cooked · ${m.cooked_by} said so at ${clockOf(m.cooked_at!)}` : `Cooked · ${cook} said done at ${clockOf(m.cooked_at!)}`;
      break;
    case "not_cooked":
      line = `Not cooked · ${m.not_cooked_by ?? "Someone at home"} said so at ${clockOf(m.not_cooked_at!)}`;
      break;
    case "no_cooking":
      line = noCookingWords(m.no_cooking!, cook);
      break;
  }
  const askCooked = m.date === today && m.dishes.length > 0 && ASK_COOKED.includes(state) && now >= askCookedAt(m, f.schedule);
  const answered = m.cooked_by ? m.cooked_at : m.not_cooked_at;
  const canUndoCooked = Boolean(answered && (m.cooked_by || m.not_cooked_at) && ist(new Date(answered)).date === today);
  return { meal: m, state, title, line, locked: isLocked(m, now) || state === "not_cooked", missing, ingredients: ingredientsOf(m.dishes), askCooked, canUndoCooked };
}

export function noCookingWords(reason: string, cook: string): string {
  switch (reason) {
    case "eating_out":
      return "No cooking: eating out";
    case "away":
      return "No cooking: we're away";
    case "cook_leave":
      return `No cooking: ${cook} is on leave`;
    default:
      return "No cooking: we'll cook ourselves";
  }
}

function clockOf(iso: string): string {
  const time = ist(new Date(iso)).time;
  const [h, m] = time.split(":").map(Number);
  return `${(h ?? 0) % 12 || 12}:${String(m).padStart(2, "0")} ${(h ?? 0) >= 12 ? "PM" : "AM"}`;
}

export function listWords(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Turn a missing list into shopping rows for a cooking day: which meals each item is for. */
export function missingForDay(meals: MealRow[], missing: Missing[]): (Missing & { for_meals: Meal[] })[] {
  return missing.map((x) => {
    const key = x.item_id ?? x.name.toLowerCase();
    const forMeals = meals
      .filter((m) => m.dishes.some((d) => d.ingredients.some((i) => (i.item_id ?? i.name.toLowerCase()) === key)))
      .map((m) => m.meal);
    return { ...x, for_meals: forMeals.length ? forMeals : meals.map((m) => m.meal) };
  });
}

/**
 * The day the family should pick for now: always two cooking days ahead, so the cook checks it
 * on her visit the day before. On the first day that means two days to plan (tomorrow, which
 * the family checks itself if she has already been, and the day after); from then on only the
 * day after. On Monday that is Wednesday, morning or evening; Saturday's visit checks Monday
 * when she is off on Sunday, so on Friday it is Monday.
 */
export function pickDay(f: HomeFacts, now: Date): IsoDate {
  const today = ist(now).date;
  if (!f.schedule) return today;
  const first = nextCookingDay(today, f.schedule);
  if (!first) return today;
  return nextCookingDay(first, f.schedule) ?? first;
}

/** The cooking days to have planned by now, in order: the next one up to the pick day. */
export function planDays(f: HomeFacts, now: Date): IsoDate[] {
  const today = ist(now).date;
  if (!f.schedule) return [today];
  const last = pickDay(f, now);
  const out: IsoDate[] = [];
  let d = nextCookingDay(today, f.schedule);
  while (d && d <= last) {
    out.push(d);
    d = nextCookingDay(d, f.schedule);
  }
  return out.length ? out : [last];
}

/** Can the cook still check this day's ingredients on a visit before it? */
export function cookCanCheck(f: HomeFacts, date: IsoDate, now: Date): boolean {
  if (!f.schedule || !f.cook?.phone) return false;
  const deadline = checkDeadline(date, f.schedule);
  return Boolean(deadline && (deadline > now || (cookPresent(f, now) && ist(deadline).date === ist(now).date)));
}

export interface DayCards {
  date: IsoDate;
  label: string;
  cards: MealCard[];
  deadline: Date | null;
}

/** Is today sorted, and is the next cooking day picked and checked? */
export interface HomeSummary {
  today: MealCard[];
  soon: DayCards[]; // cooking days before the pick day (tomorrow, usually)
  next: DayCards; // the day to pick for now
  headline: string;
}

/** Food planned but not yet approved: picking alone never approves, only the Approve tap does. */
export function needsApproval(m: MealRow): boolean {
  return m.dishes.length > 0 && !m.no_cooking && !m.approved_by_id && !m.checked_at && !m.cooked_at;
}

/** "Buy Paneer", or "Buy 16 things for Thursday" once the names would fill the screen. The list has them all. */
function buyWords(cards: MealCard[], today: IsoDate): string {
  const names = [...new Set(cards.flatMap((c) => c.missing.map((r) => r.name)))];
  if (names.length <= 3) return `Buy ${listWords(names)}`;
  const days = [...new Set(cards.map((c) => c.meal.date))].sort().map((d) => (d === today ? "today" : dayLabel(d, today)));
  return `Buy ${names.length} things for ${listWords(days)}`;
}

export function homeSummary(f: HomeFacts, now: Date): HomeSummary {
  const today = ist(now).date;
  const nd = pickDay(f, now);
  const day = (date: IsoDate): DayCards => ({
    date,
    label: dayLabel(date, today),
    cards: mealsOfDay(f, date).map((m) => mealCard(f, m, now)),
    deadline: f.schedule ? checkDeadline(date, f.schedule) : null,
  });
  const todayCards = mealsOfDay(f, today).map((m) => mealCard(f, m, now));
  const soon: DayCards[] = [];
  if (f.schedule) {
    let d = nextCookingDay(today, f.schedule);
    while (d && d < nd) {
      soon.push(day(d));
      d = nextCookingDay(d, f.schedule);
    }
  }
  const next = day(nd);
  const cook = f.cook?.name ?? "your cook";
  const all = [...todayCards, ...soon.flatMap((s) => s.cards), ...next.cards];
  const toBuy = all.filter((c) => c.state === "needs_buying");
  const soonUnpicked = soon.flatMap((s) => s.cards).filter((c) => c.state === "not_picked" && isCookDay(c.meal.date, f.schedule!));
  const yours = [...soon.flatMap((s) => s.cards), ...next.cards].filter((c) => c.state === "check_yourself" || (soonUnpicked.includes(c) && !cookCanCheck(f, c.meal.date, now)));
  const early = soonUnpicked.find((c) => cookCanCheck(f, c.meal.date, now));
  const unpicked = next.cards.filter((c) => c.state === "not_picked");
  // The food waits for someone in the home to pick it and tap Approve (if nobody does, the cook still gets it).
  const waiting = [...soon.flatMap((s) => s.cards), ...next.cards].find((c) => !c.locked && needsApproval(c.meal));
  let headline: string;
  if (toBuy.length) headline = buyWords(toBuy, today);
  else if (waiting) headline = `${waiting.meal.suggested ? "Pick" : "Approve"} ${dayLabel(waiting.meal.date, today)}'s food`;
  else if (yours.length) headline = yours[0]!.state === "not_picked" ? `Pick ${dayLabel(yours[0]!.meal.date, today)}'s food and check it yourself` : `Check ${dayLabel(yours[0]!.meal.date, today)}'s ingredients yourself`;
  else if (early) headline = `Pick ${dayLabel(early.meal.date, today)}'s food by ${whenLabel(checkDeadline(early.meal.date, f.schedule!)!)}`;
  else if (unpicked.length && next.deadline && now < next.deadline) headline = `Pick ${next.label}'s food by ${whenLabel(next.deadline)}`;
  else if (unpicked.length) headline = `Pick ${next.label}'s food`;
  else if (next.cards.every((c) => ["all_there", "ready", "no_cooking"].includes(c.state))) headline = `${next.label} is sorted`;
  else headline = `${next.label} is picked. ${cook[0]!.toUpperCase()}${cook.slice(1)} checks it next`;
  return { today: todayCards, soon, next, headline };
}
