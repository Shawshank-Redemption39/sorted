// What stands beside what on the grocery pages. No database, no network.
//
//   - a search in the order a home expects: what it buys, then more from the brand it buys, then the rest,
//   - on a product's page: its other packs, what is like it, and what is cooked with it.

import { findItemsInText, type NamedItem } from "../catalog/names.ts";
import { kindOfProduct, kindsFor } from "./kinds.ts";
import { rankProducts, type ZeptoProduct } from "./zepto.ts";

type Named = Pick<ZeptoProduct, "name"> & Partial<Pick<ZeptoProduct, "brand">>;
type Shelved = Named & Pick<ZeptoProduct, "variantId" | "inStock" | "pack">;

const words = (s: string) => s.toLowerCase().replace(/['\u2018\u2019]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
// First words that say what a thing is like, not who makes it.
const NOT_A_BRAND = new Set(["fresh", "farm", "organic", "premium", "whole", "white", "brown", "red", "green", "yellow", "black", "baby", "large", "small", "big", "sweet", "raw", "cut", "peeled", "desi", "country", "natural", "pure", "hydroponic", "imported", "indian", "chicken", "mutton", "fish"]);

/** Who makes it: as Zepto says, else the first word of its name when that can be a brand. `thing`: the words for what it is ("Tomato"). */
export function brandOf(p: Named, thing: string[] = []): string | null {
  const said = p.brand?.trim();
  if (said) return said;
  const [first, ...rest] = p.name.trim().split(/\s+/);
  if (!first || !rest.length) return null;
  const w = words(first)[0];
  return !w || /^\d/.test(w) || NOT_A_BRAND.has(w) || thing.some((t) => words(t).includes(w)) ? null : first;
}
const same = (a: string | null, b: string | null) => a !== null && b !== null && words(a).join(" ") === words(b).join(" ");

/** Is this product the catalog thing, of any kind? Curry cut and boneless are both chicken; ketchup is not tomato. */
export function isItem(item: NamedItem, p: Named): boolean {
  if (kindsFor(item.id) && kindOfProduct(item.id, p.name)) return true;
  const asked = { variantId: "", storeProductId: "", brand: null, pack: null, pricePaise: 0, mrpPaise: null, inStock: true, image: null, name: p.name };
  return rankProducts({ item_id: item.id, name: item.name, names: item.names }, [asked])[0]!.fits;
}

/** Which catalog thing a product is, from its name alone: "Licious Chicken Curry Cut" is chicken. */
export function itemOfProduct(p: Named, items: NamedItem[]): string | null {
  const byId = new Map(items.map((i) => [i.id, i]));
  // The longest name in it says most: "green chilli", not "chilli".
  const found = findItemsInText(p.name, items).sort((a, b) => b.matched.length - a.matched.length);
  return found.find((x) => isItem(byId.get(x.item)!, p))?.item ?? null;
}

/** A product's name without its brand and its size: "Kissan Tomato Ketchup 450 g" is "tomato ketchup". */
export function plainProduct(p: Named): string {
  const brand = new Set(words(brandOf(p) ?? ""));
  const all = words(p.name.replace(/\b\d+(?:\.\d+)?\s*(?:kgs?|gms?|g|ml|ltr|l|litres?|pcs?|pieces?|packs?|units?)\b/gi, " "));
  const left = all.filter((w) => !brand.has(w));
  return (left.length ? left : all).slice(-3).join(" ");
}

export interface SearchGroup<T> {
  what: "mine" | "brand" | "rest";
  brand?: string; // the one brand of a "brand" group, when it is one
  products: T[];
}

/**
 * A search as this home would want it. `past`: what it bought before, on any shelf; `isIt`: is this the
 * thing searched for? What isn't it, or is sold out, goes last in its group; otherwise Zepto's order stays.
 */
export function searchGroups<T extends Shelved>(found: T[], past: Named[], o: { bought: (p: T) => boolean; isIt: (p: Named) => boolean; thing?: string[] }): SearchGroup<T>[] {
  const brands = past.filter(o.isIt).map((p) => brandOf(p, o.thing)).filter((b): b is string => b !== null);
  const of = (p: T) => (!o.isIt(p) ? "rest" : o.bought(p) ? "mine" : brands.some((b) => same(b, brandOf(p, o.thing))) ? "brand" : "rest");
  const last = (p: T) => (o.isIt(p) ? 0 : 2) + (p.inStock ? 0 : 1);
  return (["mine", "brand", "rest"] as const).flatMap((what) => {
    const products = found.filter((p) => of(p) === what).sort((a, b) => last(a) - last(b));
    if (!products.length) return [];
    const makers = new Set(products.map((p) => words(brandOf(p, o.thing) ?? "").join(" ")));
    return [{ what, products, ...(what === "brand" && makers.size === 1 ? { brand: brandOf(products[0]!, o.thing)! } : {}) }];
  });
}

const bare = (p: Named) => words(p.name.replace(/\b\d+(?:\.\d+)?\s*(?:kgs?|gms?|g|ml|ltr|l|litres?|pcs?|pieces?|packs?|units?)\b/gi, " ")).join(" ");
/** The same product in another size. */
const samePack = (a: Named, b: Named) => bare(a) === bare(b) && (!a.brand || !b.brand || same(a.brand, b.brand));

/** This product in every size there is, itself among them. Alone, there is nothing to choose. */
export function otherPacks<T extends Shelved>(p: T, shelf: T[]): T[] {
  const packs = [p, ...shelf.filter((x) => x.variantId !== p.variantId && x.inStock && x.pack !== p.pack && samePack(x, p))];
  return packs.filter((x, i) => packs.findIndex((y) => y.pack === x.pack) === i);
}

/** Like this one, the likest first: its brand, then its kind, then what the home buys. Never itself in another size, nor what is sold out. */
export function similarProducts<T extends Shelved>(p: T, shelf: T[], o: { item: NamedItem | null; bought: (p: T) => boolean; most?: number }): T[] {
  const thing = o.item ? [o.item.name, ...o.item.names] : [];
  const kind = (x: Named) => (o.item && kindOfProduct(o.item.id, x.name)?.key) || null;
  const noun = plainProduct(p).split(" ").at(-1)!;
  const like = (x: T) => (o.item ? isItem(o.item, x) : words(x.name).some((w) => w === noun || w === `${noun}s` || `${w}s` === noun));
  const score = (x: T) => (same(brandOf(x, thing), brandOf(p, thing)) ? 3 : 0) + (kind(p) && kind(x) === kind(p) ? 2 : 0) + (o.bought(x) ? 1.5 : 0);
  return shelf
    .filter((x) => x.variantId !== p.variantId && x.inStock && !samePack(x, p) && like(x))
    .sort((a, b) => score(b) - score(a))
    .slice(0, o.most ?? 10);
}

/** What is cooked with it, the most often first, from Sorted's own dishes. A thing in fewer than two dishes says too little. */
export function cookedWith(item: string, dishes: { ingredients: { item_id: string | null }[] }[], most = 5): string[] {
  const n = new Map<string, number>();
  let all = 0;
  for (const d of dishes) {
    const ids = new Set(d.ingredients.flatMap((x) => (x.item_id ? [x.item_id] : [])));
    if (!ids.delete(item)) continue;
    all++;
    for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
  }
  if (all < 2) return [];
  return [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, most).map(([id]) => id);
}
