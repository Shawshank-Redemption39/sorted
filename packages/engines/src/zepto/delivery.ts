// Zepto's delivery fee: is this cart only just short of free delivery, and what does the home need
// soon anyway that would cover the gap? No database, no network.
//
// Zepto never says where free delivery starts. It has been ₹99, ₹149 and ₹199, it differs by area,
// and at busy times it is ₹299. So the limit here is a guess, corrected by the home's own bills, and
// the words say "may be free" until Zepto's new bill says so.
import type { IsoDate, ListRow } from "../../../shared/src/index.ts";
import { dayLabel, ist } from "../days/days.ts";
import { answerNeeds, buySoon, kitchenKey, stockNow, type KitchenFacts } from "../kitchen/stock.ts";

export interface DeliveryBill {
  total_paise: number;
  bill: { label: string; paise: number }[];
}

/** Where Zepto's free delivery is known to have started, in paise. */
export const FREE_FROM = [9900, 14900, 19900, 29900];
const USUAL = 19900;
const EVIDENCE_DAYS = 30; // older bills say little: Zepto moved the limit twice in 2026
/** Nothing dearer than this is offered: nobody should spend ₹100 to save ₹30. */
export const MOST_PAISE = 10000;

const isDelivery = (label: string) => /deliver/i.test(label);
const isGoods = (label: string) => /item|sub.?total|discount|saving/i.test(label);

/** What the bill takes for delivery: 0 when free, null when it doesn't say, or says both. */
export function deliveryFee(b: DeliveryBill): number | null {
  const lines = b.bill.filter((l) => isDelivery(l.label));
  if (!lines.length) return null;
  const fee = lines.reduce((s, l) => s + l.paise, 0);
  // "Free delivery" beside a charge: Zepto's words don't agree, so nothing is said about it.
  if (fee > 0 && lines.some((l) => /free/i.test(l.label))) return null;
  return fee;
}

/** What the things themselves cost on a bill, after discounts: the total without Zepto's charges. */
export const goodsPaise = (b: DeliveryBill): number => b.total_paise - b.bill.filter((l) => l.paise > 0 && !isGoods(l.label)).reduce((s, l) => s + l.paise, 0);

/** Where free delivery probably starts for this home, going by its bills, the newest counting most. */
export function freeFrom(past: (DeliveryBill & { created_at: string })[], now: Date): number {
  let from = USUAL;
  const since = now.getTime() - EVIDENCE_DAYS * 86_400_000;
  for (const b of [...past].filter((x) => Date.parse(x.created_at) >= since).sort((a, z) => Date.parse(a.created_at) - Date.parse(z.created_at))) {
    const fee = deliveryFee(b);
    if (fee == null) continue;
    const goods = goodsPaise(b);
    if (fee > 0 && goods >= from) from = FREE_FROM.find((s) => s > goods) ?? from;
    if (fee === 0 && goods < from) from = [...FREE_FROM].reverse().find((s) => s <= goods) ?? FREE_FROM[0]!;
  }
  return from;
}

/** How much more would probably make delivery free. Null when there is no fee, or it is too far to be worth it. */
export function deliveryGap(bill: DeliveryBill, past: (DeliveryBill & { created_at: string })[], now: Date): number | null {
  const fee = deliveryFee(bill);
  if (!fee) return null;
  const goods = goodsPaise(bill);
  const from = Math.max(freeFrom(past, now), FREE_FROM.find((s) => s > goods) ?? Infinity);
  const gap = from - goods;
  return gap <= 2 * fee ? gap : null;
}

export interface Needed {
  key: string;
  item_id: string | null;
  name: string;
  row: string | null; // its row on the shopping list
  why: string; // "running low", "for Sunday"
}

/** What the home needs in the next days, the surest first: its list, what is finishing, then the meals ahead. */
export function neededSoon(list: ListRow[], kitchen: KitchenFacts | null | undefined, now: Date, skip: ReadonlySet<string>, most = 8): Needed[] {
  const today = ist(now).date;
  const out = new Map<string, Needed>();
  const add = (x: { item_id: string | null; name: string }, why: string, row: string | null = null) => {
    const key = kitchenKey(x);
    if (!skip.has(key) && !out.has(key)) out.set(key, { key, item_id: x.item_id, name: x.name, row, why });
  };
  const day = (d: IsoDate) => `for ${dayLabel(d, today).replace("Today", "today")}`;
  // Asked for by the cook and not answered yet: that is the family's yes to give in Groceries, not here.
  const waiting = new Set(list.filter((r) => r.waiting && !r.bought_at).map(kitchenKey));
  for (const r of list) if (!r.bought_at && !r.in_cart && !r.ordered && !r.waiting) add(r, r.for_date && r.for_date >= today ? day(r.for_date) : r.status === "low" ? "running low" : "on your list", r.id);
  if (kitchen) {
    const items = new Map(kitchen.items.map((i) => [i.id, i]));
    const quiet = (id: string | null) => Boolean(id && (items.get(id)?.everyday || items.get(id)?.track === "no")); // salt, a jar of masala
    const have = new Set<string>();
    for (const s of stockNow(kitchen, now)) {
      if (s.status === "have") have.add(s.key);
      else if ((s.status === "out" || s.status === "low") && s.item && !quiet(s.item.id)) add({ item_id: s.item.id, name: s.name }, s.status === "low" ? "running low" : "finished");
    }
    // Sorted's own guess, and said as one. What came in these last days is not suggested again.
    const fresh = new Set(kitchen.events.filter((e) => e.what === "bought" && now.getTime() - Date.parse(e.at) < 3 * 86_400_000).map(kitchenKey));
    for (const b of buySoon(kitchen, now, 3)) if (items.has(b.key) && !quiet(b.key) && !fresh.has(b.key)) add({ item_id: b.key, name: b.name }, "may finish soon");
    for (const n of answerNeeds(kitchen, now)) if (n.verdict !== "there" && !quiet(n.item_id) && !(n.verdict === "ask" && have.has(kitchenKey(n)))) add(n, day(n.date));
  }
  return [...out.values()].filter((x) => !waiting.has(x.key)).slice(0, most);
}

/** One of these is enough to cover the gap, and costs little. */
export const coversGap = (pricePaise: number, gap: number) => pricePaise >= gap && pricePaise <= MOST_PAISE;
