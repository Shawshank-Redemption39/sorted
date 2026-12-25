import { describe, expect, it } from "vitest";
import type { ListRow } from "../../../shared/src/index.ts";
import type { KitchenFacts } from "../kitchen/stock.ts";
import { coversGap, deliveryFee, deliveryGap, freeFrom, goodsPaise, neededSoon } from "./delivery.ts";

const now = new Date("2026-12-25T13:00:00Z"); // Friday evening
const bill = (goods: number, fee: number, more: { label: string; paise: number }[] = []) => ({
  total_paise: goods + fee + more.reduce((s, l) => s + l.paise, 0),
  bill: [{ label: "Item total", paise: goods }, { label: "Delivery fee", paise: fee }, ...more],
});
const past = (goods: number, fee: number, days: number) => ({ ...bill(goods, fee), created_at: new Date(now.getTime() - days * 86_400_000).toISOString() });

describe("how far from free delivery", () => {
  it("the approved picture: ₹178 with a ₹30 fee is ₹21 short", () => {
    expect(deliveryGap(bill(17800, 3000), [], now)).toBe(2100);
    expect(coversGap(4200, 2100)).toBe(true);
    expect(coversGap(1900, 2100)).toBe(false); // would still be charged
    expect(coversGap(26900, 2100)).toBe(false); // too much to buy to save ₹30
  });
  it("says nothing when delivery is free, not on the bill, or the bill says both", () => {
    expect(deliveryGap(bill(17800, 0), [], now)).toBeNull();
    expect(deliveryGap({ total_paise: 17800, bill: [{ label: "Handling fee", paise: 1000 }] }, [], now)).toBeNull();
    expect(deliveryFee({ total_paise: 21300, bill: [{ label: "Free delivery", paise: 0 }, { label: "Delivery fee", paise: 3500 }] })).toBeNull();
  });
  it("says nothing when the gap is too big for the fee it would save", () => {
    expect(deliveryGap(bill(8000, 3000), [], now)).toBeNull();
    expect(deliveryGap(bill(50000, 3000), [], now)).toBeNull(); // past every limit, and still charged
  });
  it("counts the things after their discount, without Zepto's other charges", () => {
    const b = { total_paise: 21800, bill: [{ label: "Item total", paise: 24000 }, { label: "Discount", paise: -6200 }, { label: "Delivery fee", paise: 3000 }, { label: "Handling fee", paise: 1000 }] };
    expect(goodsPaise(b)).toBe(17800);
    expect(deliveryGap(b, [], now)).toBe(2100);
  });
  it("learns from the home's own bills, the newest counting most", () => {
    expect(freeFrom([], now)).toBe(19900);
    expect(freeFrom([past(16000, 0, 3)], now)).toBe(14900);
    expect(freeFrom([past(23000, 3000, 3)], now)).toBe(29900);
    expect(freeFrom([past(23000, 3000, 5), past(21000, 0, 2)], now)).toBe(19900);
    expect(freeFrom([past(16000, 0, 45)], now)).toBe(19900); // too old
    // Free at ₹160 last week, yet ₹178 is charged today: today's limit is the next one up.
    expect(deliveryGap(bill(17800, 3000), [past(16000, 0, 3)], now)).toBe(2100);
  });
});

describe("what the home needs soon", () => {
  const row = (id: string, more: Partial<ListRow> = {}) => ({ id: `r-${id}`, item_id: id, name: id, status: "out", for_date: null, for_meals: [], source: "family", bought_at: null, ...more }) as ListRow;
  const item = (id: string, more = {}) => ({ id, name: id, shelf: "", daily_g: null, buy_g: 500, keeps_days: null, everyday: false, track: "yesno" as const, ...more });
  const kitchen: KitchenFacts = {
    eaters: 2,
    items: [item("curd"), item("potato"), item("carrot"), item("salt", { everyday: true })],
    events: [
      { id: 1, item_id: "curd", name: "curd", what: "low", amount_g: null, how: "family", by: null, detail: null, at: "2026-12-25T09:00:00Z" },
      { id: 2, item_id: "carrot", name: "carrot", what: "bought", amount_g: 500, how: "zepto", by: null, detail: null, at: "2026-12-25T09:00:00Z" },
    ],
    needs: ["potato", "carrot", "salt"].map((id) => ({ date: "2026-12-27", meal: "lunch" as const, item_id: id, name: id, grams: 200 })),
  };
  it("takes the list, what is running low, then the meals ahead; not what is there, nor salt", () => {
    expect(neededSoon([row("onion", { for_date: "2026-12-26" })], kitchen, now, new Set()).map((n) => [n.name, n.why, n.row])).toEqual([
      ["onion", "for Saturday", "r-onion"],
      ["curd", "running low", null],
      ["potato", "for Sunday", null],
    ]);
  });
  it("leaves out what is in the cart, bought, ordered, or waiting for the family's yes", () => {
    const list = [row("onion", { in_cart: true }), row("milk", { bought_at: "2026-12-25T01:00:00Z" }), row("egg", { ordered: true }), row("potato", { waiting: true, source: "cook" })];
    expect(neededSoon(list, kitchen, now, new Set(["curd"]))).toEqual([]);
  });
});
