// The food estimates on the real catalog: every ingredient that makes a dish has a weight and
// food values, and every dish comes out at a believable plate.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { loadCatalog } from "../../scripts/catalog.ts";
import { checkNutrition, loadNutrition, nutritionSql } from "../../scripts/nutrition.ts";
import { amountText, eatenDays, packGrams, plateOf, rupeesPerGram, weekFoodCost, type ItemFacts, type RecipeLine } from "../../packages/engines/src/family/nutrition.ts";

const { catalog } = loadCatalog();
const table = loadNutrition();
const items = new Map<string, ItemFacts>(
  catalog.items.map((i) => [i.id, { id: i.id, name: i.name, shelf: i.shelf, price: i.typical_price_inr, per: i.price_per, n: table[i.id] ?? null }]),
);
const linesOf = (r: (typeof catalog.recipes)[number]): RecipeLine[] =>
  r.ingredients.map((x) => ({ item_id: x.item, role: x.role, amount_kind: typeof x.amount === "number" ? "count" : x.amount, amount_count: typeof x.amount === "number" ? x.amount : null }));

describe("food estimates", () => {
  it("nutrition.yaml has no problems", () => {
    expect(checkNutrition(table, new Set(catalog.items.map((i) => i.id)))).toEqual([]);
  });

  it("knows the weight and food values of every main ingredient of every dish", () => {
    const missing = new Set<string>();
    for (const r of catalog.recipes) for (const u of plateOf(linesOf(r), items, 4).unknown) missing.add(`${r.id}: ${u}`);
    expect([...missing]).toEqual([]);
  });

  it("puts every dish at a believable plate", () => {
    for (const r of catalog.recipes) {
      const p = plateOf(linesOf(r), items, 4);
      expect(p.kcal, r.id).toBeGreaterThan(20);
      expect(p.kcal, r.id).toBeLessThan(1200);
      expect(p.cost, r.id).not.toBeNull();
      expect(p.cost!, r.id).toBeLessThan(400);
    }
  });

  it("gives dal tadka and roti sensible numbers", () => {
    const dal = plateOf(linesOf(catalog.recipes.find((r) => r.id === "dal_tadka")!), items, 4);
    expect(dal.kcal).toBeGreaterThan(150);
    expect(dal.kcal).toBeLessThan(350);
    expect(dal.protein).toBeGreaterThan(8);
    const roti = plateOf(linesOf(catalog.recipes.find((r) => r.id === "roti")!), items, 4);
    expect(roti.kcal).toBeGreaterThan(250);
    expect(roti.kcal).toBeLessThan(450);
  });

  it("scales amounts with the people eating", () => {
    const r = linesOf(catalog.recipes.find((x) => x.id === "rajma")!);
    const four = plateOf(r, items, 4).lines.find((l) => l.item_id === "rajma")!;
    const six = plateOf(r, items, 6).lines.find((l) => l.item_id === "rajma")!;
    expect(four.grams).toBe(200);
    expect(six.grams).toBe(300);
    expect(amountText(six)).toBe("300 g");
    expect(amountText(plateOf(r, items, 4).lines.find((l) => l.item_id === "onion")!)).toBe("2 pieces · 200 g");
  });

  it("prefers the home's Zepto price", () => {
    const toor = { ...items.get("toor_dal")!, zepto: { rupees: 180, grams: packGrams("1 kg")! } };
    expect(rupeesPerGram(toor)).toEqual({ value: 0.18, zepto: true });
    expect(rupeesPerGram(items.get("toor_dal")!)).toEqual({ value: 0.16, zepto: false });
    expect(packGrams("2 x 500 g")).toBe(1000);
    expect(packGrams("1 L")).toBe(1000);
    expect(packGrams("Pack of 6")).toBeNull();
  });

  it("adds up a day per person and a week's cost", () => {
    const dal = plateOf(linesOf(catalog.recipes.find((r) => r.id === "dal_tadka")!), items, 3);
    const roti = plateOf(linesOf(catalog.recipes.find((r) => r.id === "roti")!), items, 3);
    const days = eatenDays([
      { date: "2026-12-14", meal: "lunch", people: 3, plates: [dal, roti] },
      { date: "2026-12-14", meal: "dinner", people: 3, plates: [dal] },
    ]);
    expect(days).toHaveLength(1);
    expect(days[0]!.kcal).toBe(dal.kcal * 2 + roti.kcal);
    expect(weekFoodCost([{ date: "2026-12-14", meal: "lunch", people: 3, plates: [dal] }]).rupees).toBe(Math.round(dal.cost! * 3));
  });

  it("the live database gets the same numbers as the seed", () => {
    const dir = "supabase/migrations";
    const lines = readdirSync(dir).sort().flatMap((f) => readFileSync(`${dir}/${f}`, "utf8").split("\n")).map((l) => l.trim());
    const last = new Map(lines.filter((l) => l.startsWith("update public.items set kcal_100g")).map((l) => [l.split(" where ")[1], l]));
    for (const line of nutritionSql(table)) expect(last.get(line.split(" where ")[1])).toBe(line); // the newest migration wins
  });
});
