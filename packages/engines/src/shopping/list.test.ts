import { describe, expect, it } from "vitest";
import { about, autoListItems, budgetView, estimateRow, listLabel, shareText, weekStart, type ListItemFacts } from "./list.ts";
import type { StockRow } from "../../../shared/src/index.ts";

const NOW = new Date("2026-12-14T06:00:00Z");
const fact = (id: string, o: Partial<ListItemFacts>): ListItemFacts => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  tracked_as: "count",
  freshness: "long",
  daily_use: null,
  shelf_life_days: null,
  unit: "pcs",
  typical_price_inr: null,
  price_per: null,
  ...o,
});
const ITEMS = [
  fact("milk", { daily_use: 1, unit: "packet", freshness: "fast", typical_price_inr: 34, price_per: "500 ml packet" }),
  fact("tomato", { freshness: "week", typical_price_inr: 40, price_per: "kg" }),
  fact("atta", { tracked_as: "level", unit: "bag", typical_price_inr: 55, price_per: "kg", name: "Wheat flour (atta)" }),
  fact("toor_dal", { tracked_as: "level", typical_price_inr: 160, price_per: "kg" }),
  fact("salt", { tracked_as: "level", assumed_present: true }),
  fact("egg", { typical_price_inr: 84, price_per: "dozen" }),
];
const row = (item_id: string, v: Partial<StockRow>): StockRow => ({ household_id: "h", item_id, count: null, gauge: null, bought_on: null, daily_use: null, last_confirmed_at: NOW.toISOString(), last_confirmed_by: "A", ...v });

describe("the list builds itself", () => {
  it("adds what is running out and daily items that run out within 2 days, once", () => {
    const stock = [row("milk", { count: 1 }), row("atta", { gauge: 20 }), row("toor_dal", { gauge: 85 }), row("tomato", { count: 0 }), row("salt", { gauge: 0 })];
    expect(autoListItems(stock, ITEMS, new Set(["tomato"]), NOW)).toEqual([
      { item: "milk", quantity: 2, why: "Runs out in 2 days", source: "daily" },
      { item: "atta", quantity: null, why: "Running out", source: "running_out" },
    ]);
  });
});

describe("prices", () => {
  it("uses what this home paid before, else a typical price", () => {
    const tomato = ITEMS[1]!;
    expect(estimateRow({ item_id: "tomato", quantity: 4 }, tomato, [])).toEqual({ inr: 24, source: "typical" });
    expect(estimateRow({ item_id: "tomato", quantity: 4 }, tomato, [{ item_id: "tomato", quantity: 6, paid_inr: 60 }])).toEqual({ inr: 40, source: "home_paid" });
    expect(estimateRow({ item_id: "egg", quantity: 12 }, ITEMS[5], [])).toEqual({ inr: 84, source: "typical" });
    expect(estimateRow({ item_id: "atta", quantity: null }, ITEMS[2], [])).toEqual({ inr: 55, source: "typical" });
  });
  it("rounds to a friendly figure", () => {
    expect(about(87)).toBe(90);
    expect(about(1234)).toBe(1250);
  });
});

describe("labels and sharing", () => {
  it("writes items the way a person would", () => {
    expect(listLabel({ item_id: "milk", custom_name: null, quantity: 2, amount: null }, ITEMS[0])).toBe("Milk, 2 packets");
    expect(listLabel({ item_id: "tomato", custom_name: null, quantity: 4, amount: null }, ITEMS[1])).toBe("Tomato, 4");
    expect(listLabel({ item_id: null, custom_name: "Agarbatti", quantity: null, amount: "1 box" }, undefined)).toBe("Agarbatti, 1 box");
    expect(shareText("Mehta ghar", [{ label: "Milk, 2 packets" }, { label: "Atta" }])).toBe("Mehta ghar shopping list:\n• Milk, 2 packets\n• Atta");
  });
});

describe("budget", () => {
  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
    expect(weekStart("2026-12-21")).toBe("2026-12-21");
  });
  it("says whether the list fits what is left", () => {
    expect(budgetView(6000, 2760, 500).state).toBe("fits");
    expect(budgetView(6000, 5000, 600).state).toBe("tight");
    expect(budgetView(6000, 5800, 600)).toMatchObject({ left: 200, after_list: -400, state: "over" });
    expect(budgetView(null, 100, 50).state).toBe("no_budget");
  });
});
