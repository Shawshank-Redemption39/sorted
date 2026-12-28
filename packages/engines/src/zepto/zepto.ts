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
import { kindOf } from "./kinds.ts";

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
  images?: string[]; // every picture, the main one first, when Zepto sends more than one
  info?: { label: string; text: string }[]; // what Zepto's product page says: description, shelf life, origin…
  rating?: number | null; // 0 to 5, only when Zepto sends it
  ratingCount?: number | null;
  isAd?: boolean; // a paid placement in Zepto's list: never picked by Sorted
}

/** What the kitchen is short of, from the shopping list. */
export interface Wanted {
  item_id: string | null;
  name: string;
  names?: string[]; // what else it is called, from the catalog: "besan", "kala chana"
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
  must?: (string | string[])[]; // every entry has to be in the product's name (a list means any one of them)
  avoid?: string[]; // and none of these
  grams?: number; // the usual pack for a home
  ml?: number;
  count?: number;
}

// For things with no entry below: words that share an ingredient's name but are not the ingredient.
const NOT_THE_THING = [
  "powder", "paste", "puree", "ketchup", "sauce", "chips", "pickle", "achar", "juice", "seeds", "flakes", "dried", "dry",
  "frozen", "masala", "soup", "namkeen", "bhujia", "biscuit", "cookies", "noodles", "essence", "oil", "soap", "shampoo",
  "face", "hair", "candy", "chutney", "mix", "ready", "instant", "fried", "sticks", "peeled", "flavour", "flavor", "wafers",
];

// The tuned list: how each everyday ingredient is found in Zepto's catalogue. The search words and
// the must / avoid lists come from sort-my-kitchen, where they were tuned against Zepto's real
// results (used with its owner's permission). The usual pack sizes are Sorted's.
const TUNED: Record<string, Tuning> = {
  onion: { q: "onion", must: ["onion"], avoid: ["sambar", "white", "peeled", "spring", "powder", "flakes", "fried"], grams: 1000 },
  tomato: { q: "tomato", must: ["tomato"], avoid: ["cherry", "green", "puree", "ketchup", "sauce", "soup", "seeds"], grams: 500 },
  potato: { q: "potato", must: ["potato"], avoid: ["baby", "sweet", "chips", "wedges", "fries", "ooty"], grams: 1000 },
  ginger: { q: "ginger", must: ["ginger"], avoid: ["paste", "powder", "garlic", "tea", "candy", "ale"], grams: 100 },
  garlic: { q: "garlic", must: ["garlic"], avoid: ["chives", "paste", "powder", "ginger", "bread"], grams: 100 },
  green_chilli: { q: "green chilli", must: ["chilli", "green"], avoid: ["bajji", "picador", "sauce", "powder", "pickle"], grams: 100 },
  coriander_leaves: { q: "coriander leaves", must: ["coriander", "leaves"], avoid: ["powder", "seeds"], grams: 100 },
  spinach: { q: "spinach palak", must: ["spinach"], avoid: ["seeds", "baby"], grams: 250 },
  lemon: { q: "lemon", must: ["lemon"], avoid: ["grass", "imported", "gondhoraj", "juice", "soda", "pickle", "tea"], count: 4, grams: 200 },
  capsicum: { q: "green capsicum", must: ["capsicum", "green"], avoid: ["seeds", "red", "yellow"], grams: 250 },
  carrot: { q: "carrot", must: ["carrot"], avoid: ["baby", "juice", "seeds", "halwa"], grams: 500 },
  green_peas: { q: "green peas", must: ["green peas"], avoid: ["dried", "unpolished", "pigeon", "seeds", "roasted"], grams: 500 },
  egg: { q: "eggs", must: ["eggs"], avoid: ["quail", "duck", "boiled", "powder", "noodle"], count: 6 },
  chicken: { q: "chicken curry cut", must: ["chicken", "curry cut"], avoid: ["frozen", "masala", "marinated", "with skin"], grams: 500 },
  paneer: { q: "paneer", must: ["paneer"], avoid: ["masala", "tikka", "bhurji", "frozen", "tofu"], grams: 200 },
  milk: { q: "toned milk", must: ["milk", "toned"], avoid: ["uht", "tetra", "double", "powder", "shake", "flavoured"], ml: 1000 },
  curd: { q: "curd", must: ["curd"], avoid: ["rice", "greek", "flavoured", "mishti", "lassi"], grams: 400 },
  butter: { q: "butter", must: ["butter"], avoid: ["peanut", "spread", "chiplets", "cookies", "biscuit", "milk", "garlic", "chicken", "paneer", "naan", "popcorn"], grams: 100 },
  ghee: { q: "ghee", must: ["ghee"], avoid: ["roast", "biscuit", "rice", "sweet", "laddu", "mysore"], ml: 500, grams: 500 },
  rice: { q: "sona masoori rice", must: ["sona", "rice"], avoid: ["brown", "poha", "flour", "idli"], grams: 1000 },
  atta: { q: "whole wheat atta", must: ["atta"], avoid: ["multigrain", "multi grain", "bread", "noodles", "ragi", "jowar", "bajra", "biscuit", "cookies"], grams: 5000 },
  toor_dal: { q: "toor dal", must: [["toor", "arhar"], "dal"], avoid: ["oily"], grams: 1000 },
  rajma: { q: "rajma red kidney beans", must: ["rajma"], avoid: ["boiled", "ready", "masala", "curry", "white"], grams: 500 },
  kabuli_chana: { q: "kabuli chana", must: ["kabuli"], avoid: ["boiled", "roasted", "masala", "canned", "hummus"], grams: 500 },
  poha: { q: "poha thick", must: [["poha", "avalakki"]], avoid: ["instant", "ready", "mix", "cup", "chivda", "red", "thin", "nylon"], grams: 500 },
  suji: { q: "bombay rava sooji", must: [["sooji", "rava", "rawa", "suji"]], avoid: ["idli", "dosa", "mix", "bansi", "upma", "instant", "chiroti"], grams: 500 },
  oats: { q: "rolled oats", must: ["oats"], avoid: ["masala", "flavour", "chocolate", "cookies", "biscuit", "bar", "muesli", "granola", "drink"], grams: 500 },
  bread: { q: "whole wheat bread", must: ["bread"], avoid: ["crumbs", "garlic", "bun", "pav", "toast", "rusk", "spread", "fruit", "pizza"], grams: 400 },
  cooking_oil: { q: "sunflower oil", must: ["sunflower", "oil"], avoid: ["hair"], ml: 1000 },
  sugar: { q: "sugar", must: ["sugar"], avoid: ["brown", "powdered", "free", "cubes", "sachets", "jaggery", "icing", "candy", "stevia", "coconut"], grams: 1000 },
  salt: { q: "iodised salt", must: ["salt"], avoid: ["lite", "low sodium", "rock", "pink", "black", "crystal", "salted", "sendha"], grams: 1000 },
  turmeric: { q: "turmeric powder", must: ["turmeric", "powder"], avoid: ["milk", "latte", "face", "soap", "cream"], grams: 100 },
  red_chilli_powder: { q: "red chilli powder", must: [["chilli", "tikhalal"], "powder"], avoid: ["sauce", "flakes", "garlic"], grams: 100 },
  jeera: { q: "cumin seeds jeera", must: [["cumin", "jeera"]], avoid: ["kala", "black", "powder", "biscuit", "drink", "soda", "rice"], grams: 100 },
  garam_masala: { q: "garam masala", must: ["garam"], avoid: [], grams: 100 },
  mustard_seeds: { q: "mustard seeds rai", must: ["mustard", ["seeds", "rai"]], avoid: ["baby", "pillow", "oil", "sauce", "yellow", "kasundi"], grams: 100 },
  // Sorted's own, not yet tried against Zepto's real results.
  tea: { q: "tea powder", must: [["tea", "chai"]], avoid: ["green", "iced", "ice", "lemon", "bags", "bag", "biscuit", "rusk", "tree", "strainer", "masala", "premix", "instant", "cup", "cups", "chamomile", "herbal"], grams: 250 },
  coffee: { q: "coffee powder", must: ["coffee"], avoid: ["cold", "candy", "mug", "biscuit", "drink", "latte", "frappe", "cappuccino", "beans", "premix", "ice", "shake", "scrub", "filter paper", "maker"], grams: 100 },
  mint: { q: "mint leaves", must: [["mint", "pudina"]], avoid: ["chutney", "candy", "mouth", "tea"], grams: 100 },
  curry_leaves: { q: "curry leaves", must: ["curry", "leaves"], avoid: ["powder"], grams: 50 },
  moong_dal: { q: "moong dal", must: ["moong"], avoid: ["namkeen", "fried", "halwa"], grams: 500 },
  chana_dal: { q: "chana dal", must: ["chana", "dal"], avoid: ["namkeen", "fried", "roasted"], grams: 500 },
  masoor_dal: { q: "masoor dal", must: ["masoor"], avoid: [], grams: 500 },
  mustard_oil: { q: "mustard oil", must: ["mustard", "oil"], avoid: ["hair"], ml: 1000 },
};

// "Hershey's" and "hersheys" are the same word: apostrophes go before the split.
const words = (s: string) => s.toLowerCase().replace(/['\u2018\u2019]/g, "").replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim().split(/\s+/).filter(Boolean);
const clean = (name: string) => name.replace(/ \(.*\)$/, "").trim();

function tuning(w: Wanted): Tuning {
  // A kind the home chose ("Chicken, boneless") is searched and matched its own way; the usual pack stays.
  const kind = kindOf(w);
  const base = (w.item_id && TUNED[w.item_id]) || {};
  const t: Tuning = kind ? { ...base, q: kind.q, must: kind.must ?? base.must, avoid: kind.avoid ?? base.avoid } : base;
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
  return kindOf(w)?.q || (w.item_id && TUNED[w.item_id]?.q) || clean(w.name).toLowerCase();
}

export interface Ranked extends ZeptoProduct {
  fits: boolean; // Sorted believes this is the thing asked for
  why: string; // "Bought before", "Top rated", "Usual pack", "Closest pack", or why not
}

// Brackets that say which one, not another name for it: "Urad dal (white)".
export const NOT_A_NAME = new Set(["white", "black", "green", "red", "yellow", "fresh"]);
const one = (w: string) => w.replace(/s$/, "");

/**
 * How a thing that isn't tuned is known in a product's name, the surest first: all the words of its
 * name; another name it has ("Gram flour (besan)" is besan too), or the same words as one or many;
 * and with three words or more, all but the first, which is a brand or a detail ("Amul brown bread").
 * One word of several is never enough: tomatoes are not tomato ketchup.
 */
function namedAs(w: Wanted): ((product: string[]) => boolean)[] {
  const own = words(clean(w.name));
  const all = (ws: string[]) => (p: string[]) => ws.every((x) => p.some((y) => y.startsWith(x)));
  const same = (ws: string[]) => (p: string[]) => ws.every((x) => p.some((y) => one(y) === one(x)));
  const bracket = words(/\(([^)]*)\)/.exec(w.name)?.[1] ?? "");
  const others = [...(w.names ?? []).map(words), ...(bracket.length === 1 && !NOT_A_NAME.has(bracket[0]!) ? [bracket] : [])]
    // "sauce" alone says too little to be tomato ketchup.
    .filter((n) => n.length && !(n.length === 1 && NOT_THE_THING.includes(n[0]!) && !own.includes(n[0]!)));
  return [
    all(own),
    (p) => [own, ...others].some((n) => same(n)(p)),
    ...(own.length > 2 ? [all(own.slice(1))] : []),
  ];
}

/** Fewer ratings count for less: 5★ from 3 people is not better than 4.4★ from 2,000. No stars counts as ordinary. */
const PRIOR = { stars: 4, people: 20 };
export function ratingScore(p: Pick<ZeptoProduct, "rating" | "ratingCount">): number | null {
  if (typeof p.rating !== "number" || !Number.isFinite(p.rating) || p.rating <= 0 || p.ratingCount === 0) return null; // rated by nobody is no rating
  const n = p.ratingCount ?? PRIOR.people;
  return Math.round(((p.rating * n + PRIOR.stars * PRIOR.people) / (n + PRIOR.people)) * 100) / 100;
}

/** "940", "2.1k", "10 lakh". */
export function countText(n: number): string {
  const short = (x: number) => x.toFixed(x >= 9.95 ? 0 : 1).replace(/\.0$/, "");
  return n >= 99_500 ? `${short(n / 100_000)} lakh` : n >= 1000 ? `${short(n / 1000)}k` : String(n);
}

/** "4.4★ from 2.1k ratings", or "4.4★" when Zepto gives no count. */
export function ratingText(p: Pick<ZeptoProduct, "rating" | "ratingCount">): string | null {
  if (ratingScore(p) === null) return null;
  const n = p.ratingCount;
  const count = !n ? "" : ` from ${countText(n)} rating${n === 1 ? "" : "s"}`;
  return `${p.rating!.toFixed(1)}★${count}`;
}

/**
 * Zepto's whole search list for one thing, best first. The family sees all of it to pick a brand;
 * Sorted puts the first one that fits in the cart. Order: what this home bought before, then the
 * usual pack (the smallest that covers it), then the cheapest. Stars decide only between packs that
 * are nearly the same buy: the usual size or up to half as much again, for at most 30% more than the
 * cheapest of them. A better star never buys four litres of milk, or ghee at four times the price.
 */
const NEAR_SIZE = Math.log2(1.5);
const NEAR_PRICE = 1.3;
/** Fewer people than this say too little to call anything top rated. */
const ENOUGH_RATINGS = 20;
export function rankProducts(w: Wanted, products: ZeptoProduct[], boughtBefore: ReadonlySet<string> = new Set()): Ranked[] {
  const t = tuning(w);
  const own = new Set(words(clean(w.name)));
  const tuned = Boolean((w.item_id && TUNED[w.item_id]) || kindOf(w));
  // Tuned things: the words as given, anywhere in the name. Everything else: its own names (namedAs), and the general avoid list.
  const must = t.must ?? [];
  const avoid = tuned ? t.avoid ?? [] : NOT_THE_THING.filter((a) => !own.has(a));
  const has = (text: string, term: string | string[]) => (Array.isArray(term) ? term.some((x) => text.includes(x)) : text.includes(term));
  const badWord = (p: ZeptoProduct) => {
    const name = p.name.toLowerCase();
    const spaced = ` ${words(p.name).join(" ")} `;
    return p.isAd ? "an advert" : avoid.find((a) => (tuned ? name.includes(a) : spaced.includes(` ${a} `) || spaced.includes(` ${a}s `)));
  };
  // The surest way of knowing it that finds something to buy on this shelf is the one used.
  const ways = tuned ? [] : namedAs(w);
  const way = ways.find((is) => products.some((p) => p.inStock && !badWord(p) && is(words(p.name)))) ?? ways[0];
  const scored = products.map((p) => {
    const name = p.name.toLowerCase();
    const named = way ? way(words(p.name)) : must.every((m) => has(name, m));
    const bad = badWord(p);
    const pack = parsePack(p.pack) ?? parsePack(p.name);
    const size = pack?.grams ?? pack?.ml ?? pack?.count ?? null;
    const want = pack?.grams != null ? t.grams : pack?.ml != null ? t.ml : pack?.count != null ? t.count : undefined;
    // 0 is the usual pack. A bigger pack is a little worse; a pack too small to cover it is worse still.
    const off = size == null || want == null ? 3 : size >= want ? Math.log2(size / want) : 2 + Math.log2(want / size);
    const before = boughtBefore.has(p.variantId);
    const fits = named && !bad && p.inStock;
    const why = !p.inStock ? "Out of stock" : bad ? `Looks like ${bad}` : !named ? "A different thing" : before ? "Bought before" : off === 0 ? "Usual pack" : off < 3 ? "Closest pack" : "";
    return { p: { ...p, fits, why } as Ranked, off, key: [fits ? 0 : 1, before ? 0 : 1] };
  });
  const sized = scored.filter((s) => s.p.fits && s.off <= NEAR_SIZE);
  const dearest = Math.min(...sized.map((s) => s.p.pricePaise)) * NEAR_PRICE;
  for (const s of scored) {
    const near = sized.includes(s) && s.p.pricePaise <= dearest;
    s.key.push(near ? 0 : 1, near ? -Math.round((ratingScore(s.p) ?? PRIOR.stars) * 10) : 0, Math.round(s.off * 4), s.p.pricePaise);
  }
  scored.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i]! - b.key[i]!;
    return 0;
  });
  const out = scored.map((s) => s.p);
  // Said only when it is so: rated well, by enough people, and nothing else that fits is rated higher.
  const top = out[0];
  const beats = (p: Ranked) => ratingScore(p) !== null && (ratingScore(p)! > ratingScore(top!)! || (p.rating! > top!.rating! && (p.ratingCount ?? ENOUGH_RATINGS) >= ENOUGH_RATINGS));
  if (top?.fits && top.why !== "Bought before" && ratingScore(top) !== null && top.rating! >= PRIOR.stars && (top.ratingCount ?? 0) >= ENOUGH_RATINGS && !out.some((p) => p !== top && p.fits && beats(p))) top.why = "Top rated";
  return out;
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
  // "₹119.50", never "₹119.5".
  return `₹${r.toLocaleString("en-IN", Number.isInteger(r) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const things = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/** What the home is told when Sorted has filled the cart. */
export function fillNotice(added: number, totalPaise: number, notFound: string[], names: string[] = []): { title: string; body: string } {
  const miss = notFound.length ? ` Couldn't find on Zepto: ${notFound.map(clean).join(", ")}.` : "";
  // Say what Sorted put in the cart, by name: nobody should find a thing there they were not told about.
  const what = names.length ? `Sorted added: ${names.slice(0, 8).join(", ")}${names.length > 8 ? ` and ${names.length - 8} more` : ""}. Open Groceries to remove any you don't want, change brands or add things, then pay.` : "Open Groceries to change brands or add things, then pay.";
  return {
    title: `Tomorrow is ready to stock: ${things(added)} in your Zepto cart, about ${paiseText(totalPaise)}`,
    body: `${what} Zepto brings it in minutes, so pay when someone is home to take it. Nothing is ordered until someone taps Pay.${miss}`,
  };
}

/** After the 7 pm fill: what the home approved later went in too. */
export function topUpNotice(names: string[], count: number, totalPaise: number, notFound: string[]): { title: string; body: string } {
  const miss = notFound.length ? ` Couldn't find on Zepto: ${notFound.map(clean).join(", ")}.` : "";
  return {
    title: names.length ? `Added to your Zepto cart: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}` : "Couldn't add to your Zepto cart",
    body: `${names.length ? `Now ${things(count)}, about ${paiseText(totalPaise)}. Nothing is ordered until someone taps Pay.` : "Add it yourself in Groceries."}${miss}`,
  };
}

export function reminderNotice(count: number, cook: string): { title: string; body: string } {
  return {
    title: `${things(count)} still in your Zepto cart, not paid`,
    body: `${cook} comes within the hour. Pay now and Zepto usually reaches before cooking starts.`,
  };
}

export type OrderStatus = "awaiting_payment" | "paid" | "failed";

/** Zepto's own word for an order, read as one of three things. */
export function readOrderStatus(text: string | null | undefined): OrderStatus {
  const s = (text ?? "").toLowerCase();
  if (/fail|cancel|expire|declin|reject|refund|abandon/.test(s)) return "failed";
  if (/paid|success|captur|confirm|placed|pack|pick|dispatch|way|arriv|deliver|complete|accept|process/.test(s) && !/pending|await|initiat|unpaid/.test(s)) return "paid";
  return "awaiting_payment";
}
