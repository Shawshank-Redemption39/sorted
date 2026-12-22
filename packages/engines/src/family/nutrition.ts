// Estimates for the family: grams for the people eating, calories, protein, carbs and fat a
// plate, what a plate costs, how a week ate, and food spend against a budget. Pure: the data
// comes in, numbers come out. Every number here is an estimate and the app says so.
// Sources of the per-item values: catalog/nutrition.yaml (IFCT 2017, rounded).

export type Per100 = [kcal: number, protein: number, carbs: number, fat: number];

export interface NutritionEntry {
  per100: Per100;
  lot?: number;
  little?: number;
  piece?: number;
  pack?: number;
  masala?: number;
}

/** What the estimates need to know about one catalog item. */
export interface ItemFacts {
  id: string;
  name: string;
  shelf: string;
  price: number | null; // typical price in rupees, per `per`
  per: string | null; // "kg", "100 g", "piece", "bunch", "500 ml packet", "dozen"
  n: NutritionEntry | null;
  /** A price this home paid on Zepto: rupees for `grams`. Wins over the typical price. */
  zepto?: { rupees: number; grams: number } | null;
}

export interface RecipeLine {
  item_id: string;
  role: "main" | "garnish" | "masala";
  amount_kind: "lot" | "little" | "count";
  amount_count: number | null;
}

export interface PlateLine {
  item_id: string;
  name: string;
  role: RecipeLine["role"];
  grams: number | null; // for all the people eating
  pieces: number | null; // when the recipe counts pieces: 2 onions
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  cost: number | null;
  zeptoPrice: boolean;
}

export interface Plate {
  lines: PlateLine[];
  people: number;
  /** One plate: the whole dish divided by the people eating. */
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  cost: number | null; // rupees a plate; null when no price is known for the main ingredients
  /** Main ingredients with no weight or nutrition on file, so they are left out of the sums. */
  unknown: string[];
}

const SPICE: Per100 = [320, 12, 50, 10];
const SPICE_GRAMS = 3;
const ZERO: Per100 = [0, 0, 0, 0];

/** Grams of this line for 4 people, the size Sorted's recipes are written for. */
export function gramsFor4(line: RecipeLine, item: ItemFacts | undefined): number | null {
  const n = item?.n ?? null;
  if (line.role === "masala") return n?.masala ?? (n ? (n.little ?? null) : item?.shelf === "masalas" || !item ? SPICE_GRAMS : null);
  if (!n) return null;
  if (line.amount_kind === "count") return n.piece != null && line.amount_count != null ? n.piece * line.amount_count : null;
  if (line.amount_kind === "lot") return n.lot ?? (n.piece != null ? n.piece * 2 : null);
  return n.little ?? (n.lot != null ? Math.round(n.lot / 4) : n.piece ?? null);
}

/** Grams in one unit of the price: "kg" is 1000, "500 ml packet" is 500, "dozen" is 12 pieces. */
export function gramsInPriceUnit(item: Pick<ItemFacts, "per" | "n">): number | null {
  const per = (item.per ?? "").trim().toLowerCase();
  if (!per) return null;
  const m = per.match(/^(\d+(?:\.\d+)?)\s*(kg|g|ml|l|litre)\b/);
  if (m) {
    const v = Number(m[1]);
    return m[2] === "kg" || m[2] === "l" || m[2] === "litre" ? v * 1000 : v;
  }
  if (per === "kg" || per === "litre" || per === "l") return 1000;
  if (per === "dozen") return item.n?.piece != null ? item.n.piece * 12 : null;
  if (per === "piece") return item.n?.piece ?? null;
  return item.n?.pack ?? item.n?.piece ?? null; // bunch, packet, box, jar, bottle
}

/** Rupees a gram: the home's own Zepto price when there is one, else the typical price. */
export function rupeesPerGram(item: ItemFacts): { value: number; zepto: boolean } | null {
  if (item.zepto && item.zepto.grams > 0) return { value: item.zepto.rupees / item.zepto.grams, zepto: true };
  if (item.price == null) return null;
  const g = gramsInPriceUnit(item);
  return g ? { value: item.price / g, zepto: false } : null;
}

/** Reads a Zepto pack size such as "1 kg", "500 g", "1 L", "200 ml", "2 x 500 g". */
export function packGrams(pack: string | null | undefined): number | null {
  const s = (pack ?? "").toLowerCase().replace(/,/g, "");
  const m = s.match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|ml|l|ltr|litre)\b/);
  if (!m) return null;
  const times = m[1] ? Number(m[1]) : 1;
  const v = Number(m[2]);
  const unit = m[3]!;
  return times * (unit === "kg" || unit === "l" || unit === "ltr" || unit === "litre" ? v * 1000 : v);
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** One dish for `people`: each ingredient's amount, and a plate's calories, protein and cost. */
export function plateOf(lines: RecipeLine[], items: Map<string, ItemFacts>, people: number): Plate {
  const k = Math.max(people, 1) / 4;
  const out: PlateLine[] = [];
  const unknown: string[] = [];
  let pricedMain = 0;
  let mains = 0;
  for (const line of lines) {
    const item = items.get(line.item_id);
    const g4 = gramsFor4(line, item);
    const name = item?.name ?? line.item_id;
    if (g4 == null) {
      if (line.role !== "masala") unknown.push(name);
      continue;
    }
    const grams = g4 * k;
    const per100 = item?.n?.per100 ?? (line.role === "masala" ? SPICE : ZERO);
    const price = item ? rupeesPerGram(item) : null;
    if (line.role === "main") {
      mains++;
      if (price) pricedMain++;
    }
    out.push({
      item_id: line.item_id,
      name,
      role: line.role,
      grams,
      pieces: line.amount_kind === "count" && line.role !== "masala" && line.amount_count != null ? line.amount_count * k : null,
      kcal: (per100[0] * grams) / 100,
      protein: (per100[1] * grams) / 100,
      carbs: (per100[2] * grams) / 100,
      fat: (per100[3] * grams) / 100,
      cost: price ? price.value * grams : null,
      zeptoPrice: Boolean(price?.zepto),
    });
  }
  const sum = (f: (l: PlateLine) => number) => out.reduce((s, l) => s + f(l), 0);
  const n = Math.max(people, 1);
  return {
    lines: out,
    people: n,
    kcal: Math.round(sum((l) => l.kcal) / n),
    protein: round1(sum((l) => l.protein) / n),
    carbs: round1(sum((l) => l.carbs) / n),
    fat: round1(sum((l) => l.fat) / n),
    cost: mains && pricedMain === mains ? Math.round(sum((l) => l.cost ?? 0) / n) : null,
    unknown,
  };
}

/** "300 g", "1.2 kg", "2 onions" style amount for one line, for the people eating. */
export function amountText(l: Pick<PlateLine, "grams" | "pieces">): string {
  if (l.grams == null) return "";
  const g = l.grams;
  const grams = g >= 1000 ? `${round1(g / 1000)} kg` : `${g >= 100 ? Math.round(g / 10) * 10 : Math.max(1, Math.round(g))} g`;
  if (l.pieces != null) {
    const p = Math.round(l.pieces * 2) / 2;
    return `${p % 1 ? p.toFixed(1) : p} ${p === 1 ? "piece" : "pieces"} · ${grams}`;
  }
  return grams;
}

// ---------- A week of meals ----------

/** A day's needs for a moderately active adult, rounded (ICMR-NIN 2020 dietary guidelines). */
export const DAY_NEEDS = { kcal: 2000, protein: 60, carbs: 260, fat: 65 } as const;

export interface EatenMeal {
  date: string;
  meal: string;
  people: number;
  plates: Plate[]; // one per dish, already for `people`
}

export interface EatenDay {
  date: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  meals: number;
}

/** Per person, per day: the sum of one plate of every dish of every meal that day. */
export function eatenDays(meals: EatenMeal[]): EatenDay[] {
  const byDay = new Map<string, EatenDay>();
  for (const m of meals) {
    if (!m.plates.length) continue;
    const d = byDay.get(m.date) ?? { date: m.date, kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 };
    for (const p of m.plates) {
      d.kcal += p.kcal;
      d.protein += p.protein;
      d.carbs += p.carbs;
      d.fat += p.fat;
    }
    d.meals++;
    byDay.set(m.date, d);
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, protein: round1(d.protein), carbs: round1(d.carbs), fat: round1(d.fat) }));
}

export function average(days: EatenDay[]) {
  if (!days.length) return null;
  const avg = (f: (d: EatenDay) => number) => days.reduce((s, d) => s + f(d), 0) / days.length;
  return { kcal: Math.round(avg((d) => d.kcal)), protein: Math.round(avg((d) => d.protein)), carbs: Math.round(avg((d) => d.carbs)), fat: Math.round(avg((d) => d.fat)) };
}

/** What a week of cooking cost, from each plate's cost times the people eating. */
export function weekFoodCost(meals: EatenMeal[]): { rupees: number; priced: number; unpriced: number } {
  let rupees = 0;
  let priced = 0;
  let unpriced = 0;
  for (const m of meals)
    for (const p of m.plates) {
      if (p.cost == null) unpriced++;
      else {
        rupees += p.cost * m.people;
        priced++;
      }
    }
  return { rupees: Math.round(rupees), priced, unpriced };
}
