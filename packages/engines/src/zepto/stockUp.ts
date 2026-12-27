// Stocking up: which things in the cart does this home need more of in a week than the one pack there,
// and what else does it use every week that isn't in the cart? No database, no network.
//
// A food bought on three days or more is judged by the home's own pace. In its first month a home is
// told what so many people often use, and in those words, because nothing has been seen yet. After that,
// a food without a pace of its own stays quiet, but for tea and coffee: a home that plans them at
// breakfast drinks them, so they count from the first time. Food that spoils within the week is never stocked up.
import type { HomeDiet, ListRow } from "../../../shared/src/index.ts";
import { DRINKS, kitchenKey, stockNow, type KitchenFacts } from "../kitchen/stock.ts";
import { parsePack } from "./zepto.ts";

const DAY = 86_400_000;
const LEARNED_AFTER = 3; // days it was bought on
const NEW_HOME_DAYS = 28;
const KEEPS_A_WEEK = 7;
const CLEARLY_MORE = 1.1; // of what is in the cart: 1 kg is enough for a week of 1,050 g
const EGG_G = 50;

/** What one person often uses in a week, in grams. Starting guesses, not measurements. The order is the one they are offered in. */
const OFTEN: Record<string, { name: string; grams: number }> = {
  egg: { name: "Eggs", grams: 4 * EGG_G },
  chicken: { name: "Chicken", grams: 200 },
  onion: { name: "Onion", grams: 250 },
  potato: { name: "Potato", grams: 250 },
  toor_dal: { name: "Toor dal", grams: 100 },
  tomato: { name: "Tomato", grams: 200 },
};
/** Good for a day or two in the fridge, and for weeks once frozen. */
const FREEZES = new Set(["chicken", "mutton", "fish"]);
const NOT_FOR: Record<HomeDiet, string[]> = { nonveg: [], egg: ["chicken"], veg: ["egg", "chicken"], jain: ["egg", "chicken", "onion", "potato"] };

interface Line {
  item_id: string | null;
  wanted: string;
  product_name: string;
  pack: string | null;
  quantity: number;
}
export interface MoreAWeek {
  seen: boolean; // from what this home bought; otherwise what so many people often use
  freeze: boolean; // more of it has to be frozen
}
export interface AlsoStock {
  key: string;
  item_id: string;
  name: string;
}
interface Pace {
  weekly: number; // grams
  seen: boolean;
  days: number; // how many days it was bought on
  left: number; // what is probably still at home, in grams
}

/** What is in one pack, in grams (or ml). Null when the pack doesn't say, as "1 bunch" doesn't. */
export function cartPackGrams(l: { item_id: string | null; product_name: string; pack: string | null }): number | null {
  const p = parsePack(l.pack) ?? parsePack(l.product_name);
  return p?.grams ?? p?.ml ?? (p?.count && l.item_id === "egg" ? p.count * EGG_G : null);
}

/** Tea or coffee in a breakfast this recent, or still to come, is a habit. */
const PLANNED_DAYS = 14;

function paces(k: KitchenFacts, now: Date): { of: (item: string) => Pace | null; items: string[]; planned: string[] } {
  const items = new Map(k.items.map((i) => [i.id, i]));
  const stock = new Map(stockNow(k, now).map((s) => [s.key, s]));
  const heard = Math.min(...k.events.map((e) => Date.parse(e.at)));
  const isNew = !(now.getTime() - heard >= NEW_HOME_DAYS * DAY);
  const buys = new Map<string, { at: number; g: number }[]>();
  for (const e of k.events) {
    const g = e.amount_g ?? (e.item_id ? items.get(e.item_id)?.buy_g : null);
    if (e.what === "bought" && e.item_id && g) buys.set(e.item_id, [...(buys.get(e.item_id) ?? []), { at: Date.parse(e.at), g }]);
  }
  const planned = new Set([...k.needs, ...k.events.filter((e) => e.what === "used" && now.getTime() - Date.parse(e.at) < PLANNED_DAYS * DAY)].flatMap((x) => (x.item_id && DRINKS.has(x.item_id) ? [x.item_id] : [])));
  const of = (id: string): Pace | null => {
    const item = items.get(id);
    if (item?.everyday || (item?.keeps_days != null && item.keeps_days < KEEPS_A_WEEK && !FREEZES.has(id))) return null;
    const s = stock.get(id);
    const left = s?.status === "have" ? s.left_g ?? item?.buy_g ?? 0 : 0;
    const b = buys.get(id) ?? [];
    const days = new Set(b.map((x) => Math.floor(x.at / DAY))).size;
    if (days >= LEARNED_AFTER) {
      const span = Math.max(7, (now.getTime() - Math.min(...b.map((x) => x.at))) / DAY);
      return { weekly: (b.reduce((sum, x) => sum + x.g, 0) / span) * 7, seen: true, days, left };
    }
    if (planned.has(id) && item?.daily_g && k.eaters > 0) return { weekly: item.daily_g * 7 * k.eaters, seen: false, days, left };
    return isNew && OFTEN[id] && k.eaters > 0 ? { weekly: OFTEN[id].grams * k.eaters, seen: false, days, left } : null;
  };
  return { of, items: [...buys.keys()], planned: [...planned] };
}

/** For each thing in the cart of which this home needs more in a week than all the cart has of it. By `kitchenKey`. */
export function moreAWeek(k: KitchenFacts, lines: Line[], now: Date): Map<string, MoreAWeek> {
  const { of } = paces(k, now);
  const out = new Map<string, MoreAWeek>();
  for (const id of new Set(lines.flatMap((l) => (l.item_id && l.quantity > 0 ? [l.item_id] : [])))) {
    const pace = of(id);
    const packs = lines.filter((l) => l.item_id === id).map((l) => ({ g: cartPackGrams(l), n: l.quantity }));
    if (!pace || packs.some((p) => p.g == null)) continue; // a pack that can't be read: nothing is claimed
    const have = packs.reduce((s, p) => s + p.g! * p.n, 0);
    if (pace.weekly - pace.left > have * CLEARLY_MORE) out.set(id, { seen: pace.seen, freeze: FREEZES.has(id) });
  }
  return out;
}

/**
 * What else this home uses every week and probably hasn't enough of: what it bought most often first, then
 * the tea or coffee it plans at breakfast, and in its first month what most homes use. `skip`: in the cart, on the list, or taken out lately.
 */
export function alsoStock(k: KitchenFacts, home: { diet?: HomeDiet; no_onion_garlic?: boolean }, list: ListRow[], skip: ReadonlySet<string>, now: Date, most = 6): AlsoStock[] {
  const { of, items, planned } = paces(k, now);
  const names = new Map(k.items.map((i) => [i.id, i.name]));
  // On the list: it has its own button in the cart, or waits for the family's yes in Groceries.
  const no = new Set([...skip, ...list.filter((r) => !r.bought_at).map(kitchenKey), ...NOT_FOR[home.diet ?? "nonveg"], ...(home.no_onion_garlic ? ["onion"] : [])]);
  const seen = items.flatMap((id) => {
    const p = of(id);
    return p?.seen ? [{ id, days: p.days }] : [];
  });
  const ids = [...seen.sort((a, b) => b.days - a.days).map((x) => x.id), ...planned, ...Object.keys(OFTEN)];
  return [...new Set(ids)]
    .filter((id) => {
      const p = no.has(id) ? null : of(id);
      return p && p.left < p.weekly;
    })
    .slice(0, most)
    .map((id) => ({ key: id, item_id: id, name: names.get(id) ?? OFTEN[id]!.name }));
}

/** The small line under a food the cart has one pack of. */
export const stockLine = (m: MoreAWeek, people: number): string =>
  `${m.seen ? "You usually need" : people === 1 ? "One person often needs" : `${people} people often need`} more than this in a week. ${m.freeze ? "Add more and freeze it for later." : "Add more to stock up for later."}`;
