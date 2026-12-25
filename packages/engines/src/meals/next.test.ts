import { describe, expect, it } from "vitest";
import { at, D, meal, row, sharma } from "./fixtures.ts";
import { ingredientsOf } from "./meals.ts";
import type { KitchenEvent, KitchenFacts } from "../kitchen/stock.ts";
import { needLines, nextStep } from "./next.ts";

// The Sharma home: the cook comes at 10:30 AM, makes lunch and dinner, Sunday off. It is Thursday the 17th.
const ok = { approved_by_id: "M1", approved_by: "Priya" };
const seen = { checked_at: at(16, "10:50").toISOString(), checked_by: "cook" as const };
const today = [meal(D(17), "lunch", ["rajma", "jeera_rice"], { ...ok, ...seen }), meal(D(17), "dinner", ["aloo_gobi", "roti"], { ...ok, ...seen })];
const friday = [meal(D(18), "lunch", ["matar_paneer"], ok), meal(D(18), "dinner", ["rajma"], ok)];
const morning = at(17, "08:40");

describe("the one next step", () => {
  it("a lunch that is all there is never shown: the first meal with something to do is", () => {
    const s = nextStep(sharma([today[0]!, ...friday]), morning);
    expect(s).toMatchObject({ kind: "pick", what: "dinner" });
  });

  it("something missing for tonight: order it", () => {
    const s = nextStep(sharma([...today, ...friday], [row("Paneer", "paneer", D(17), ["dinner"])]), morning);
    expect(s).toMatchObject({ kind: "order", what: "dinner" });
  });

  it("in the cart for tonight: pay, before anything about tomorrow", () => {
    const s = nextStep(sharma([...today], [row("Paneer", "paneer", D(17), ["dinner"], { in_cart: true })]), morning);
    expect(s).toMatchObject({ kind: "pay", what: "dinner" });
  });

  it("in the cart for tomorrow: finish picking tomorrow first, then pay once", () => {
    const cart = [row("Paneer", "paneer", D(18), ["lunch"], { in_cart: true })];
    expect(nextStep(sharma([...today, friday[0]!], cart), morning)).toMatchObject({ kind: "pick", what: "Friday dinner" });
    expect(nextStep(sharma([...today, ...friday], cart), morning)).toMatchObject({ kind: "pay", what: "Friday lunch" });
  });

  it("Sorted's own idea is still a pick", () => {
    const idea = meal(D(18), "lunch", ["rajma"], { suggested: true });
    expect(nextStep(sharma([...today, idea, friday[1]!]), morning)).toMatchObject({ kind: "pick", what: "Friday lunch" });
  });

  it("a meal just picked isn't asked about again while the day's other meal is open", () => {
    const picked = meal(D(18), "lunch", ["rajma"]);
    expect(nextStep(sharma([...today, picked]), morning)).toMatchObject({ kind: "pick", what: "Friday dinner" });
    // With both picked and nobody's yes, the day still needs one tap.
    expect(nextStep(sharma([...today, picked, meal(D(18), "dinner", ["aloo_gobi"])]), morning)).toMatchObject({ kind: "order", what: "Friday lunch" });
  });

  it("nothing to do: calm, with the next meal and when the cook comes", () => {
    expect(nextStep(sharma([...today, ...friday]), morning)).toMatchObject({ kind: "calm", what: "lunch", at: "10:30 AM", cooking: false });
  });

  it("never asks for the day after the next cooking day", () => {
    const s = nextStep(sharma([...today, ...friday]), morning);
    expect(JSON.stringify(s)).not.toContain(D(19));
  });

  it("the cook's day off is not something to pick", () => {
    // Saturday evening: the next cooking day is Monday.
    const s = nextStep(sharma([]), at(19, "22:30"));
    expect(s).toMatchObject({ kind: "pick", what: "Monday lunch" });
  });
});

describe("what a meal needs", () => {
  const need = (f = sharma(), m = meal(D(18), "lunch", ["rajma"]), k?: KitchenFacts) => needLines(f, m, ingredientsOf(m.dishes), morning, k).map((l) => [l.key, l.where]);

  it("nobody has seen any of it: all of it is to buy", () => {
    expect(need()).toEqual([["rajma", "need"], ["onion", "need"], ["tomato", "need"]]);
  });

  const heard = (id: number, item: string, what: KitchenEvent["what"], day: number): KitchenEvent => ({ id, item_id: item, name: item, what, amount_g: null, how: "cook", by: null, detail: null, at: at(day, "10:00").toISOString() });
  const diary = (...events: KitchenEvent[]): KitchenFacts => ({
    eaters: 4,
    events,
    items: ["onion", "tomato"].map((id) => ({ id, name: id, shelf: "Vegetables", daily_g: null, buy_g: 500, keeps_days: 10, everyday: false, track: "yesno" })),
    needs: [],
  });

  it("the cook saw it yesterday: at home. Said to be finished, or not heard of for weeks: to buy", () => {
    expect(need(sharma(), undefined, diary(heard(1, "onion", "seen", 16), heard(2, "tomato", "out", 16)))).toEqual([["rajma", "need"], ["tomato", "need"], ["onion", "home"]]);
    expect(need(sharma(), undefined, diary(heard(1, "onion", "seen", 1)))).toEqual([["rajma", "need"], ["onion", "need"], ["tomato", "need"]]);
  });

  it("on the list is to buy, even when it was seen at home; in the cart is on its way", () => {
    const f = sharma([], [row("Onion", "onion", D(18), ["lunch"]), row("Tomato", "tomato", D(18), ["lunch"], { in_cart: true })]);
    expect(need(f, undefined, diary(heard(1, "onion", "seen", 16)))).toEqual([["rajma", "need"], ["onion", "need"], ["tomato", "cart"]]);
  });

  it("checked since it was picked: whatever isn't on the list is there", () => {
    const m = meal(D(18), "lunch", ["rajma"], seen);
    expect(need(sharma([m], [row("Rajma", "rajma", D(18), ["lunch"])]), m)).toEqual([["rajma", "need"], ["onion", "home"], ["tomato", "home"]]);
  });
});
