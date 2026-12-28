// Days and times, always in India time, and the cook's working days.
//
// Words used the same way everywhere (build spec, section 2):
//   cooking day     the day a meal is eaten
//   check visit     the cook's last visit before the cooking day. Usually the day before;
//                   Saturday's visit checks Monday when she is off on Sunday
//   check deadline  the time she arrives on the check visit

import type { CookSchedule, IsoDate, Weekday } from "../../../shared/src/index.ts";

const IST_OFFSET_MIN = 330;
export const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HINDI_DAYS = ["Ravivaar", "Somvaar", "Mangalvaar", "Budhvaar", "Guruvaar", "Shukravaar", "Shanivaar"];

/** India's calendar date and clock time for an instant. */
export function ist(now: Date): { date: IsoDate; time: string; weekday: Weekday } {
  const shifted = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const iso = shifted.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), weekday: WEEKDAYS[shifted.getUTCDay()]! };
}

export function addDays(date: IsoDate, n: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(date: IsoDate): Weekday {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

/** The instant of a clock time ("10:30") on an India date. */
export function atIst(date: IsoDate, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  return new Date(Date.parse(`${date}T00:00:00Z`) + ((h ?? 0) * 60 + (m ?? 0) - IST_OFFSET_MIN) * 60_000);
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Does the cook come on this day? A day marked off wins over one the home expected the cook on. */
export function isCookDay(date: IsoDate, s: CookSchedule): boolean {
  if (s.leave_dates.includes(date)) return false;
  return !s.days_off.includes(weekdayOf(date)) || !!s.extra_dates?.includes(date);
}

/** The first day after `after` that the cook comes, looking two weeks ahead. */
export function nextCookingDay(after: IsoDate, s: CookSchedule): IsoDate | null {
  for (let i = 1; i <= 14; i++) {
    const d = addDays(after, i);
    if (isCookDay(d, s)) return d;
  }
  return null;
}

/** The cook's last visit before a cooking day, at most a week back. */
export function checkVisitFor(cookingDay: IsoDate, s: CookSchedule): IsoDate | null {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(cookingDay, -i);
    if (isCookDay(d, s)) return d;
  }
  return null;
}

/** When the cook arrives on the check visit for this cooking day. Picks after this are late. */
export function checkDeadline(cookingDay: IsoDate, s: CookSchedule): Date | null {
  const visit = checkVisitFor(cookingDay, s);
  return visit ? atIst(visit, s.arrives_at) : null;
}

/** When she arrives on the cooking day itself: anything missing must be bought by then. */
export function neededBy(cookingDay: IsoDate, s: CookSchedule): Date {
  return atIst(cookingDay, s.arrives_at);
}

// ---------- Words ----------

export function dayName(date: IsoDate): string {
  return DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

export function shortDay(date: IsoDate): string {
  return dayName(date).slice(0, 3);
}

/** "10:30" -> "10:30 AM" */
export function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const hh = h ?? 0;
  const suffix = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(m ?? 0).padStart(2, "0")} ${suffix}`;
}

/** An instant as "Wed 10:30 AM", India time. The app never says "tomorrow" for a deadline. */
export function whenLabel(at: Date): string {
  const t = ist(at);
  return `${shortDay(t.date)} ${clock(t.time)}`;
}

/** The family's word for a day: "Today", "Tomorrow" is never used; a name is. */
export function dayLabel(date: IsoDate, today: IsoDate): string {
  return date === today ? "Today" : dayName(date);
}

/** The cook's word for a day: aaj, kal, or the day's Hindi name. */
export function hindiDay(date: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "aaj";
  if (diff === 1) return "kal";
  return HINDI_DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

export function hindiDayName(date: IsoDate): string {
  return HINDI_DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

export function mealWord(meal: string): string {
  return meal === "breakfast" ? "Breakfast" : meal === "lunch" ? "Lunch" : "Dinner";
}

export const MEAL_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2 };
