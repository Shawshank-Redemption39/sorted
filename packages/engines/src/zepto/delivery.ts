// Zepto's delivery fee: is this cart only just short of free delivery, and what does the home need
// soon anyway that would cover the gap? No database, no network.
//
// Zepto never says where free delivery starts. It has been ₹99, ₹149 and ₹199, it differs by area,
// and at busy times it is ₹299. So the limit here is a guess, corrected by the home's own bills, and
// the words say "may be free" until Zepto's new bill says so.
import type { IsoDate, ListRow } from "../../../shared/src/index.ts";
import { addDays, dayLabel, ist } from "../days/days.ts";
import { weekStart } from "../family/week.ts";
import { answerNeeds, buySoon, kitchenKey, stockNow, type KitchenFacts } from "../kitchen/stock.ts";

export interface BillLine {
  label: string;
  paise: number;
  said?: string; // what Zepto wrote beside "Free delivery", in its own words
}
export interface DeliveryBill {
  total_paise: number;
  bill: BillLine[];
}

/** Where Zepto's free delivery is known to have started, in paise. */
export const FREE_FROM = [9900, 14900, 19900, 29900];
const USUAL = 19900;
const EVIDENCE_DAYS = 30; // older bills say little: Zepto moved the limit twice in 2026
/** No single thing dearer than this is offered: nobody should spend ₹100 to save ₹30. */
export const MOST_PAISE = 10000;
/** Fees worth a word even when the home needs nothing: a quarter of the bill. */
const HEAVY = 0.25;

const isDelivery = (label: string) => /deliver/i.test(label);
const isFreeNote = (label: string) => /free/i.test(label) && isDelivery(label);
const isSmallCart = (label: string) => /small.?(cart|order)/i.test(label);
/** What the things cost, as Zepto's own line. "Item handling charge" is a charge. */
export const isItemTotal = (label: string) => /\bitems?\b|sub.?total/i.test(label) && !/fee|charge|handling/i.test(label);
const isGoods = (label: string) => isItemTotal(label) || /discount|saving/i.test(label);
const sum = (ls: BillLine[]) => ls.reduce((s, l) => s + l.paise, 0);

/**
 * Zepto sometimes writes "Free delivery" beside a delivery fee. The total says which is true: with the
 * fee in it, delivery is charged and the note goes; without it, the fee was waived. `items` is what the
 * things in the cart cost, for a bill that doesn't say. Null when the total fits neither.
 */
function settled(b: DeliveryBill, items?: number): BillLine[] | null {
  const charged = b.bill.filter((l) => isDelivery(l.label) && !isFreeNote(l.label) && l.paise > 0);
  if (!charged.length || !b.bill.some((l) => isFreeNote(l.label))) return b.bill;
  const rest = b.bill.filter((l) => !isFreeNote(l.label));
  const goods = rest.some((l) => isItemTotal(l.label)) ? 0 : items;
  if (goods == null) return null;
  const all = goods + sum(rest);
  if (Math.abs(all - b.total_paise) <= 100) return rest;
  if (Math.abs(all - sum(charged) - b.total_paise) <= 100) return rest.map((l) => (charged.includes(l) ? { ...l, paise: 0 } : l));
  return null;
}

/**
 * The bill's lines as the family should see them: never a delivery fee and "Free delivery" together, and
 * no discount that is already in the prices of the things (`items`): Zepto takes it off the full prices.
 */
export function billLines(b: DeliveryBill, items?: number): BillLine[] {
  const charged = b.bill.some((l) => isDelivery(l.label) && !isFreeNote(l.label) && l.paise > 0);
  const lines = settled(b, items) ?? b.bill.filter((l) => !charged || !isFreeNote(l.label));
  const full = sum(lines.filter((l) => isItemTotal(l.label)));
  const off = sum(lines.filter((l) => l.paise < 0 && !isDelivery(l.label)));
  return items != null && full > 0 && off < 0 && Math.abs(full + off - items) <= 100 ? lines.filter((l) => l.paise >= 0 || isDelivery(l.label)) : lines;
}

/** What the bill takes for delivery: 0 when free, null when it doesn't say, or can't be made out. */
export function deliveryFee(b: DeliveryBill, items?: number): number | null {
  const lines = settled(b, items)?.filter((l) => isDelivery(l.label));
  return lines?.length ? sum(lines) : null;
}

/** Everything Zepto adds on top of the things themselves. */
export const feesPaise = (b: DeliveryBill, items?: number): number => sum(billLines(b, items).filter((l) => l.paise > 0 && !isGoods(l.label)));

/** What the things themselves cost on a bill, after discounts: the total without Zepto's charges. */
export const goodsPaise = (b: DeliveryBill, items?: number): number => b.total_paise - feesPaise(b, items);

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

/**
 * The limit, if Zepto wrote it beside "Free delivery" while charging for it: "on orders above ₹199",
 * "add ₹132 more". An amount alone counts only when it is one of the known limits: it may as well be the fee waived.
 */
function saidLimit(b: DeliveryBill, goods: number): number | null {
  const said = b.bill.find((l) => isFreeNote(l.label))?.said ?? "";
  const m = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i.exec(said);
  if (!m) return null;
  const paise = Math.round(Number(m[1]!.replace(/,/g, "")) * 100);
  const limit = /\b(add|more|away)\b/i.test(said) ? goods + paise : /\b(above|over|from|orders?)\b/i.test(said) || FREE_FROM.includes(paise) ? paise : null;
  return limit != null && limit > goods ? limit : null;
}

export interface FeeHelp {
  ends: "delivery" | "small cart"; // the fee a bigger cart would end
  gap: number; // how much more would probably end it
  near: boolean; // close enough that one thing is worth it for the fee alone
  fees: number; // all of Zepto's charges on this bill
  avoidable: number; // the ones that go with a bigger cart: delivery, small cart
  small: boolean; // there is a small cart fee
  heavy: boolean; // the fees are a big part of the bill
}

/**
 * What a bigger cart would save on this bill. Null when no fee depends on the size of the cart (packaging,
 * handling, a busy hour), when the bill can't be made out, or when the cart is past every known limit.
 * Free delivery with a small cart fee, as a member may get: the smallest known limit is the guess.
 */
export function feeHelp(bill: DeliveryBill, past: (DeliveryBill & { created_at: string })[], now: Date, items?: number): FeeHelp | null {
  if (!settled(bill, items)) return null;
  const fee = deliveryFee(bill, items) ?? 0;
  const goods = goodsPaise(bill, items);
  const small = sum(bill.bill.filter((l) => isSmallCart(l.label) && l.paise > 0));
  if (fee <= 0 && !small) return null;
  const from = fee <= 0 ? (goods < FREE_FROM[0]! ? FREE_FROM[0]! : Infinity) : saidLimit(bill, goods) ?? Math.max(freeFrom(past, now), FREE_FROM.find((s) => s > goods) ?? Infinity);
  if (!Number.isFinite(from)) return null;
  const fees = feesPaise(bill, items);
  return { ends: fee > 0 ? "delivery" : "small cart", gap: from - goods, near: fee > 0 && from - goods <= 2 * fee, fees, avoidable: fee + small, small: small > 0, heavy: fees >= HEAVY * bill.total_paise };
}

/**
 * Which of these together cover the gap: the surest needs first, then without any that turned out not to
 * be needed for it. When all of them don't cover it, all of them (five at most), and `covers` is false.
 * `room`: what the food budget has left for more; nothing is offered beyond it.
 */
export function fillGap<T extends { paise: number }>(offers: T[], gap: number, room = Infinity, most = 5): { pick: T[]; covers: boolean } {
  let pick: T[] = [];
  let total = 0;
  for (const o of offers.filter((x) => x.paise <= MOST_PAISE)) {
    if (total >= gap || pick.length >= most) break;
    if (total + o.paise > room) continue;
    pick.push(o);
    total += o.paise;
  }
  if (total < gap) return { pick, covers: false };
  for (const o of [...pick].reverse())
    if (total - o.paise >= gap) {
      pick = pick.filter((x) => x !== o);
      total -= o.paise;
    }
  return { pick, covers: true };
}

export interface Needed {
  key: string;
  item_id: string | null;
  name: string;
  row: string | null; // its row on the shopping list
  why: string; // "running low", "for Sunday"
}

/** What the home needs in the next days, the surest first: its list, what is finishing, then the meals ahead. */
export function neededSoon(list: ListRow[], kitchen: KitchenFacts | null | undefined, now: Date, skip: ReadonlySet<string>, most = 8, days = 3): Needed[] {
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
    for (const b of buySoon(kitchen, now, days)) if (items.has(b.key) && !quiet(b.key) && !fresh.has(b.key)) add({ item_id: b.key, name: b.name }, "may finish soon");
    for (const n of answerNeeds(kitchen, now)) if (n.verdict !== "there" && !quiet(n.item_id) && !(n.verdict === "ask" && have.has(kitchenKey(n)))) add(n, day(n.date));
  }
  return [...out.values()].filter((x) => !waiting.has(x.key)).slice(0, most);
}

/** One of these is enough to cover the gap, and costs little. */
export const coversGap = (pricePaise: number, gap: number) => pricePaise >= gap && pricePaise <= MOST_PAISE;

/** What this home paid Zepto in this Monday-to-Sunday week, in paise. */
export function paidThisWeek(orders: { status: string; total_paise: number; paid_at: string | null; created_at: string }[], now: Date): number {
  const start = weekStart(ist(now).date);
  const end = addDays(start, 6);
  return orders.reduce((s, o) => {
    const d = ist(new Date(o.paid_at ?? o.created_at)).date;
    return o.status === "paid" && d >= start && d <= end ? s + o.total_paise : s;
  }, 0);
}
