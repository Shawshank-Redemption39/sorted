// Home, built around two questions: what are we eating next, and does anything need me?
//
// Home looks at today and the next day the cook comes, and no further. Later days are planned
// in Week. (The old Home asked for a further day the moment one was approved: on Thursday it
// asked for Saturday, above tonight's dinner. The owner: "This can't happen on today but should
// happen in week.") `pickDay` still plans two days ahead for Week and the bot; Home doesn't use it.
//
// One exception, the owner's: "If it's going to be the first time the customer comes on, then they
// have to do it for 2 days, and after that they only have to do it for 1 day." A brand-new home's
// first plan covers two cooking days (setup ends on "Plan Tue and Wed"), so Home is told those
// days in `firstDays` and asks about them too, until they pass.

import type { HomeEvent, HomeFacts, IsoDate, Meal, MealRow } from "../../../shared/src/index.ts";
import { checkDeadline, clock, dayName, ist, isCookDay, mealWord, whenLabel } from "../days/days.ts";
import { askCookedAt, cookCanCheck, listWords, mealCard, mealsOfDay, needsApproval, nextDay, planDays, type MealCard, type MealState } from "./meals.ts";

export type HomeTone = "go" | "wait" | "act" | "off";

/** One meal on Home: the big card when it is the next one, a small tile otherwise. */
export interface HomeMeal {
  card: MealCard;
  today: boolean;
  kicker: string; // "Tonight · 6:30 PM", "Friday · Dinner"
  short: string; // the tile's label: "Dinner", "Fri dinner"
  word: string; // one word on where it stands: "Cooked", "6:30 PM", "Needs OK", "To buy", "Sorted"
  tone: HomeTone;
}

export type HomeAskKind = "cooked" | "pick" | "approve" | "check" | "buy";

/** One thing Home asks of the family. Only ever about today or the next cooking day. */
export interface HomeAsk {
  kind: HomeAskKind;
  date: IsoDate;
  meal: Meal | null; // the meal to open first ("cooked" and "pick"); null for a whole day
  when: string; // "today", "Friday"
  title: string;
  sub: string;
  action: string; // the button's word; "cooked" has Yes and No instead
}

export interface HomePlan {
  meals: HomeMeal[]; // today's, then the next cooking day's
  hero: number; // which of them is next: the first of today's still to come, else the next day's first
  nextDate: IsoDate | null; // the next cooking day, when it isn't today
  asks: HomeAsk[]; // most urgent first
  calm: { title: string; sub: string } | null; // what to say when nothing needs anyone
}

const DONE: MealState[] = ["cooked", "not_cooked", "no_cooking"];
const SETTLED: MealState[] = ["all_there", "ready", "waiting_check", "with_cook", "cooking", "cooked", "no_cooking", "in_cart"];

/** When the cook comes to make this meal, as "6:30 PM"; null when Sorted doesn't know. */
function visitClock(f: HomeFacts, meal: Meal): string | null {
  const s = f.schedule;
  if (!s) return null;
  if (meal !== "dinner") return clock(s.arrives_at);
  if (s.second_arrives_at) return clock(s.second_arrives_at);
  // One visit a day: it is dinner's time only when she comes in the afternoon or evening.
  return s.arrives_at >= "15:00" ? clock(s.arrives_at) : null;
}

function wordFor(f: HomeFacts, c: MealCard, today: boolean, now: Date): { word: string; tone: HomeTone } {
  const off = f.schedule ? !isCookDay(c.meal.date, f.schedule) : false;
  switch (c.state) {
    case "cooked":
      return { word: "Cooked", tone: "go" };
    case "not_cooked":
      return { word: "Not cooked", tone: "off" };
    case "no_cooking":
      return { word: "No cooking", tone: "off" };
    case "cooking":
      return { word: "Cooking", tone: "go" };
    case "not_picked":
      if (off) return { word: "Cook off", tone: "off" };
      // A meal whose time has gone by with nothing picked is over, not something to pick.
      return today && now >= askCookedAt(c.meal, f.schedule) ? { word: "Not picked", tone: "off" } : { word: "Pick", tone: "act" };
    case "needs_buying":
      return { word: "To buy", tone: "act" };
    case "check_yourself":
      return needsApproval(c.meal) ? { word: "Needs OK", tone: "act" } : { word: "Check", tone: "act" };
    case "in_cart":
      return { word: "In cart", tone: "wait" };
    default:
      // Picked and on its way: waiting for the cook's check, checked, bought, or with the cook.
      if (!c.locked && needsApproval(c.meal)) return { word: "Needs OK", tone: "act" };
      if (today) return { word: visitClock(f, c.meal.meal) ?? "Planned", tone: "go" };
      return c.state === "waiting_check" ? { word: "Approved", tone: "go" } : { word: "Sorted", tone: "go" };
  }
}

function homeMeal(f: HomeFacts, c: MealCard, todayDate: IsoDate, now: Date): HomeMeal {
  const today = c.meal.date === todayDate;
  const at = visitClock(f, c.meal.meal);
  const name = mealWord(c.meal.meal);
  const kicker = today ? `${c.meal.meal === "dinner" ? "Tonight" : `Today's ${c.meal.meal}`}${at && !DONE.includes(c.state) ? ` · ${at}` : ""}` : `${dayName(c.meal.date)} · ${name}`;
  return { card: c, today, kicker, short: today ? name : `${dayName(c.meal.date).slice(0, 3)} ${c.meal.meal}`, ...wordFor(f, c, today, now) };
}

const dishWords = (cards: MealCard[]) =>
  cards
    .filter((c) => c.meal.dishes.length && !c.meal.no_cooking)
    .map((c) => c.meal.dishes.map((d) => d.name).join(", "))
    .join(" · ");

/** The one thing a day needs next, if anything: pick, then approve, then check, then buy. */
function dayAsk(f: HomeFacts, date: IsoDate, cards: MealCard[], todayDate: IsoDate, now: Date): HomeAsk | null {
  const when = date === todayDate ? "today" : dayName(date);
  const cook = f.cook?.name ?? "Your cook";
  const cookDay = f.schedule ? isCookDay(date, f.schedule) : true;
  // Today's meals whose time has gone by with nothing agreed are over: nothing to pick or approve.
  const over = (c: MealCard) => date === todayDate && now >= askCookedAt(c.meal, f.schedule) && (!c.meal.dishes.length || needsApproval(c.meal));
  const open = cards.filter((c) => !c.locked && !DONE.includes(c.state) && !over(c));
  // Nothing picked: worth asking until that meal's time has passed.
  const empty = open.filter((c) => !c.meal.dishes.length && !c.meal.checked_at && cookDay && (date !== todayDate || now < askCookedAt(c.meal, f.schedule)));
  const unapproved = open.filter((c) => needsApproval(c.meal));
  const hers = cookCanCheck(f, date, now);
  const deadline = f.schedule ? checkDeadline(date, f.schedule) : null;
  const checks = hers && deadline ? `${cook} checks it ${whenLabel(deadline)}` : "You check the ingredients";
  if (empty.length || unapproved.length) {
    const toPick = empty.length > 0 || unapproved.some((c) => c.meal.suggested);
    const idea = dishWords(unapproved.filter((c) => c.meal.suggested));
    const first = (toPick ? empty[0] ?? unapproved.find((c) => c.meal.suggested) : unapproved[0])!.meal.meal;
    return toPick
      ? { kind: "pick", date, meal: first, when, title: `Pick ${when}'s food`, sub: idea ? `Sorted's idea: ${idea}` : checks, action: "Pick" }
      : { kind: "approve", date, meal: null, when, title: `Approve ${when}'s food`, sub: dishWords(unapproved) || checks, action: "Review" };
  }
  if (open.some((c) => c.state === "check_yourself")) {
    return { kind: "check", date, meal: null, when, title: `Check ${when}'s ingredients`, sub: "See what's at home and what to buy", action: "Check" };
  }
  const names = [...new Set(open.filter((c) => c.state === "needs_buying").flatMap((c) => c.missing.map((r) => r.name)))];
  if (names.length) {
    const title = names.length === 1 ? `Buy ${names[0]}` : `Buy ${names.length} things`;
    return { kind: "buy", date, meal: null, when, title, sub: `${names.length <= 3 ? listWords(names) : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`} for ${when}`, action: "See list" };
  }
  return null;
}

/** A new home's first plan: the two cooking days after it was made (setup's "Plan Tue and Wed"),
 *  for as long as they are still ahead. The same for every member, on every phone. */
export function firstPlanDays(f: HomeFacts, now: Date): IsoDate[] {
  const made = f.household.created_at;
  if (!made) return [];
  const today = ist(now).date;
  return planDays(f, new Date(made)).filter((d) => d > today);
}

export function homePlan(f: HomeFacts, now: Date, firstDays: IsoDate[] = []): HomePlan {
  const todayDate = ist(now).date;
  const next = nextDay(f, now);
  const nextDate = next !== todayDate ? next : null;
  const cardsOf = (date: IsoDate) => mealsOfDay(f, date).map((m) => mealCard(f, m, now));
  // Today's meals show when there is food on them or the cook comes today; a day off with nothing picked stays out.
  const cookToday = f.schedule ? isCookDay(todayDate, f.schedule) : true;
  const todayCards = cardsOf(todayDate).filter((c) => cookToday || c.meal.dishes.length > 0 || c.meal.no_cooking);
  const nextCards = nextDate ? cardsOf(nextDate) : [];
  // A new home's first plan: the other days it was asked to plan, while they are still ahead.
  const more = [...new Set(firstDays)].filter((d) => d > todayDate && d !== nextDate).sort();
  const moreCards = more.map((d) => ({ date: d, cards: cardsOf(d) }));
  const meals = [...todayCards, ...nextCards, ...moreCards.flatMap((m) => m.cards)].map((c) => homeMeal(f, c, todayDate, now));

  // Next is the first of today's meals still to come: planned and not over, or empty with time left to pick it.
  const toCome = (m: HomeMeal) => !DONE.includes(m.card.state) && !m.card.askCooked && (m.card.meal.dishes.length > 0 || (m.card.state === "not_picked" && m.tone === "act" && now < askCookedAt(m.card.meal, f.schedule)));
  let hero = meals.findIndex((m) => m.today && toCome(m));
  if (hero < 0) hero = meals.findIndex((m) => !m.today);
  if (hero < 0) hero = Math.max(0, meals.length - 1);

  const asks: HomeAsk[] = [];
  for (const c of todayCards.filter((c) => c.askCooked)) {
    asks.push({ kind: "cooked", date: todayDate, meal: c.meal.meal, when: "today", title: `Was ${c.meal.meal} cooked?`, sub: c.meal.dishes.map((d) => d.name).join(", "), action: "Yes" });
  }
  const t = dayAsk(f, todayDate, todayCards, todayDate, now);
  const n = nextDate ? dayAsk(f, nextDate, nextCards, todayDate, now) : null;
  const later = moreCards.map((m) => dayAsk(f, m.date, m.cards, todayDate, now));
  // While a new home's first plan is open, its days come first: setup just said "Plan Fri and Sat".
  const firstOpen = firstDays.some((d) => d > todayDate);
  for (const a of firstOpen ? [n, ...later, t] : [t, n, ...later]) if (a) asks.push(a);

  let calm: HomePlan["calm"] = null;
  if (!asks.length) {
    const cook = f.cook?.name ?? "Your cook";
    const about = nextDate && nextCards.some((c) => c.meal.dishes.length || c.meal.no_cooking) ? nextCards : todayCards;
    const day = about === nextCards ? dayName(nextDate!) : "Today";
    const planned = about.filter((c) => c.meal.dishes.length || c.meal.no_cooking);
    if (!planned.length) calm = { title: "Nothing needs you", sub: "Plan later days in Week" };
    else if (planned.every((c) => SETTLED.includes(c.state))) {
      const deadline = about === nextCards && f.schedule ? checkDeadline(nextDate!, f.schedule) : null;
      const waits = planned.some((c) => c.state === "waiting_check");
      const cart = planned.some((c) => c.state === "in_cart");
      calm = {
        title: `${day} is sorted`,
        sub: cart ? "What's missing is in your Zepto cart" : waits && deadline && deadline > now ? `${cook} checks it ${whenLabel(deadline)}` : about === nextCards ? "Everything is at home" : dishWords(planned.filter((c) => !DONE.includes(c.state))) || "All done for today",
      };
    } else calm = { title: "Nothing needs you", sub: "Plan later days in Week" };
  }
  return { meals, hero, nextDate, asks, calm };
}

// ---------- What the cook said about the dishes ----------

/** Sides every cook knows (roti, rice, salad): never asked about one by one. */
export const isEverydaySide = (name: string) => /^(roti|chapati|phulka|plain paratha|rice|steamed rice|plain rice|chawal|salad|kachumber|raita|boondi raita|curd|dahi|papad|achar|pickle)$/i.test(name.trim());

/** The dishes of a meal the cook is asked about by name. */
export const dishesToConfirm = <D extends { name: string }>(dishes: D[]): D[] => dishes.filter((d) => !isEverydaySide(d.name));

/** The cook said yes to every dish of this meal by name, and none has changed since. */
export function cookConfirmed(m: Pick<MealRow, "dishes">): boolean {
  const ask = dishesToConfirm(m.dishes);
  return ask.length > 0 && ask.every((d) => !!d.confirmed_at);
}

/**
 * The cook said today that a dish wasn't clear, and hasn't said yes to that dish since.
 * Stays on Home for the day, so it is seen by whoever opens the app later.
 */
export function cookUnsure(f: HomeFacts, now: Date): HomeEvent | null {
  const today = ist(now).date;
  const mark = " wasn't sure about ";
  return (
    (f.events ?? [])
      .filter((x) => x.kind === "cook_unsure" && ist(new Date(x.created_at)).date === today)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      // It stays until that dish gets the cook's yes or a meal with it is cooked; a yes to another dish doesn't clear it.
      .find((e) => {
        const dish = e.title.includes(mark) ? e.title.slice(e.title.indexOf(mark) + mark.length) : null;
        const since = Date.parse(e.created_at);
        const yes = (d: { confirmed_at?: string | null }) => !!d.confirmed_at && Date.parse(d.confirmed_at) > since;
        if (dish === null) return !f.meals.some((m) => m.dishes.some(yes));
        const withDish = f.meals.filter((m) => m.dishes.some((d) => d.name === dish));
        // Gone once any dish of that name got a yes after it, a meal with it was cooked after it, or it is on no meal still to cook.
        if (withDish.some((m) => m.dishes.some((d) => d.name === dish && yes(d)))) return false;
        if (withDish.some((m) => m.cooked_at && Date.parse(m.cooked_at) > since)) return false;
        return withDish.some((m) => m.date >= today && !m.cooked_at);
      }) ?? null
  );
}

/**
 * Words from the cook that Sorted couldn't turn into list items, today, oldest first: each is kept on Home until it is read.
 * So is something read back as missing and never answered, until the cook settles it.
 */
export function cookNotes(f: HomeFacts, now: Date): HomeEvent[] {
  const today = ist(now).date;
  const settles = ["check_missing", "check_ok", "ran_out", "cook_corrected"];
  const settled = (e: HomeEvent) => f.events.some((x) => settles.includes(x.kind) && Date.parse(x.created_at) > Date.parse(e.created_at));
  return (f.events ?? []).filter((x) => (x.kind === "cook_note" || (x.kind === "cook_unconfirmed" && !settled(x))) && ist(new Date(x.created_at)).date === today).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** The cook made another day's food today: the latest such update, kept on Home and Week for the day. */
export function swappedToday(f: HomeFacts, now: Date): HomeEvent | null {
  const today = ist(now).date;
  return (f.events ?? []).filter((x) => x.kind === "meals_swapped" && ist(new Date(x.created_at)).date === today).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}
