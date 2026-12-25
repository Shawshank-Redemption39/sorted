// How well does the kitchen memory do when nobody helps it? Pretend homes, the real engine and the
// real catalog. Each home secretly uses more or less of each thing than the recipes say, food goes
// off at its own pace, and people buy things without telling Sorted. The habits are guesses.
//   npx tsx scripts/kitchen-sim.ts [homes] [weeks]
import { addDays } from "../packages/engines/src/days/index.ts";
import { answerNeeds, type KitchenEvent, type KitchenFacts, type KitchenItem, type KitchenNeed } from "../packages/engines/src/kitchen/index.ts";
import { loadCatalog } from "./catalog.ts";
import { loadKitchen } from "./kitchen.ts";
import { loadNutrition } from "./nutrition.ts";

const { catalog } = loadCatalog();
const nutrition = loadNutrition();
const kitchen = loadKitchen();

const FRESH: Record<string, number | null> = { fast: 4, week: 7, long: null };
export const simItems = new Map<string, KitchenItem>(
  catalog.items.map((i) => {
    const k = { ...kitchen.shelves[i.shelf], ...kitchen.items[i.id] };
    return [i.id, { id: i.id, name: i.name, shelf: i.shelf, daily_g: k.daily || null, buy_g: k.buy ?? null, keeps_days: k.keeps ?? i.shelf_life_days ?? FRESH[i.freshness] ?? null, everyday: i.assumed_present }];
  }),
);

function grams4(item: string, role: string, amount: string | number): number {
  const n = nutrition[item];
  if (role === "masala") return n?.masala ?? n?.little ?? 3;
  if (typeof amount === "number") return amount * (n?.piece ?? 50);
  if (amount === "lot") return n?.lot ?? (n?.piece ?? 50) * 2;
  return n?.little ?? (n?.lot ? n.lot / 4 : (n?.piece ?? n?.masala ?? 3));
}
const mains = catalog.recipes.filter((r) => {
  const d = catalog.dishes.find((x) => x.id === r.dish_id)!;
  return r.id === r.dish_id && r.flags.diet === "veg" && d.meals.some((m) => m !== "breakfast");
});

export interface WeekScore { checks: number; asked: number; misses: number; needless: number; caught: number }

/** `ask: "all"` is today's app: the cook checks every ingredient. "unsure" asks only what Sorted can't tell.
 * "refill" is where this is going: everything is bought through Sorted, so amounts are known, and when it is
 * in doubt it buys instead of asking, if the food keeps for months or probably isn't there. */
export function simulate(seed: number, weeks: number, ask: "all" | "unsure" | "refill", logs = 0.6): WeekScore[] {
  let s = seed * 7919 + 17;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const bell = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const eaters = 2 + Math.floor(rnd() * 4);
  const home = Math.exp(bell() * 0.2);
  const rate = new Map<string, number>();
  const rateOf = (id: string) => rate.get(id) ?? (rate.set(id, home * Math.exp(bell() * 0.3)), rate.get(id)!);
  const real = new Map<string, { g: number; goesOff: number }[]>();
  const regulars = [...mains].sort(() => rnd() - 0.5).slice(0, 16);
  const events: KitchenEvent[] = [];
  let id = 0;
  const say = (item: string, what: KitchenEvent["what"], at: number, amount_g: number | null, how: KitchenEvent["how"]) =>
    events.push({ id: ++id, item_id: item, name: simItems.get(item)!.name, what, amount_g, how, by: null, detail: null, at: new Date(at).toISOString() });
  const left = (item: string, t: number) => (real.get(item) ?? []).filter((b) => b.goesOff > t).reduce((x, b) => x + b.g, 0);
  const eat = (item: string, g: number, t: number) => {
    const bs = (real.get(item) ?? []).filter((b) => b.goesOff > t);
    for (const b of bs) { const x = Math.min(b.g, g); b.g -= x; g -= x; }
    real.set(item, bs.filter((b) => b.g > 0.5));
  };
  const buy = (item: string, t: number, told: number, atLeast = 0) => {
    if (ask === "refill" && told > 0) told = 1;
    const it = simItems.get(item)!;
    const g = Math.max(it.buy_g!, atLeast * 1.1) * (0.8 + rnd() * 0.5);
    const goesOff = it.keeps_days ? t + it.keeps_days * (0.75 + rnd() * 0.7) * 86_400_000 : Infinity;
    real.set(item, [...(real.get(item) ?? []), { g, goesOff }]);
    if (rnd() < told) say(item, "bought", t, ask === "refill" || rnd() < 0.5 ? Math.round(g) : null, ask === "refill" || rnd() < 0.5 ? "zepto" : "list");
  };

  const start = "2027-01-04";
  const at = (day: number, h: number) => Date.parse(`${addDays(start, day)}T${String(h).padStart(2, "0")}:00:00+05:30`);
  const menu = (day: number): KitchenNeed[] =>
    (["lunch", "dinner"] as const).flatMap((meal) => {
      const r = plans[day * 2 + (meal === "lunch" ? 0 : 1)]!;
      return r.ingredients.map((g) => ({ date: addDays(start, day), meal, item_id: g.item, name: simItems.get(g.item)!.name, grams: (grams4(g.item, g.role, g.amount) * eaters) / 4 }));
    });
  const plans = Array.from({ length: weeks * 14 + 4 }, () => (rnd() < 0.8 ? regulars[Math.floor(rnd() * regulars.length)]! : mains[Math.floor(rnd() * mains.length)]!));

  // A kitchen that already has things in it, which Sorted knows nothing about.
  for (const r of regulars) for (const g of r.ingredients) if (!real.has(g.item) && rnd() < 0.6) buy(g.item, at(0, 6), 0);

  const out: WeekScore[] = [];
  for (let day = 0; day < weeks * 7; day++) {
    const w = (out[Math.floor(day / 7)] ??= { checks: 0, asked: 0, misses: 0, needless: 0, caught: 0 });
    // Daily use outside the plan.
    for (const [item] of real) { const d = simItems.get(item)!.daily_g; if (d) eat(item, d * eaters * rateOf(item) * (0.8 + rnd() * 0.4), at(day, 8)); }
    // The sabziwala comes twice a week; some of it is never mentioned.
    if (day % 7 === 2 || day % 7 === 5) for (const n of menu(day + 1).concat(menu(day + 2))) if (simItems.get(n.item_id!)!.shelf === "vegetables" && rnd() < 0.35 && left(n.item_id!, at(day, 9)) < n.grams! * 2) buy(n.item_id!, at(day, 9), logs, n.grams!);

    // 10:30: tomorrow's food is checked.
    const t = at(day, 10);
    const facts: KitchenFacts = { eaters, events, items: [...simItems.values()], needs: menu(day + 1) };
    const answers = answerNeeds(facts, new Date(t));
    const done = new Set<string>();
    for (const a of answers) {
      const item = a.item_id!;
      if (simItems.get(item)!.everyday || done.has(item)) continue;
      done.add(item);
      w.checks++;
      const need = answers.filter((x) => x.item_id === item).reduce((x, y) => x + y.grams!, 0) * rateOf(item);
      const there = left(item, at(day + 1, 12)) >= need * 0.8;
      const known = events.some((e) => e.item_id === item);
      const verdict = ask === "refill" && a.verdict === "ask" && known && a.chance < (simItems.get(item)!.keeps_days ? 0.5 : 0.75) ? "buy" : ask === "refill" && a.chance >= 0.75 && known ? "there" : a.verdict;
      if (ask === "all" || verdict === "ask") {
        w.asked++;
        if (there) say(item, "seen", t, a.grams, "cook");
        else { say(item, "out", t, null, "cook"); eat(item, Infinity, t); buy(item, at(day, 18), 0.9, need); }
      } else if (verdict === "buy") {
        if (there) w.needless++; else w.caught++;
        buy(item, at(day, 18), 0.95, need);
      }
    }
    // Today is cooked.
    for (const h of [12, 19]) {
      for (const n of menu(day).filter((x) => (x.meal === "lunch") === (h === 12))) {
        const item = n.item_id!, need = n.grams! * rateOf(item);
        if (left(item, at(day, h)) < need * 0.5) {
          if (day > 0 && !simItems.get(item)!.everyday) w.misses++;
          say(item, "out", at(day, h) - 3_600_000, null, "cook");
          buy(item, at(day, h) - 1_800_000, 0.9, need);
        }
        eat(item, need, at(day, h));
        say(item, "used", at(day, h), n.grams, "meal");
      }
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("kitchen-sim.ts")) {
  const homes = Number(process.argv[2] ?? 60), weeks = Number(process.argv[3] ?? 12);
  const logs = Number(process.argv[4] ?? 0.6);
  for (const ask of ["all", "unsure", "refill"] as const) {
    const runs = Array.from({ length: homes }, (_, i) => simulate(i + 1, weeks, ask, logs));
    const row = (f: (w: WeekScore) => number) => Array.from({ length: weeks }, (_, k) => { const c = runs.reduce((x, r) => x + r[k]!.checks, 0); return ((100 * runs.reduce((x, r) => x + f(r[k]!), 0)) / c).toFixed(0).padStart(3); }).join(" ");
    console.log(`\n${{ all: "Cook checks everything", unsure: `Cook asked only when unsure, ${logs * 100}% of market buys mentioned`, refill: "Everything bought through Sorted, which buys when in doubt" }[ask]} (per 100 ingredients, by week)`);
    console.log("  asked the cook     ", row((w) => w.asked));
    console.log("  missing at cooking ", row((w) => w.misses));
    console.log("  bought needlessly  ", row((w) => w.needless));
    console.log("  rightly bought     ", row((w) => w.caught));
  }
}
