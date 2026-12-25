import { describe, expect, it } from "vitest";
import { cookNotes, cookUnsure, firstPlanDays, homePlan } from "./home.ts";
import { at, D, meal, row, sharma } from "./fixtures.ts";

// A home like the owner's test home: the cook comes at 6:30 PM and makes dinner only.
const evening = (meals = [] as ReturnType<typeof meal>[], list = [] as ReturnType<typeof row>[]) => {
  const base = sharma();
  return sharma(meals, list, { schedule: { ...base.schedule!, meals: ["dinner"], arrives_at: "18:30" } });
};
const ok = { approved_by_id: "M1", approved_by: "Veer" };

describe("Home looks at today and the next cooking day, and no further", () => {
  it("never asks about the day after: with Friday approved on Thursday, Saturday is Week's job", () => {
    // Thursday 9:41 AM. Tonight is picked but not approved, Friday is approved, Saturday is empty.
    const f = evening([meal(D(17), "dinner", ["rajma"]), meal(D(18), "dinner", ["aloo_gobi"], ok)]);
    const p = homePlan(f, at(17, "09:41"));
    expect(p.meals.map((m) => m.card.meal.date)).toEqual([D(17), D(18)]);
    expect(p.nextDate).toBe(D(18));
    expect(p.asks.map((a) => a.title)).toEqual(["Approve today's food"]);
    expect(JSON.stringify(p)).not.toContain("Saturday");
    expect(JSON.stringify(p)).not.toContain(D(19));
  });

  it("today comes first: tonight is the big card and the first ask", () => {
    const f = evening([meal(D(17), "dinner", ["rajma"]), meal(D(18), "dinner", [])]);
    const p = homePlan(f, at(17, "09:41"));
    expect(p.hero).toBe(0);
    expect(p.meals[0]).toMatchObject({ today: true, comes: "6:30 PM", word: "Needs OK", tone: "act" });
    expect(p.meals[1]).toMatchObject({ today: false, comes: null, word: "Pick", tone: "act" });
    expect(p.asks.map((a) => [a.kind, a.when])).toEqual([["approve", "today"], ["pick", "Friday"]]);
  });

  it("an empty dinner tonight is still the next meal until its time has passed", () => {
    const f = evening([meal(D(18), "dinner", ["aloo_gobi"], ok)]);
    const morning = homePlan(f, at(17, "09:41"));
    expect(morning.meals[morning.hero]!.card.meal.date).toBe(D(17));
    expect(morning.asks[0]).toMatchObject({ kind: "pick", when: "today" });
    const night = homePlan(f, at(17, "22:00"));
    expect(night.meals[night.hero]!.card.meal.date).toBe(D(18));
    expect(night.asks.some((a) => a.when === "today")).toBe(false);
  });

  it("asks nothing once both days are approved", () => {
    const f = evening([meal(D(17), "dinner", ["rajma"], { ...ok, checked_at: at(16, "18:40").toISOString() }), meal(D(18), "dinner", ["aloo_gobi"], ok)]);
    const p = homePlan(f, at(17, "09:41"));
    expect(p.asks).toEqual([]);
    expect(p.meals.map((m) => m.word)).toEqual(["6:30 PM", "Approved"]);
  });

  it("on Saturday evening the next day is Monday, since the cook is off on Sunday", () => {
    const p = homePlan(evening(), at(19, "20:00"));
    expect(p.nextDate).toBe(D(21));
    expect(p.asks.at(-1)).toMatchObject({ kind: "pick", when: "Monday" });
  });
});

describe("what Home asks, most urgent first", () => {
  it("asks whether dinner was cooked once mealtime has passed and nobody said", () => {
    const f = evening([meal(D(17), "dinner", ["rajma"], { ...ok, checked_at: at(16, "18:40").toISOString() }), meal(D(18), "dinner", ["aloo_gobi"], ok)]);
    const p = homePlan(f, at(17, "21:45"));
    expect(p.asks[0]).toMatchObject({ kind: "cooked", meal: "dinner", title: "Was dinner cooked?", sub: "Rajma" });
    // The meal that is over stops being "next": Friday's dinner takes the big card.
    expect(p.meals[p.hero]!.card.meal.date).toBe(D(18));
  });

  it("offers Sorted's idea to pick from, and opens that meal first", () => {
    const f = evening([meal(D(18), "dinner", ["aloo_gobi", "roti"], { suggested: true })]);
    const a = homePlan(f, at(17, "09:00")).asks.find((x) => x.when === "Friday")!;
    expect(a).toMatchObject({ kind: "pick", meal: "dinner", title: "Pick Friday's food", sub: "Sorted's idea: Aloo gobi, Roti", action: "Pick" });
  });

  it("names what to buy once the cook has checked", () => {
    const checked = { ...ok, checked_at: at(17, "18:40").toISOString(), checked_by: "cook" as const };
    const f = evening([meal(D(17), "dinner", ["rajma"], { ...ok, with_cook_at: at(17, "18:35").toISOString() }), meal(D(18), "dinner", ["matar_paneer"], checked)], [row("Paneer", "paneer", D(18), ["dinner"]), row("Peas", "peas", D(18), ["dinner"])]);
    const p = homePlan(f, at(17, "19:00"));
    expect(p.asks).toEqual([{ kind: "buy", date: D(18), meal: null, when: "Friday", title: "Buy 2 things", sub: "Paneer and Peas for Friday", action: "See list" }]);
    expect(p.meals.at(-1)).toMatchObject({ word: "To buy", tone: "act" });
  });

  it("a cooked meal says so, and a day off with nothing picked stays off Home", () => {
    const f = sharma([meal(D(16), "lunch", ["rajma"], { ...ok, cooked_at: at(16, "13:10").toISOString() }), meal(D(16), "dinner", ["aloo_gobi"], { ...ok, checked_at: at(15, "10:40").toISOString() })]);
    const p = homePlan(f, at(16, "15:00"));
    // The cook comes once, in the morning: dinner has no time of its own to show.
    expect(p.meals.slice(0, 2).map((m) => [m.card.meal.meal, m.comes, m.word])).toEqual([["lunch", null, "Cooked"], ["dinner", null, "Planned"]]);
    expect(p.hero).toBe(1);
    // Sunday: the cook is off and nothing is planned, so Home shows only Monday.
    const sun = homePlan(sharma(), at(20, "11:00"));
    expect(sun.meals.every((m) => !m.today)).toBe(true);
    expect(sun.nextDate).toBe(D(21));
  });
});

describe("a new home's first plan covers two days", () => {
  const idea = { suggested: true };
  const made = (f: ReturnType<typeof evening>, iso: string) => ({ ...f, household: { ...f.household, created_at: iso } });

  it("asks for both days the first time, before anything else, and only the next day after that", () => {
    // Thursday morning, a home set up just now: Sorted's ideas sit on Friday and Saturday.
    const f = made(evening([meal(D(18), "dinner", ["rajma"], idea), meal(D(19), "dinner", ["aloo_gobi"], idea)]), at(17, "09:30").toISOString());
    const days = firstPlanDays(f, at(17, "09:41"));
    expect(days).toEqual([D(18), D(19)]);
    const first = homePlan(f, at(17, "09:41"), days);
    expect(first.asks.filter((a) => a.kind === "pick").map((a) => a.when)).toEqual(["Friday", "Saturday", "today"]);
    expect(first.meals.map((m) => m.card.meal.date)).toEqual([D(17), D(18), D(19)]);
    // Without the first plan, Saturday stays in Week.
    expect(JSON.stringify(homePlan(f, at(17, "09:41")))).not.toContain("Saturday");
  });

  it("is the same for everyone at home, and ends as its days pass", () => {
    const f = made(evening([meal(D(18), "dinner", ["rajma"], ok), meal(D(19), "dinner", [])]), at(17, "09:30").toISOString());
    // Friday approved by one member: Saturday is still asked of whoever opens Today.
    expect(homePlan(f, at(17, "12:00"), firstPlanDays(f, at(17, "12:00"))).asks.map((a) => a.when)).toContain("Saturday");
    expect(firstPlanDays(f, at(18, "09:41"))).toEqual([D(19)]);
    expect(firstPlanDays(f, at(19, "09:41"))).toEqual([]);
  });

  it("an old home is never new, however quiet it has been", () => {
    const f = made(evening([]), "2026-11-01T05:00:00Z");
    expect(firstPlanDays(f, at(17, "09:41"))).toEqual([]);
    expect(firstPlanDays(evening([]), at(17, "09:41"))).toEqual([]);
  });
});

describe("the time of day is respected", () => {
  it("says when the cook comes only while that visit is still ahead, and only on a day the cook works", () => {
    const f = sharma([meal(D(17), "lunch", ["rajma"], ok), meal(D(20), "lunch", ["rajma"], ok)]);
    const lunch = (day: number, hhmm: string) => homePlan(f, at(day, hhmm)).meals[0]!;
    expect(lunch(17, "09:00").comes).toBe("10:30 AM");
    expect(lunch(17, "10:31").comes).toBeNull();
    expect(lunch(20, "09:00")).toMatchObject({ today: true, comes: null }); // Sunday, off
  });

  it("a lunch whose time has gone by with nothing picked is over, not something to pick", () => {
    // Lunch and dinner home, cook at 10:30. Thursday 4 PM: lunch was never picked, dinner is.
    const f = sharma([meal(D(17), "dinner", ["rajma"], ok), meal(D(18), "lunch", ["aloo_gobi"], ok), meal(D(18), "dinner", ["rajma"], ok)]);
    const p = homePlan(f, at(17, "16:00"));
    const lunch = p.meals.find((m) => m.today && m.card.meal.meal === "lunch")!;
    expect(lunch).toMatchObject({ word: "Not picked", tone: "off" });
    expect(lunch.card.line).toBe("Nothing was picked");
    expect(p.asks.some((a) => a.kind === "pick" && a.when === "today")).toBe(false);
    // In the morning it is still worth asking.
    expect(homePlan(f, at(17, "09:00")).asks[0]).toMatchObject({ kind: "pick", when: "today", meal: "lunch" });
  });

  it("'Buy by' is said only while that time is still ahead", () => {
    const need = row("Paneer", "paneer", D(17), ["dinner"]);
    const f = sharma([meal(D(17), "dinner", ["matar_paneer"], { ...ok, checked_at: at(17, "08:00").toISOString() })], [need]);
    const line = (hhmm: string) => homePlan(f, at(17, hhmm)).meals.find((m) => m.card.meal.meal === "dinner")!.card.line;
    expect(line("09:00")).toMatch(/Buy by/);
    expect(line("16:00")).not.toMatch(/Buy by/);
    expect(line("16:00")).toMatch(/needed now$/);
  });
});

describe("what the cook said stays on Home until it is dealt with", () => {
  const ev = (id: string, kind: string, title: string, time: string) => ({ id, kind, title, body: null, created_at: at(16, time).toISOString() });

  it("'wasn't sure about a dish' stays through a yes to another dish, and goes when that dish is confirmed or its meal is cooked", () => {
    const base = sharma([meal(D(16), "dinner", ["rajma", "aloo_gobi"])]);
    const unsure = ev("e1", "cook_unsure", "Rekha wasn't sure about Rajma", "10:40");
    const withDishes = (confirm: Record<string, string>, cooked = false) => ({
      ...base,
      events: [unsure],
      meals: base.meals.map((m) => ({ ...m, cooked_at: cooked ? at(16, "19:30").toISOString() : null, dishes: m.dishes.map((d) => ({ ...d, confirmed_at: confirm[d.name] ? at(16, confirm[d.name]!).toISOString() : null })) })),
    });
    expect(cookUnsure(withDishes({}), at(16, "11:00"))?.id).toBe("e1");
    expect(cookUnsure(withDishes({ "Aloo gobi": "10:45" }), at(16, "11:00"))?.id).toBe("e1");
    expect(cookUnsure(withDishes({ Rajma: "10:50" }), at(16, "11:00"))).toBeNull();
    expect(cookUnsure(withDishes({}, true), at(16, "20:00"))).toBeNull();
  });

  it("the same dish on two days: a yes to it, or tonight's meal cooked, clears the notice though the other day is still ahead", () => {
    const base = sharma([meal(D(16), "dinner", ["rajma"]), meal(D(19), "lunch", ["rajma"])]);
    const unsure = ev("e1", "cook_unsure", "Rekha wasn't sure about Rajma", "10:40");
    const tonight = base.meals.find((m) => m.date === D(16))!;
    const f = (change: (m: typeof tonight) => typeof tonight) => ({ ...base, events: [unsure], meals: base.meals.map((m) => (m.id === tonight.id ? change(m) : m)) });
    expect(cookUnsure(f((m) => m), at(16, "11:00"))?.id).toBe("e1");
    expect(cookUnsure(f((m) => ({ ...m, dishes: m.dishes.map((d) => ({ ...d, confirmed_at: at(16, "10:45").toISOString() })) })), at(16, "11:00"))).toBeNull();
    expect(cookUnsure(f((m) => ({ ...m, cooked_at: at(16, "19:30").toISOString() })), at(16, "20:00"))).toBeNull();
  });

  it("every note of today that Sorted couldn't read is kept, oldest first", () => {
    const f = { ...sharma(), events: [ev("n2", "cook_note", "Rekha wrote on WhatsApp", "11:05"), ev("n1", "cook_note", "Rekha wrote on WhatsApp", "11:00"), ev("x", "ran_out", "Rekha added to your shopping list", "11:02")] };
    expect(cookNotes(f, at(16, "12:00")).map((e) => e.id)).toEqual(["n1", "n2"]);
    expect(cookNotes(f, at(17, "09:00"))).toEqual([]);
  });
});
