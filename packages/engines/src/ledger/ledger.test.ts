// Kitchen stories: each rule with the expected result written down in advance.
import { describe, expect, it } from "vitest";
import type { StockRow } from "../../../shared/src/index.ts";
import { applyChange, bought, dishCooked, gaugeToLevel, setLevel, undoOf, viewStock, weeklyCheckItems, type ItemFacts } from "./index.ts";

const row = (p: Partial<StockRow>): StockRow => ({
  household_id: "H1",
  item_id: "x",
  count: null,
  gauge: null,
  bought_on: null,
  daily_use: null,
  last_confirmed_at: null,
  last_confirmed_by: null,
  ...p,
});

describe("levels", () => {
  it("map the hidden gauge to what the family sees", () => {
    expect(gaugeToLevel(85)).toBe("plenty");
    expect(gaugeToLevel(67)).toBe("plenty");
    expect(gaugeToLevel(66)).toBe("some");
    expect(gaugeToLevel(34)).toBe("some");
    expect(gaugeToLevel(33)).toBe("running_out");
    expect(gaugeToLevel(1)).toBe("running_out");
    expect(gaugeToLevel(0)).toBe("out");
  });
});

describe("cooking a dish", () => {
  const dalTadka = [
    { item: "toor_dal", tracked_as: "level" as const, amount: "lot" as const, assumed_present: false },
    { item: "tomato", tracked_as: "count" as const, amount: 2, assumed_present: false },
    { item: "jeera", tracked_as: "level" as const, amount: "little" as const, assumed_present: true },
  ];

  it("4 people, dal tadka cooked twice: toor dal moves from plenty to some", () => {
    let dal = { count: null as number | null, gauge: 85 as number | null };
    for (let i = 0; i < 2; i++) {
      const change = dishCooked(dalTadka, 4, "dal tadka").find((c) => c.item_id === "toor_dal")!;
      dal = applyChange(dal, change);
    }
    expect(dal.gauge).toBe(45);
    expect(gaugeToLevel(dal.gauge!)).toBe("some");
  });

  it("scales with the number eating, and uses whole tomatoes", () => {
    const changes = dishCooked(dalTadka, 6, "dal tadka");
    expect(changes.find((c) => c.item_id === "toor_dal")!.delta_gauge).toBe(-30);
    expect(changes.find((c) => c.item_id === "tomato")!.delta_count).toBe(-3);
  });

  it("does not take down basic masalas, which are assumed present", () => {
    expect(dishCooked(dalTadka, 4, "dal tadka").map((c) => c.item_id)).not.toContain("jeera");
  });

  it("never goes below empty", () => {
    expect(applyChange({ count: 1, gauge: null }, { ...dishCooked(dalTadka, 4, "dal tadka")[1]! })).toEqual({ count: 0, gauge: null });
  });
});

describe("the cook's word always wins", () => {
  it('"jeera kam hai" sets running out, whatever the gauge said', () => {
    expect(applyChange({ count: null, gauge: 80 }, setLevel("jeera", "running_out", "cook_said", "jeera kam hai")).gauge).toBe(20);
  });
  it('"khatam" sets out', () => {
    expect(applyChange({ count: null, gauge: 50 }, setLevel("paneer", "out", "cook_said", null)).gauge).toBe(0);
  });
});

describe("buying", () => {
  it("adds counts and fills levels", () => {
    expect(applyChange({ count: 1, gauge: null }, bought("milk", "count", 2, null)).count).toBe(3);
    expect(applyChange({ count: null, gauge: 10 }, bought("atta", "level", null, null)).gauge).toBe(85);
  });
});

describe("undo", () => {
  it("puts the old values back as a new change", () => {
    const u = undoOf({ id: "C1", item_id: "tomato" }, { count: 6, gauge: null });
    expect(u).toMatchObject({ reason: "undo", undo_of: "C1", set_count: 6 });
  });
});

describe("worked out on read", () => {
  const milk: ItemFacts = { id: "milk", tracked_as: "count", freshness: "fast", daily_use: 1, shelf_life_days: 2 };
  const paneer: ItemFacts = { id: "paneer", tracked_as: "level", freshness: "fast", daily_use: null, shelf_life_days: 4 };
  const now = new Date("2026-12-14T09:00:00+05:30");

  it("milk runs down by its daily use since it was last confirmed", () => {
    const v = viewStock(row({ item_id: "milk", count: 4, last_confirmed_at: "2026-12-12T08:00:00+05:30", bought_on: "2026-12-12" }), milk, now);
    expect(v.count).toBe(2);
    expect(v.estimated).toBe(true);
  });

  it("a home's own daily use beats the usual one", () => {
    const v = viewStock(row({ item_id: "milk", count: 6, daily_use: 2, last_confirmed_at: "2026-12-12T08:00:00+05:30" }), milk, now);
    expect(v.count).toBe(2);
  });

  it("paneer bought 3 days ago is use soon; 5 days ago is probably spoiled", () => {
    expect(viewStock(row({ item_id: "paneer", gauge: 70, bought_on: "2026-12-11" }), paneer, now).freshness).toBe("use_soon");
    expect(viewStock(row({ item_id: "paneer", gauge: 70, bought_on: "2026-12-09" }), paneer, now).freshness).toBe("probably_spoiled");
  });

  it("the weekly check asks about the items unconfirmed the longest", () => {
    const rows = [
      row({ item_id: "a", gauge: 50, last_confirmed_at: "2026-12-13T00:00:00Z" }),
      row({ item_id: "b", gauge: 50, last_confirmed_at: "2026-12-01T00:00:00Z" }),
      row({ item_id: "c", gauge: 0, last_confirmed_at: "2026-11-01T00:00:00Z" }), // already out, not asked
      row({ item_id: "d", count: 2, last_confirmed_at: null }),
    ];
    expect(weeklyCheckItems(rows, 2)).toEqual(["d", "b"]);
  });
});
