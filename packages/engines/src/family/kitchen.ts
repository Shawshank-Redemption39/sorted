// The Kitchen page: what Sorted can honestly say about what is at home, and where it heard it.
// Nothing is counted by hand. The diary (kitchen_facts) is worked out by ../kitchen; this turns each
// item into a line with its source, so it never claims more than it knows. Amounts are Sorted's
// private guess and are never shown.

import type { HomeFacts, IsoDate } from "../../../shared/src/index.ts";
import { addDays, dayName, daysBetween, ist } from "../days/days.ts";
import { kitchenKey, stockNow, type KitchenFacts, type Stock, type StockStatus } from "../kitchen/stock.ts";

export type KitchenStatus = StockStatus | "needed";

export interface KitchenLine {
  key: string;
  name: string;
  status: KitchenStatus;
  source: string; // "Rekha said it ran out · Tuesday", "Zepto · yesterday"
  at: number; // when Sorted heard it, for ordering
}

const clean = (name: string) => name.replace(/ \(.*\)$/, "");
/** An older thing not heard of for this long, that fresh food can't have survived, is left off the page. */
const FORGET_FRESH_DAYS = 14;

export function kitchenLines(f: HomeFacts, k: KitchenFacts, now: Date): KitchenLine[] {
  const today = ist(now).date;
  const cook = f.cook?.name ?? "Your cook";
  const when = (iso: string) => relDay(ist(new Date(iso)).date, today);
  const stock = stockNow(k, now);
  const heard = new Set(stock.map((s) => s.key));

  const lines = stock
    .filter((s) => !s.item?.everyday || s.proof.what !== "used") // salt used in a dish says nothing worth a line
    .filter((s) => !(s.status === "not_sure" && s.item?.keeps_days && daysBetween(ist(new Date(s.last.at)).date, today) > FORGET_FRESH_DAYS))
    .map((s) => ({ key: s.key, name: clean(s.name), status: s.status, source: sourceOf(s, cook, when), at: Date.parse(s.last.at) }) satisfies KitchenLine);

  // Coming meals: anything nobody has said a word about yet.
  const needed = new Map<string, KitchenLine>();
  for (const n of k.needs) {
    const key = kitchenKey(n);
    if (heard.has(key) || needed.has(key) || k.items.find((i) => i.id === n.item_id)?.everyday) continue;
    if (!f.meals.some((m) => m.date === n.date && m.meal === n.meal && m.dishes.some((d) => d.ingredients.some((i) => kitchenKey(i) === key)))) continue; // everyday masalas aren't listed on a dish
    needed.set(key, { key, name: clean(n.name), status: "needed", source: `Needed for ${n.date === today ? "today's" : relDay(n.date, today)} ${n.meal}`, at: 0 });
  }

  const order: Record<KitchenStatus, number> = { out: 0, low: 1, needed: 2, have: 3, not_sure: 4 };
  return [...lines, ...needed.values()].sort((a, b) => order[a.status] - order[b.status] || b.at - a.at || a.name.localeCompare(b.name));
}

function sourceOf(s: Stock, cook: string, when: (iso: string) => string): string {
  const e = s.proof;
  const who = e.how === "cook" ? cook : e.by ?? "Someone at home";
  const heard = `${
    e.what === "bought" ? (e.how === "zepto" ? "Zepto" : e.by ? `${e.by} bought it` : "Bought")
    : e.what === "seen" ? `${who} saw it`
    : e.what === "plenty" ? `${who} said there's plenty`
    : e.what === "low" ? (e.how === "cook" ? `${who} said it's running low` : "On the list")
    : e.what === "out" ? `${who} said it ran out`
    : e.what === "spoiled" ? `${who} said it went off`
    : `Used for ${e.detail ?? "a meal"}`
  } · ${when(e.at)}`;
  const cookedSince = s.last.what === "used" && e.what !== "used" && s.last.detail;
  return s.status === "not_sure" && cookedSince ? `${heard}, then used for ${s.last.detail}` : heard;
}

/** today, yesterday, tomorrow, the day's name this week, or the date. */
export function relDay(date: IsoDate, today: IsoDate): string {
  if (date === today) return "today";
  if (date === addDays(today, -1)) return "yesterday";
  if (date === addDays(today, 1)) return "tomorrow";
  if (date < addDays(today, -6)) return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return dayName(date);
}
