import { describe, expect, it } from "vitest";
import type { ListRow } from "../../../shared/src/index.ts";
import type { KitchenFacts } from "../kitchen/stock.ts";
import { billLines, coversGap, deliveryFee, feeHelp, feesPaise, fillGap, freeFrom, goodsPaise, neededSoon, paidThisWeek } from "./delivery.ts";

const now = new Date("2026-12-25T13:00:00Z"); // Friday evening
const bill = (goods: number, fee: number, more: { label: string; paise: number }[] = []) => ({
  total_paise: goods + fee + more.reduce((s, l) => s + l.paise, 0),
  bill: [{ label: "Item total", paise: goods }, { label: "Delivery fee", paise: fee }, ...more],
});
const past = (goods: number, fee: number, days: number) => ({ ...bill(goods, fee), created_at: new Date(now.getTime() - days * 86_400_000).toISOString() });

// The gap when one thing is worth it for the fee alone.
const deliveryGap = (...a: Parameters<typeof feeHelp>) => {
  const h = feeHelp(...a);
  return h?.near ? h.gap : null;
};

describe("how far from free delivery", () => {
  it("the approved picture: ₹178 with a ₹30 fee is ₹21 short", () => {
    expect(deliveryGap(bill(17800, 3000), [], now)).toBe(2100);
    expect(coversGap(4200, 2100)).toBe(true);
    expect(coversGap(1900, 2100)).toBe(false); // would still be charged
    expect(coversGap(26900, 2100)).toBe(false); // too much to buy to save ₹30
  });
  it("says nothing when delivery is free, not on the bill, or the bill can't be made out", () => {
    expect(deliveryGap(bill(17800, 0), [], now)).toBeNull();
    expect(deliveryGap({ total_paise: 17800, bill: [{ label: "Handling fee", paise: 1000 }] }, [], now)).toBeNull();
    expect(deliveryFee({ total_paise: 21300, bill: [{ label: "Free delivery", paise: 0 }, { label: "Delivery fee", paise: 3500 }] })).toBeNull();
  });
  it("is not near when the gap is too big for the fee it would save", () => {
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

describe("a small cart: a real bill of 25 December", () => {
  const lines = [{ label: "Delivery fee", paise: 3500 }, { label: "Packaging fee", paise: 1300 }, { label: "Small cart fee", paise: 1500 }];
  const real = { total_paise: 13000, bill: [...lines, { label: "Free delivery", paise: 0 }] };
  it("₹63 of the ₹130 is fees, ₹50 of it goes with a bigger cart, with or without the item total on the bill", () => {
    const want = { ends: "delivery", gap: 13200, near: false, fees: 6300, avoidable: 5000, small: true, heavy: true };
    expect(feeHelp(real, [], now, 6700)).toEqual(want);
    expect(feeHelp({ ...real, bill: [{ label: "Item total", paise: 6700 }, ...real.bill] }, [], now)).toEqual(want);
  });
  it("never shows a delivery fee and Free delivery together: the total says which is true", () => {
    expect(billLines(real, 6700)).toEqual(lines);
    const waived = { total_paise: 9500, bill: real.bill };
    expect(billLines(waived, 6700).map((l) => l.paise)).toEqual([0, 1300, 1500]);
    expect(deliveryFee(waived, 6700)).toBe(0);
    expect(feesPaise(waived, 6700)).toBe(2800);
    expect(feeHelp(waived, [], now, 6700)).toMatchObject({ ends: "small cart", avoidable: 1500 });
  });
  it("goes by the limit when Zepto writes it beside Free delivery", () => {
    const said = (w: string) => feeHelp({ ...real, bill: [...lines, { label: "Free delivery", paise: 0, said: w }] }, [], now, 6700)!.gap;
    expect(said("on orders above ₹249")).toBe(18200);
    expect(said("add ₹32 more")).toBe(3200);
    expect(said("₹99")).toBe(3200); // a known limit
    expect(said("₹35")).toBe(13200); // the fee, not a limit
  });
  it("fills the cart with several needed things, no more than it takes", () => {
    const o = (paise: number) => ({ paise });
    expect(fillGap([o(4200), o(1900), o(26900), o(3200), o(8900)], 13200)).toEqual({ pick: [o(4200), o(1900), o(8900)], covers: true });
    expect(fillGap([o(4200), o(1900)], 13200)).toEqual({ pick: [o(4200), o(1900)], covers: false });
    expect(fillGap([], 13200)).toEqual({ pick: [], covers: false });
  });
});

describe("every kind of cart", () => {
  // Things in the cart, Zepto's lines, and what a bigger cart would do: [the fee it ends, the gap, the share is big].
  const D = { label: "Delivery fee", paise: 3500 }, F = { label: "Delivery fee", paise: 0 }, P = { label: "Packaging fee", paise: 1300 }, S = { label: "Small cart fee", paise: 1500 };
  const cases: [string, number, { label: string; paise: number }[], [string, number, boolean] | null][] = [
    ["one cheap thing", 2000, [D, P, S], ["delivery", 17900, true]],
    ["a small cart", 6700, [D, P, S], ["delivery", 13200, true]],
    ["past the small cart fee", 12000, [D, P], ["delivery", 7900, true]],
    ["just short", 18200, [D, P], ["delivery", 1700, false]],
    ["free delivery, packaging only", 21700, [F, P], null],
    ["well past it", 90000, [F, P], null],
    ["charged past ₹199, a busy evening", 21700, [D, P, { label: "Surge fee", paise: 2000 }], ["delivery", 8200, false]],
    ["charged past every known limit", 40000, [D, P], null],
    ["packaging and handling only, on one cheap thing", 2000, [P, { label: "Item handling charge", paise: 500 }], null],
    ["a member: free delivery, still a small cart fee", 6700, [F, P, S], ["small cart", 3200, true]],
    ["a member with a bigger cart", 12000, [F, P, S], null],
    ["a delivery discount as big as the fee", 6700, [D, { label: "Delivery discount", paise: -3500 }, P], null],
    ["no fees at all", 6700, [], null],
  ];
  it.each(cases)("%s", (_, goods, lines, want) => {
    const total_paise = goods + lines.reduce((s, l) => s + l.paise, 0);
    for (const b of [{ total_paise, bill: lines }, { total_paise, bill: [{ label: "Item total", paise: goods }, ...lines] }]) {
      const h = feeHelp(b, [], now, goods);
      expect(h && [h.ends, h.gap, h.heavy]).toEqual(want);
    }
  });
  it("a bill that doesn't add up: no advice, and still no Free beside a fee", () => {
    const b = { total_paise: 99900, bill: [D, P, { label: "Free delivery", paise: 0 }] };
    expect(feeHelp(b, [], now, 6700)).toBeNull();
    expect(billLines(b, 6700)).toEqual([D, P]);
  });
  it("leaves out a discount that is already in the prices shown", () => {
    const b = { total_paise: 20800, bill: [{ label: "Item total", paise: 24000 }, { label: "Discount", paise: -6200 }, { label: "Delivery fee", paise: 3000 }] };
    expect(billLines(b, 17800).map((l) => l.label)).toEqual(["Item total", "Delivery fee"]);
    expect(billLines(b, 24000).map((l) => l.label)).toEqual(["Item total", "Discount", "Delivery fee"]);
  });
  it("offers nothing beyond what the food budget has left", () => {
    const o = (paise: number) => ({ paise });
    expect(fillGap([o(4200), o(8900), o(1900)], 13200, 7000)).toEqual({ pick: [o(4200), o(1900)], covers: false });
    expect(fillGap([o(4200)], 1700, -500)).toEqual({ pick: [], covers: false });
  });
  it("counts what was paid to Zepto this week, Monday to Sunday in India", () => {
    const o = (status: string, total_paise: number, paid_at: string | null, created_at = "2026-12-22T06:00:00Z") => ({ status, total_paise, paid_at, created_at });
    expect(paidThisWeek([o("paid", 30000, "2026-12-20T19:00:00Z"), o("paid", 5000, "2026-12-20T18:00:00Z"), o("paid", 700, null), o("failed", 9000, null)], now)).toBe(30700);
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
