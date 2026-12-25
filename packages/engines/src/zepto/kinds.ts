// Which kind: "chicken" can mean curry cut with the bone, boneless, breast or keema, and they are
// different things to buy. For the things where the kind matters, these are the kinds a home picks
// from (in a dropdown, wherever the thing is added or bought), and how each is found on Zepto.
// No database, no network.
//
// The kind travels in the list row's name: "Chicken, boneless". Nothing else changes: the cook
// side never sees the list, and a name with no kind is bought the usual way.

export interface Kind {
  key: string;
  label: string; // "Boneless", as the family sees it; "(…)" is a hint, left out of the row's name
  q: string; // what to type into Zepto's search
  must?: (string | string[])[]; // every entry has to be in the product's name (a list means any one of them)
  avoid?: string[]; // and none of these
}

export interface Kinds {
  ask: string; // "Which chicken?"
  kinds: Kind[]; // the usual one first
}

const MEAT_AVOID = ["frozen", "marinated", "masala", "ready", "nuggets", "sausage", "salami", "kebab", "tikka", "seekh", "pickle"];

export const KINDS: Record<string, Kinds> = {
  chicken: {
    ask: "Which chicken?",
    kinds: [
      { key: "curry_cut", label: "Curry cut (with bone)", q: "chicken curry cut", must: ["chicken", "curry cut"], avoid: [...MEAT_AVOID, "boneless", "with skin"] },
      { key: "boneless", label: "Boneless", q: "chicken boneless", must: ["chicken", "boneless"], avoid: [...MEAT_AVOID, "keema", "mince", "breast"] },
      { key: "breast", label: "Breast (boneless)", q: "chicken breast", must: ["chicken", "breast"], avoid: MEAT_AVOID },
      { key: "drumsticks", label: "Drumsticks", q: "chicken drumsticks", must: ["chicken", ["drumstick", "leg"]], avoid: MEAT_AVOID },
      { key: "keema", label: "Keema (mince)", q: "chicken keema", must: ["chicken", ["keema", "mince"]], avoid: MEAT_AVOID },
      { key: "whole", label: "Whole bird", q: "whole chicken", must: ["chicken", "whole"], avoid: MEAT_AVOID },
    ],
  },
  mutton: {
    ask: "Which mutton?",
    kinds: [
      { key: "curry_cut", label: "Curry cut (with bone)", q: "mutton curry cut", must: [["mutton", "goat"], "curry cut"], avoid: [...MEAT_AVOID, "boneless"] },
      { key: "boneless", label: "Boneless", q: "mutton boneless", must: [["mutton", "goat"], "boneless"], avoid: [...MEAT_AVOID, "keema", "mince"] },
      { key: "keema", label: "Keema (mince)", q: "mutton keema", must: [["mutton", "goat"], ["keema", "mince"]], avoid: MEAT_AVOID },
      { key: "chops", label: "Chops", q: "mutton chops", must: [["mutton", "goat"], "chop"], avoid: MEAT_AVOID },
    ],
  },
  fish: {
    ask: "Which fish?",
    kinds: [
      { key: "rohu", label: "Rohu", q: "rohu fish", must: ["rohu"], avoid: MEAT_AVOID },
      { key: "surmai", label: "Surmai (seer fish)", q: "surmai seer fish", must: [["surmai", "seer"]], avoid: MEAT_AVOID },
      { key: "pomfret", label: "Pomfret", q: "pomfret", must: ["pomfret"], avoid: MEAT_AVOID },
      { key: "basa", label: "Basa fillet (boneless)", q: "basa fillet", must: ["basa"], avoid: MEAT_AVOID },
      { key: "salmon", label: "Salmon", q: "salmon fish", must: ["salmon"], avoid: MEAT_AVOID },
    ],
  },
  prawns: {
    ask: "Which prawns?",
    kinds: [
      { key: "cleaned", label: "Cleaned and deveined", q: "prawns cleaned deveined", must: [["prawn", "shrimp"], ["clean", "devein"]], avoid: MEAT_AVOID },
      { key: "whole", label: "Whole (shell on)", q: "prawns whole", must: [["prawn", "shrimp"]], avoid: [...MEAT_AVOID, "clean", "devein"] },
    ],
  },
  egg: {
    ask: "Which eggs?",
    kinds: [
      { key: "white", label: "White", q: "white eggs", must: ["egg"], avoid: ["brown", "quail", "duck", "boiled", "powder", "noodle", "country", "desi"] },
      { key: "brown", label: "Brown", q: "brown eggs", must: ["egg", "brown"], avoid: ["quail", "duck", "boiled", "powder", "noodle"] },
      { key: "desi", label: "Desi (country)", q: "country eggs desi", must: ["egg", ["country", "desi", "nati", "kadaknath"]], avoid: ["quail", "duck", "boiled", "powder"] },
    ],
  },
  milk: {
    ask: "Which milk?",
    kinds: [
      { key: "toned", label: "Toned", q: "toned milk", must: ["milk", "toned"], avoid: ["uht", "tetra", "double", "powder", "shake", "flavoured"] },
      { key: "full_cream", label: "Full cream", q: "full cream milk", must: ["milk", ["full cream", "gold", "whole"]], avoid: ["uht", "tetra", "powder", "shake", "flavoured"] },
      { key: "double_toned", label: "Double toned (light)", q: "double toned milk", must: ["milk", ["double toned", "slim", "skimmed"]], avoid: ["powder", "shake", "flavoured"] },
      { key: "cow", label: "Cow milk", q: "cow milk", must: ["milk", "cow"], avoid: ["powder", "shake", "flavoured", "ghee"] },
      { key: "buffalo", label: "Buffalo milk", q: "buffalo milk", must: ["milk", "buffalo"], avoid: ["powder", "shake", "ghee"] },
    ],
  },
  paneer: {
    ask: "Which paneer?",
    kinds: [
      { key: "regular", label: "Regular", q: "paneer", must: ["paneer"], avoid: ["masala", "tikka", "bhurji", "frozen", "tofu", "low fat", "lite"] },
      { key: "malai", label: "Malai (soft)", q: "malai paneer", must: ["paneer", ["malai", "soft", "fresh"]], avoid: ["masala", "tikka", "frozen", "tofu"] },
      { key: "low_fat", label: "Low fat", q: "low fat paneer", must: ["paneer", ["low fat", "lite", "light"]], avoid: ["masala", "tikka", "frozen", "tofu"] },
    ],
  },
  rice: {
    ask: "Which rice?",
    kinds: [
      { key: "sona_masoori", label: "Sona masoori", q: "sona masoori rice", must: ["sona", "rice"], avoid: ["brown", "poha", "flour", "idli"] },
      { key: "basmati", label: "Basmati", q: "basmati rice", must: ["basmati"], avoid: ["brown", "flour", "ready", "biryani kit"] },
      { key: "kolam", label: "Kolam", q: "kolam rice", must: ["kolam"], avoid: ["brown", "flour"] },
      { key: "brown", label: "Brown rice", q: "brown rice", must: ["brown", "rice"], avoid: ["flour", "poha", "cakes"] },
    ],
  },
  atta: {
    ask: "Which atta?",
    kinds: [
      { key: "whole_wheat", label: "Whole wheat", q: "whole wheat atta", must: ["atta"], avoid: ["multigrain", "multi grain", "bread", "noodles", "ragi", "jowar", "bajra", "biscuit", "cookies"] },
      { key: "chakki", label: "Chakki fresh", q: "chakki atta", must: ["atta", "chakki"], avoid: ["multigrain", "multi grain", "bread", "noodles"] },
      { key: "multigrain", label: "Multigrain", q: "multigrain atta", must: ["atta", ["multigrain", "multi grain"]], avoid: ["bread", "noodles", "biscuit"] },
    ],
  },
  cooking_oil: {
    ask: "Which oil?",
    kinds: [
      { key: "sunflower", label: "Sunflower", q: "sunflower oil", must: ["sunflower", "oil"], avoid: ["hair"] },
      { key: "groundnut", label: "Groundnut", q: "groundnut oil", must: [["groundnut", "peanut"], "oil"], avoid: ["hair", "butter"] },
      { key: "rice_bran", label: "Rice bran", q: "rice bran oil", must: ["rice bran", "oil"], avoid: ["hair"] },
      { key: "soyabean", label: "Soyabean", q: "soyabean oil", must: [["soyabean", "soybean", "soya"], "oil"], avoid: ["hair", "chunks"] },
    ],
  },
  bread: {
    ask: "Which bread?",
    kinds: [
      { key: "whole_wheat", label: "Whole wheat", q: "whole wheat bread", must: ["bread", ["wheat", "atta"]], avoid: ["crumbs", "garlic", "bun", "pav", "toast", "rusk", "pizza"] },
      { key: "white", label: "White", q: "white bread sandwich", must: ["bread"], avoid: ["wheat", "brown", "multigrain", "crumbs", "garlic", "bun", "rusk", "pizza"] },
      { key: "brown", label: "Brown", q: "brown bread", must: ["bread", "brown"], avoid: ["crumbs", "garlic", "bun", "rusk"] },
      { key: "multigrain", label: "Multigrain", q: "multigrain bread", must: ["bread", ["multigrain", "multi grain"]], avoid: ["crumbs", "bun", "rusk"] },
    ],
  },
};

/** "Curry cut (with bone)" → "curry cut": the words that go in the row's name. */
const short = (label: string) => label.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
const plainName = (name: string) => name.replace(/ \(.*\)$/, "").trim();

/** The kinds to choose from for a thing on the list, by its catalog id. Null when the kind doesn't matter. */
export function kindsFor(itemId: string | null | undefined): Kinds | null {
  return (itemId && KINDS[itemId]) || null;
}

/** The kinds for something a person typed ("chicken", "Chicken", "eggs"), when it is one of these things. */
export function kindsForWord(word: string, catalog: { id: string; name: string; names?: string[] }[] = []): { itemId: string; kinds: Kinds } | null {
  const w = word.trim().toLowerCase();
  if (!w) return null;
  if (KINDS[w]) return { itemId: w, kinds: KINDS[w]! };
  const hit = catalog.find((i) => KINDS[i.id] && [i.name, ...(i.names ?? [])].some((n) => n.toLowerCase() === w));
  return hit ? { itemId: hit.id, kinds: KINDS[hit.id]! } : null;
}

/** The row's name with the kind in it: "Chicken, boneless". */
export function nameWithKind(itemName: string, kind: Kind): string {
  return `${plainName(itemName)}, ${short(kind.label)}`;
}

/** The kind a row's name carries ("Chicken, boneless" → Boneless), or null. */
export function kindOf(w: { item_id?: string | null; name: string }): Kind | null {
  const k = kindsFor(w.item_id);
  if (!k) return null;
  const after = w.name.includes(",") ? w.name.slice(w.name.indexOf(",") + 1).trim().toLowerCase() : "";
  if (!after) return null;
  return k.kinds.find((x) => short(x.label) === after || x.key.replace(/_/g, " ") === after) ?? null;
}

/** Which kind a product is, read from its name: "Licious Chicken Boneless Cubes" → Boneless. Null when it is none of them. */
export function kindOfProduct(itemId: string | null | undefined, productName: string): Kind | null {
  const name = productName.toLowerCase();
  const has = (m: string | string[]) => (Array.isArray(m) ? m.some((x) => name.includes(x)) : name.includes(m));
  return kindsFor(itemId)?.kinds.find((k) => (k.must ?? []).every(has) && !(k.avoid ?? []).some((a) => name.includes(a))) ?? null;
}

/** What a home's "always buy this brand" choice is filed under: the catalog item and its kind, or the thing's name. */
export function usualKey(w: { item_id?: string | null; name: string }): string {
  const kind = kindOf(w);
  return w.item_id ? (kind ? `${w.item_id}:${kind.key}` : w.item_id) : plainName(w.name).toLowerCase();
}

/**
 * A plain ask ("Chicken") as the kind this home buys. A home that always buys boneless, or has only
 * ever bought boneless, should not be sent curry cut. In order: the kind it chose to always buy, then
 * the kinds it bought before (the usual one if that is among them). With nothing to go on, or when the
 * ask already names a kind, it stays as it was.
 */
export function asUsualKind<T extends { item_id: string | null; name: string }>(w: T, always: Record<string, string>, bought: { variantId: string; name: string }[]): T {
  const k = kindsFor(w.item_id);
  if (!k || !w.item_id || kindOf(w)) return w;
  const as = (kind: Kind): T => ({ ...w, name: nameWithKind(w.name, kind) });
  const chosen = k.kinds.filter((x) => always[`${w.item_id}:${x.key}`]);
  const plain = always[w.item_id];
  if (plain) {
    // The last "always" tapped on the plain ask is kept under the plain name too, so it says which kind.
    const past = bought.find((p) => p.variantId === plain);
    const kind = chosen.find((x) => always[`${w.item_id}:${x.key}`] === plain) ?? (past && kindOfProduct(w.item_id, past.name));
    return kind ? as(kind) : w;
  }
  if (chosen[0]) return as(chosen[0]);
  const had = bought.map((p) => kindOfProduct(w.item_id, p.name)).filter((x): x is Kind => x !== null);
  const first = k.kinds.find((x) => had.includes(x)); // the usual one is listed first
  return first ? as(first) : w;
}
