// Ordering from Zepto: the rules. No database, no network.
//
//   - what to search Zepto for when the list says "onion",
//   - which of Zepto's results is the right thing (an onion, not onion powder), in what pack,
//   - when Sorted fills the cart by itself, and what it tells the home,
//   - when a bill Zepto quoted may still be paid.
//
// Sorted fills the cart; a person in the home taps Pay. Nothing here orders anything.

import type { IsoDate } from "../../../shared/src/index.ts";
import { addDays, atIst, ist } from "../days/days.ts";

/** One thing Zepto sells, as Sorted keeps it. Prices are in paise, the way Zepto sends them. */
export interface ZeptoProduct {
  variantId: string;
  storeProductId: string;
  name: string;
  brand: string | null;
  pack: string | null; // "500 g", "1 L", "6 pcs", as Zepto words it
  pricePaise: number;
  mrpPaise: number | null;
  inStock: boolean;
  image: string | null;
}

/** What the kitchen is short of, from the shopping list. */
export interface Wanted {
  item_id: string | null;
  name: string;
  names?: string[];
  price_per?: string | null; // from the catalog: "kg", "100 g", "bunch", "piece"
}

export interface Pack {
  grams?: number;
  ml?: number;
  count?: number;
}

/** "500 g", "1 kg", "2 x 200 ml", "1 pack (6 pcs)", "1 L" → what is in the pack. */
export function parsePack(text: string | null | undefined): Pack | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/,/g, "");
  const multi = /(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)\b/.exec(t);
  const one = /(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|grams?|l|ltr|litres?|liters?|ml)\b/.exec(t);
  const m = multi ?? one;
  if (m) {
    const times = multi ? Number(multi[1]) : 1;
    const n = Number(multi ? multi[2] : one![1]) * times;
    const unit = (multi ? multi[3] : one![2])!;
    if (unit === "kg") return { grams: n * 1000 };
    if (/^g/.test(unit)) return { grams: n };
    if (unit === "ml") return { ml: n };
    return { ml: n * 1000 };
  }
  const c = /(\d+)\s*(pcs?|pieces?|units?|nos?|eggs?|bunch(?:es)?)\b/.exec(t) ?? /(\d+)\s*(packs?|packets?)\b/.exec(t);
  if (c) return { count: Number(c[1]) };
  return null;
}

interface Tuning {
  q?: string; // what to type into Zepto's search
  any?: string[]; // the product's name must have one of these words
  avoid?: string[]; // and none of these
  grams?: number; // the usual pack for a home
  ml?: number;
  count?: number;
}

// Things that share an ingredient's name but are not the ingredient.
const NOT_THE_THING = [
  "powder", "paste", "puree", "ketchup", "sauce", "chips", "pickle", "achar", "juice", "seeds", "flakes", "dried", "dry",
  "frozen", "masala", "soup", "namkeen", "bhujia", "biscuit", "cookies", "noodles", "essence", "oil", "soap", "shampoo",
  "face", "hair", "candy", "chutney", "mix", "ready", "instant", "fried", "sticks", "peeled", "flavour", "flavor", "wafers",
];

// The tuned list: the everyday things a cook runs out of. Everything else uses the general rule.
const TUNED: Record<string, Tuning> = {
  onion: { q: "onion", grams: 1000 },
  tomato: { q: "tomato", any: ["tomato"], grams: 500 },
  potato: { q: "potato", grams: 1000 },
  garlic: { q: "garlic", grams: 100 },
  ginger: { q: "ginger", grams: 100, avoid: ["garlic"] },
  green_chilli: { q: "green chilli", any: ["chilli", "chili", "mirch"], grams: 100 },
  coriander_leaves: { q: "coriander leaves", any: ["coriander", "dhaniya", "dhania"], grams: 100 },
  mint: { q: "mint leaves", any: ["mint", "pudina"], grams: 100 },
  curry_leaves: { q: "curry leaves", any: ["curry"], grams: 50 },
  lemon: { q: "lemon", count: 4, grams: 200 },
  spinach: { q: "spinach palak", any: ["spinach", "palak"], grams: 250 },
  cauliflower: { q: "cauliflower", count: 1 },
  cabbage: { q: "cabbage", count: 1 },
  okra: { q: "bhindi lady finger", any: ["bhindi", "okra", "lady"], grams: 250 },
  capsicum: { q: "capsicum green", any: ["capsicum"], grams: 250 },
  carrot: { q: "carrot", grams: 500 },
  green_peas: { q: "green peas", any: ["peas", "matar"], grams: 500, avoid: [] },
  brinjal: { q: "brinjal", any: ["brinjal", "baingan"], grams: 500 },
  cucumber: { q: "cucumber", grams: 500 },
  milk: { q: "milk toned", any: ["milk"], ml: 1000, avoid: ["milkshake", "condensed", "powder", "chocolate", "soy", "almond", "oat", "badam", "biscuit", "bread", "cake"] },
  curd: { q: "curd dahi", any: ["curd", "dahi"], grams: 400, avoid: ["rice", "masala"] },
  paneer: { q: "paneer", grams: 200, avoid: ["tikka", "masala", "frozen", "tofu"] },
  butter: { q: "butter", grams: 100, avoid: ["peanut", "cookies", "biscuit", "milk", "naan", "popcorn"] },
  ghee: { q: "ghee", ml: 500, grams: 500, avoid: [] },
  egg: { q: "eggs", any: ["egg"], count: 6, avoid: ["noodles", "mayonnaise", "eggless"] },
  bread: { q: "bread", grams: 400, avoid: ["crumbs", "spread", "sticks"] },
  atta: { q: "wheat atta", any: ["atta"], grams: 5000, avoid: ["noodles", "biscuit", "maida", "bread"] },
  rice: { q: "rice", grams: 1000, avoid: ["flour", "poha", "puffed", "bran", "idli", "noodles", "papad"] },
  toor_dal: { q: "toor dal", any: ["toor", "arhar", "tur"], grams: 1000 },
  moong_dal: { q: "moong dal", any: ["moong"], grams: 500, avoid: ["namkeen", "fried", "halwa"] },
  chana_dal: { q: "chana dal", any: ["chana"], grams: 500, avoid: ["namkeen", "fried", "roasted"] },
  masoor_dal: { q: "masoor dal", any: ["masoor"], grams: 500 },
  rajma: { q: "rajma", any: ["rajma"], grams: 500, avoid: ["ready", "masala"] },
  kabuli_chana: { q: "kabuli chana", any: ["chana", "chickpea", "chole"], grams: 500, avoid: ["ready", "masala", "roasted", "dal"] },
  sugar: { q: "sugar", grams: 1000, avoid: ["free", "brown", "cubes", "candy", "sachet"] },
  salt: { q: "salt", grams: 1000, avoid: ["black", "rock", "pink", "sendha", "biscuit", "chips"] },
  cooking_oil: { q: "sunflower oil", any: ["oil"], ml: 1000, avoid: ["hair", "massage", "olive", "body"] },
  mustard_oil: { q: "mustard oil", any: ["mustard"], ml: 1000, avoid: ["hair"] },
  tea: { q: "tea", grams: 250, avoid: ["green", "bags", "iced", "lemon", "kadak masala"] },
  chicken: { q: "chicken curry cut", any: ["chicken"], grams: 500, avoid: ["nuggets", "sausage", "masala", "frozen", "salami", "popcorn"] },
};

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim().split(/\s+/).filter(Boolean);
const clean = (name: string) => name.replace(/ \(.*\)$/, "").trim();

function tuning(w: Wanted): Tuning {
  const t = (w.item_id && TUNED[w.item_id]) || {};
  if (t.grams || t.ml || t.count) return t;
  // The general rule: the catalog says how the thing is usually priced.
  const per = (w.price_per ?? "").toLowerCase();
  if (per === "kg") return { ...t, grams: 500 };
  if (per === "litre") return { ...t, ml: 1000 };
  if (per === "dozen") return { ...t, count: 6 };
  const pack = parsePack(per);
  if (pack?.grams || pack?.ml) return { ...t, ...pack };
  if (per) return { ...t, count: pack?.count ?? 1 };
  return t;
}

/** What to type into Zepto's search for something on the list. */
export function zeptoQuery(w: Wanted): string {
  return (w.item_id && TUNED[w.item_id]?.q) || clean(w.name).toLowerCase();
}

export interface Ranked extends ZeptoProduct {
  fits: boolean; // Sorted believes this is the thing asked for
  why: string; // "Bought before", "Usual pack", "Closest pack", or why not
}

/**
 * Zepto's whole search list for one thing, best first. The family sees all of it to pick a brand;
 * Sorted puts the first one that fits in the cart. Order: what this home bought before, then the
 * usual pack (the smallest pack that covers it), then the cheapest.
 */
export function rankProducts(w: Wanted, products: ZeptoProduct[], boughtBefore: ReadonlySet<string> = new Set()): Ranked[] {
  const t = tuning(w);
  const own = new Set(words(clean(w.name)));
  const must = t.any ?? [...own];
  const avoid = (t.avoid ?? NOT_THE_THING).filter((a) => !own.has(a) && !(t.any ?? []).includes(a));
  const scored = products.map((p) => {
    const text = ` ${words(`${p.name} ${p.brand ?? ""}`).join(" ")} `;
    const named = must.length === 0 || must.some((m) => text.includes(` ${m}`));
    const bad = avoid.find((a) => text.includes(` ${a} `) || text.includes(` ${a}s `));
    const pack = parsePack(p.pack) ?? parsePack(p.name);
    const size = pack?.grams ?? pack?.ml ?? pack?.count ?? null;
    const want = pack?.grams != null ? t.grams : pack?.ml != null ? t.ml : pack?.count != null ? t.count : undefined;
    // 0 is the usual pack. A bigger pack is a little worse; a pack too small to cover it is worse still.
    const off = size == null || want == null ? 3 : size >= want ? Math.log2(size / want) : 2 + Math.log2(want / size);
    const before = boughtBefore.has(p.variantId);
    const fits = named && !bad && p.inStock;
    const why = !p.inStock ? "Out of stock" : bad ? `Looks like ${bad}` : !named ? "A different thing" : before ? "Bought before" : off === 0 ? "Usual pack" : off < 3 ? "Closest pack" : "";
    return { p: { ...p, fits, why } as Ranked, key: [fits ? 0 : 1, before ? 0 : 1, Math.round(off * 4), p.pricePaise] };
  });
  scored.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i]! - b.key[i]!;
    return 0;
  });
  return scored.map((s) => s.p);
}

/** The one Sorted puts in the cart by itself, or null when nothing on Zepto's list is clearly the thing. */
export function pickProduct(w: Wanted, products: ZeptoProduct[], boughtBefore?: ReadonlySet<string>): Ranked | null {
  const best = rankProducts(w, products, boughtBefore)[0];
  return best?.fits ? best : null;
}

// ---------- When ----------

/** Sorted fills the cart at 7 pm, India time, for whatever is short for tomorrow. */
export const FILL_TIME = "19:00";
/** A bill Zepto quoted may be paid for this long. After that, or if the cart changed, ask again. */
export const QUOTE_MINUTES = 10;

export interface ListNeed {
  id: string;
  item_id: string | null;
  name: string;
  for_date: IsoDate | null;
  bought_at: string | null;
}

/** The rows of the list that tomorrow needs: anything with no day on it, or needed by tomorrow. */
export function shortForTomorrow<T extends ListNeed>(list: T[], now: Date): T[] {
  const tomorrow = addDays(ist(now).date, 1);
  return list.filter((r) => !r.bought_at && (r.for_date == null || r.for_date <= tomorrow));
}

/** Is it time for today's fill? From 7 pm until midnight, India time. */
export function fillDue(now: Date): boolean {
  return ist(now).time >= FILL_TIME;
}

/**
 * Zepto has no booked slots: it brings an order in minutes, when someone pays. So Sorted fills the
 * cart at 7 pm and the home pays when someone is in to take the bag: tonight, or tomorrow before
 * the cook comes. If the cart is still unpaid an hour before she arrives, Sorted reminds once.
 */
export function reminderDue(now: Date, arrivesAt: string | null | undefined): boolean {
  if (!arrivesAt) return false;
  const today = ist(now).date;
  const arrive = atIst(today, arrivesAt).getTime();
  const t = now.getTime();
  return t >= arrive - 60 * 60_000 && t < arrive;
}

export interface CartLine {
  variantId: string;
  quantity: number;
  pricePaise: number;
}

export const cartTotalPaise = (lines: CartLine[]) => lines.reduce((s, l) => s + l.pricePaise * l.quantity, 0);

/** The cart as one short text. A quote is only good for the cart it was made for. */
export function cartKey(lines: CartLine[]): string {
  return lines
    .map((l) => `${l.variantId}x${l.quantity}`)
    .sort()
    .join(",");
}

export interface Quote {
  cart_key: string;
  total_paise: number;
  at: string; // when Zepto quoted it
}

export function quoteGood(q: Quote | null | undefined, lines: CartLine[], now: Date): boolean {
  if (!q) return false;
  const age = now.getTime() - Date.parse(q.at);
  return age >= 0 && age < QUOTE_MINUTES * 60_000 && q.cart_key === cartKey(lines);
}

// ---------- Words ----------

export function paiseText(paise: number): string {
  const r = paise / 100;
  return `₹${(Number.isInteger(r) ? r : Number(r.toFixed(2))).toLocaleString("en-IN")}`;
}

const things = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/** What the home is told when Sorted has filled the cart. */
export function fillNotice(added: number, totalPaise: number, notFound: string[]): { title: string; body: string } {
  const miss = notFound.length ? ` Couldn't find on Zepto: ${notFound.map(clean).join(", ")}.` : "";
  return {
    title: `Tomorrow is ready to stock: ${things(added)} in your Zepto cart, about ${paiseText(totalPaise)}`,
    body: `Open Kitchen to change brands or add things, then pay. Zepto brings it in minutes, so pay when someone is home to take it. Nothing is ordered until someone taps Pay.${miss}`,
  };
}

export function reminderNotice(count: number, cook: string): { title: string; body: string } {
  return {
    title: `${things(count)} still in your Zepto cart, not paid`,
    body: `${cook} comes within the hour. Pay now and Zepto usually reaches before she starts.`,
  };
}

export type OrderStatus = "awaiting_payment" | "paid" | "failed";

/** Zepto's own word for an order, read as one of three things. */
export function readOrderStatus(text: string | null | undefined): OrderStatus {
  const s = (text ?? "").toLowerCase();
  if (/fail|cancel|expire|declin|reject|refund|abandon/.test(s)) return "failed";
  if (/paid|success|confirm|placed|pack|pick|dispatch|way|arriv|deliver|complete|accept|process/.test(s) && !/pending|await|initiat|unpaid/.test(s)) return "paid";
  return "awaiting_payment";
}
