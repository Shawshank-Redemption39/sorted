import { describe, expect, it } from "vitest";
import type { HomeFacts } from "../../../shared/src/index.ts";
import { kitchenLines } from "../family/kitchen.ts";
import { at, D, meal, sharma } from "../meals/fixtures.ts";
import { answerNeeds, buySoon, stockNow, type KitchenEvent, type KitchenFacts, type KitchenItem, type KitchenNeed } from "./stock.ts";

const item = (id: string, name: string, extra: Partial<KitchenItem> = {}): KitchenItem => ({ id, name, shelf: "vegetables", daily_g: null, buy_g: 500, keeps_days: 7, everyday: false, track: "yesno", ...extra });
const ITEMS = [
  item("spinach", "Spinach", { buy_g: 250, keeps_days: 3 }),
  item("cauliflower", "Cauliflower", { keeps_days: 6 }),
  item("toor_dal", "Toor dal", { shelf: "dals", track: "amount", buy_g: 1000, keeps_days: null }),
  item("milk", "Milk", { shelf: "dairy", track: "amount", buy_g: 1000, daily_g: 200, keeps_days: 2 }),
  item("atta", "Atta", { shelf: "grains", track: "amount", buy_g: 5000, keeps_days: null }),
  item("kasuri_methi", "Kasuri methi", { shelf: "masalas", track: "no", buy_g: 50, keeps_days: null }),
  item("tea", "Tea", { shelf: "packaged", track: "amount", buy_g: 250, daily_g: 4, keeps_days: null }),
  item("salt", "Salt", { shelf: "masalas", track: "no", buy_g: 1000, keeps_days: null, everyday: true }),
];
let n = 0;
const ev = (id: string, what: KitchenEvent["what"], when: Date, amount_g: number | null = null, extra: Partial<KitchenEvent> = {}): KitchenEvent => ({
  id: ++n, item_id: id, name: ITEMS.find((i) => i.id === id)?.name ?? id, what, amount_g, how: what === "bought" ? "zepto" : what === "used" ? "meal" : "cook", by: null, detail: what === "used" ? "aloo gobi" : null, at: when.toISOString(), ...extra,
});
const facts = (events: KitchenEvent[], needs: KitchenNeed[] = [], eaters = 4): KitchenFacts => ({ eaters, events, items: ITEMS, needs });
const need = (id: string, grams: number, date: string): KitchenNeed => ({ date, meal: "lunch", item_id: id, name: ITEMS.find((i) => i.id === id)!.name, grams });
const one = (f: KitchenFacts, now: Date, key: string) => stockNow(f, now).find((s) => s.key === key)!;

describe("what is left", () => {
  it("cooking takes food away: what was all used is not claimed to be there", () => {
    const f = facts([ev("cauliflower", "bought", at(14, "18:00"), 500), ev("cauliflower", "used", at(15, "13:00"), 500)]);
    expect(one(f, at(14, "20:00"), "cauliflower").status).toBe("have");
    expect(one(f, at(15, "18:00"), "cauliflower").status).toBe("not_sure"); // never Out from cooking alone
  });

  it("chai at breakfast is the daily cup, not one more", () => {
    const quiet = [ev("tea", "bought", at(10, "09:00"), 250)];
    const cooked = [...quiet, ev("tea", "used", at(11, "08:00"), 16), ev("tea", "used", at(12, "08:00"), 16)];
    const left = (e: KitchenEvent[]) => one(facts(e), at(13, "09:00"), "tea").left_g!;
    expect(left(cooked)).toBeCloseTo(left(quiet));
    expect(left(quiet)).toBeLessThan(250);
  });

  it("part of a big pack is still there weeks later", () => {
    const f = facts([ev("toor_dal", "bought", at(1, "18:00"), 1000), ev("toor_dal", "used", at(5, "13:00"), 200), ev("toor_dal", "used", at(12, "13:00"), 200)]);
    const s = one(f, at(20, "10:00"), "toor_dal");
    expect(s.status).toBe("have");
    expect(s.left_g).toBeCloseTo(600);
  });

  it("each thing keeps for its own time: old spinach is not claimed, old dal is", () => {
    const f = facts([ev("spinach", "bought", at(10, "18:00"), 250), ev("toor_dal", "bought", at(10, "18:00"), 1000)]);
    expect(one(f, at(11, "10:00"), "spinach").status).toBe("have");
    expect(one(f, at(16, "10:00"), "spinach").status).toBe("not_sure");
    expect(one(f, at(16, "10:00"), "toor_dal").status).toBe("have");
  });

  it("a food not followed by amount is there until cooked, and never carries an amount", () => {
    const bought = ev("cauliflower", "bought", at(14, "18:00"), 500);
    expect(one(facts([bought]), at(15, "10:00"), "cauliflower")).toMatchObject({ status: "have", left_g: null });
    expect(one(facts([bought, ev("cauliflower", "used", at(15, "13:00"), 50)]), at(15, "18:00"), "cauliflower").status).toBe("have"); // a little of it
    expect(one(facts([bought, ev("cauliflower", "used", at(15, "13:00"), 400)]), at(15, "18:00"), "cauliflower")).toMatchObject({ status: "not_sure", learned: 0 });
  });

  it("something typed by hand, not in the catalog, still works", () => {
    const e = (what: KitchenEvent["what"], d: number) => ev("x", what, at(d, "10:00"), null, { item_id: null, name: "Dog food" });
    expect(one(facts([e("bought", 14)]), at(16, "10:00"), "dog food").status).toBe("have");
    expect(one(facts([e("bought", 14), e("out", 15)]), at(16, "10:00"), "dog food").status).toBe("out");
    expect(one(facts([e("out", 15), e("seen", 16)]), at(16, "11:00"), "dog food").status).toBe("have");
  });

  it("milk goes down every day for the people at home, with no dish using it", () => {
    const f = facts([ev("milk", "bought", at(15, "08:00"), 1000)]);
    expect(one(f, at(15, "20:00"), "milk").left_g).toBeCloseTo(600, 0);
    expect(one(facts(f.events, [], 2), at(15, "20:00"), "milk").left_g).toBeCloseTo(800, 0);
  });

  it("someone saying it ran out wins, and is doubted again after some days", () => {
    const f = facts([ev("toor_dal", "bought", at(1, "18:00"), 1000), ev("toor_dal", "out", at(10, "10:00"))]);
    expect(one(f, at(10, "12:00"), "toor_dal").status).toBe("out");
    expect(one(f, at(18, "12:00"), "toor_dal").status).toBe("not_sure");
  });

  it("cooked with the same day it was short: that was the last of it. Days later: someone bought some", () => {
    const f = (d: number) => facts([ev("toor_dal", "out", at(10, "10:00")), ev("toor_dal", "used", at(d, "13:00"), 200)]);
    expect(one(f(10), at(10, "18:00"), "toor_dal").status).toBe("out");
    expect(one(f(13), at(13, "18:00"), "toor_dal").status).toBe("not_sure");
    expect(answerNeeds({ ...f(13), needs: [need("toor_dal", 200, D(14))] }, at(13, "18:00"))[0]!.verdict).toBe("ask");
  });
});

describe("learning this home's pace", () => {
  // The recipes say 100 g a day, so 1 kg should last 10 days. It lasts 7, again and again.
  const cycles = (times: number, lasts: number) => {
    const events: KitchenEvent[] = [];
    const start = Date.parse("2026-10-01T06:00:00Z");
    for (let c = 0; c < times; c++) {
      const day = (d: number) => new Date(start + (c * lasts + d) * 86_400_000);
      events.push(ev("toor_dal", "bought", day(0), 1000));
      for (let d = 1; d < lasts; d++) events.push(ev("toor_dal", "used", day(d), 100));
      events.push(ev("toor_dal", "out", day(lasts - 0.1)));
    }
    return { events, end: new Date(start + times * lasts * 86_400_000) };
  };

  it("a home that finishes early is known to use more, and more surely each time", () => {
    const once = cycles(1, 7), often = cycles(4, 7);
    const a = one(facts(once.events), once.end, "toor_dal"), b = one(facts(often.events), often.end, "toor_dal");
    expect(a.rate).toBeGreaterThan(1.2);
    expect(b.rate).toBeGreaterThan(1.45);
    expect(b.rate).toBeLessThan(1.8);
    expect(b.learned).toBe(4);
  });

  it("then says when the next pack will finish, earlier than the recipes would", () => {
    const { events, end } = cycles(4, 7);
    const next = [...events, ev("toor_dal", "bought", end, 1000)];
    const planned = Array.from({ length: 5 }, (_, i) => new Date(end.getTime() + (i + 1) * 86_400_000));
    const f = facts([...next, ...planned.slice(0, 3).map((d) => ev("toor_dal", "used", d, 100))]);
    const soon = buySoon(f, new Date(planned[2]!.getTime() + 3_600_000), 7).find((x) => x.key === "toor_dal")!;
    expect(soon.why).toBe("runs_out");
    const daysAfterBuying = (Date.parse(soon.finishes) - end.getTime()) / 86_400_000;
    expect(daysAfterBuying).toBeGreaterThan(5);
    expect(daysAfterBuying).toBeLessThan(9);
  });

  it("bought again without a word: the last pack was nearly finished, so this home uses more", () => {
    const start = Date.parse("2026-10-01T06:00:00Z"), day = (d: number) => new Date(start + d * 86_400_000);
    const events: KitchenEvent[] = [];
    for (let c = 0; c < 4; c++) {
      events.push(ev("toor_dal", "bought", day(c * 6), 1000));
      for (let d = 1; d < 6; d++) events.push(ev("toor_dal", "used", day(c * 6 + d), 100));
    }
    const s = one(facts(events), day(24), "toor_dal");
    expect(s.learned).toBe(3);
    expect(s.rate).toBeGreaterThan(1.3);
    expect(s.left_g).toBeLessThan(800); // not four packs' leftovers piled up
  });

  it("not enough for a meal is not the same as empty: it teaches less", () => {
    const run = (need: number | null) => one(facts([ev("toor_dal", "bought", at(1, "18:00"), 1000), ...[2, 4, 6].map((d) => ev("toor_dal", "used", at(d, "13:00"), 200)), ev("toor_dal", "out", at(8, "10:00"), need)]), at(8, "11:00"), "toor_dal").rate;
    expect(run(300)).toBeLessThan(run(null));
    expect(run(300)).toBeGreaterThan(1);
  });

  it("food past its best that is reported gone teaches nothing about the pace", () => {
    const f = facts([ev("spinach", "bought", at(1, "18:00"), 250), ev("spinach", "used", at(2, "13:00"), 100), ev("spinach", "out", at(9, "10:00"))]);
    expect(one(f, at(9, "11:00"), "spinach").learned).toBe(0);
  });
});

describe("who has to do anything", () => {
  it("asks about what it has never heard of, and says buy when it just ran out", () => {
    const f = facts([ev("spinach", "out", at(15, "10:00"))], [need("spinach", 250, D(16)), need("cauliflower", 500, D(16))]);
    const a = answerNeeds(f, at(15, "11:00"));
    expect(a.map((x) => [x.item_id, x.verdict])).toEqual([["spinach", "buy"], ["cauliflower", "ask"]]);
  });

  it("stops asking about an item once it has been right about it", () => {
    const seen = (d: number) => ev("atta", "seen", at(d, "10:30"), 400);
    const start = [ev("atta", "bought", at(1, "18:00"), 5000)];
    const q = [need("atta", 400, D(9))];
    expect(answerNeeds(facts([...start, seen(2)], q), at(8, "10:00"))[0]!.verdict).toBe("ask");
    expect(answerNeeds(facts([...start, seen(2), seen(4), seen(6)], q), at(8, "10:00"))[0]!.verdict).toBe("there");
  });

  it("earlier meals use food up before later ones", () => {
    const start = [ev("toor_dal", "bought", at(1, "18:00"), 500), ...[2, 3, 4].map((d) => ev("toor_dal", "seen", at(d, "10:00"), 100))];
    const a = answerNeeds(facts(start, [D(9), D(10), D(11)].map((d) => need("toor_dal", 240, d))), at(8, "10:00"));
    expect(a[0]!.verdict).toBe("there");
    expect(a[2]!.chance).toBeLessThan(0.3);
  });

  it("asks about a jar or packet once, then leaves it alone until someone says it's finished", () => {
    const verdict = (...events: KitchenEvent[]) => answerNeeds(facts(events, [need("kasuri_methi", 5, D(16))]), at(15, "10:00"))[0]!.verdict;
    expect(verdict()).toBe("ask");
    expect(verdict(ev("kasuri_methi", "seen", at(1, "10:00"), 5))).toBe("there");
    expect(verdict(ev("kasuri_methi", "out", at(15, "09:00")))).toBe("buy");
  });

  it("never asks about salt", () => {
    expect(answerNeeds(facts([ev("salt", "used", at(10, "13:00"), 8)], [need("salt", 8, D(16))]), at(15, "10:00"))[0]!.verdict).toBe("there");
  });
});

describe("the Kitchen page", () => {
  const now = at(17, "18:00");
  const home: HomeFacts = sharma([meal(D(18), "lunch", ["matar_paneer"])]);

  it("says where each line came from, and never more", () => {
    const f = facts(
      [
        ev("toor_dal", "bought", at(16, "18:00"), 1000),
        ev("atta", "seen", at(17, "10:40"), 400),
        ev("spinach", "out", at(17, "10:41")),
        ev("cauliflower", "seen", at(15, "10:30"), 500),
        ev("cauliflower", "used", at(16, "13:00"), 500),
        ev("salt", "used", at(16, "13:00"), 8),
      ],
      [{ date: D(18), meal: "lunch", item_id: "paneer", name: "Paneer", grams: 250 }, { date: D(18), meal: "lunch", item_id: "turmeric", name: "Turmeric", grams: 3 }],
    );
    const lines = kitchenLines(home, f, now);
    const by = (k: string) => lines.find((l) => l.key === k);
    expect(by("toor_dal")).toMatchObject({ status: "have", source: "Zepto · yesterday" });
    expect(by("atta")).toMatchObject({ status: "have", source: "Rekha saw it · today" });
    expect(by("spinach")).toMatchObject({ status: "out", source: "Rekha said it ran out · today" });
    expect(by("cauliflower")).toMatchObject({ status: "not_sure", source: "Rekha saw it · Tuesday, then used for aloo gobi" });
    expect(by("paneer")).toMatchObject({ status: "needed", source: "Needed for tomorrow lunch" });
    expect(by("salt")).toBeUndefined();
    expect(by("turmeric")).toBeUndefined();
    expect(lines[0]!.status).toBe("out");
  });

  it("remembers dal for weeks, and lets go of vegetables it can't vouch for", () => {
    const f = facts([ev("toor_dal", "bought", at(1, "18:00"), 1000), ev("cauliflower", "bought", at(1, "18:00"), 500)]);
    const lines = kitchenLines(home, f, now);
    expect(lines.map((l) => l.key)).toEqual(["toor_dal"]);
    expect(lines[0]!.source).toBe("Zepto · 1 Dec");
  });

  it("never shows an amount", () => {
    const f = facts([ev("toor_dal", "bought", at(1, "18:00"), 1000), ev("toor_dal", "used", at(5, "13:00"), 200)]);
    expect(JSON.stringify(kitchenLines(home, f, now))).not.toMatch(/\d+ ?(g|kg|ml)\b|left_g/);
  });
});
