import { describe, expect, it } from "vitest";
import { cookCanCheck, dayApproval, homeSummary, isLocked, mealCard, mealState, missingForDay, pickDay, planDays } from "./meals.ts";
import { at, D, meal, row, sharma } from "./fixtures.ts";

const ctx = (now: Date, f = sharma()) => ({ now, schedule: f.schedule, list: f.list, cookPresent: false });

describe("meal states", () => {
  it("picked before her visit waits for her check", () => {
    const m = meal(D(17), "lunch", ["matar_paneer", "roti"]);
    expect(mealState(m, ctx(at(15, "21:00")))).toBe("waiting_check");
    expect(mealCard(sharma([m]), m, at(15, "21:00")).line).toBe("Rekha checks this on Wed 10:30 AM");
  });

  it("picked after she left is the family's to check", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "20:00").toISOString() });
    expect(mealState(m, ctx(at(16, "20:05")))).toBe("check_yourself");
    expect(mealCard(sharma([m]), m, at(16, "20:05")).line).toBe("Rekha has left for today. Check these yourself");
  });

  it("doesn't say the cook has left before the cook has come, or in a home with no cook", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "20:00").toISOString() });
    const line = (day: number, time: string, extra = {}) => mealCard(sharma([m], [], extra), m, at(day, time)).line;
    expect(line(17, "08:00")).toBe("Not checked yet. Check these yourself");
    expect(line(17, "12:00")).toBe("Rekha has left for today. Check these yourself");
    const twice = { schedule: { ...sharma().schedule!, second_arrives_at: "18:00" } };
    expect(line(17, "12:00", twice)).toBe("Not checked yet. Check these yourself");
    expect(line(16, "20:05", { cook: null, schedule: null })).toBe("Check these yourself");
  });

  it("picked just after the deadline while she is still here goes to her", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "10:50").toISOString() });
    expect(mealState(m, { ...ctx(at(16, "10:51")), cookPresent: true })).toBe("waiting_check");
  });

  it("checked with something missing needs buying, then is ready once bought", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { checked_at: at(16, "10:40").toISOString(), checked_by: "cook" });
    const paneer = row("Paneer", "paneer", D(17), ["lunch"]);
    const f = sharma([m], [paneer]);
    const card = mealCard(f, m, at(16, "11:00"));
    expect(card.state).toBe("needs_buying");
    expect(card.line).toBe("Paneer is needed. Buy by Thu 10:30 AM");
    paneer.bought_at = at(16, "13:00").toISOString();
    expect(mealCard(f, m, at(16, "13:01")).state).toBe("ready");
  });

  it("a menu changed after the check is not checked any more", () => {
    const m = meal(D(17), "lunch", ["rajma"], { checked_at: at(16, "10:40").toISOString(), picked_at: at(16, "19:00").toISOString() });
    expect(mealState(m, ctx(at(16, "19:01")))).toBe("check_yourself");
  });

  it("locks when she taps Shuru, or 30 minutes after she fetched the menu", () => {
    const m = meal(D(16), "lunch", ["aloo_gobi"], { with_cook_at: at(16, "10:31").toISOString() });
    expect(mealState(m, ctx(at(16, "10:40")))).toBe("with_cook");
    expect(isLocked(m, at(16, "11:02"))).toBe(true);
    expect(mealState({ ...m, started_at: at(16, "10:45").toISOString() }, ctx(at(16, "10:46")))).toBe("cooking");
  });
});

describe("today's day cards say where each day stands", () => {
  const checked = { checked_at: at(16, "10:40").toISOString(), checked_by: "cook" as const };

  it("an item in the Zepto cart is no longer needed; ordered and waiting for payment says so; then bought", () => {
    const m = meal(D(17), "dinner", ["aloo_gobi"], checked);
    const okra = { ...row("Okra", "okra", D(17), ["dinner"]), in_cart: true };
    const f = sharma([m], [okra]);
    let card = mealCard(f, m, at(16, "20:00"));
    expect(card.state).toBe("in_cart");
    expect(card.line).toBe("Okra is in your Zepto cart");
    expect(card.missing).toEqual([]);
    expect(homeSummary(f, at(16, "20:00")).headline).not.toMatch(/Buy/);
    okra.in_cart = false;
    (okra as { ordered?: boolean }).ordered = true;
    expect(mealCard(f, m, at(16, "20:05")).line).toBe("Okra is ordered on Zepto, waiting for payment");
    okra.bought_at = at(16, "20:10").toISOString();
    card = mealCard(f, m, at(16, "20:11"));
    expect(card.state).toBe("ready");
    expect(card.line).toBe("Okra is bought. Thursday dinner is sorted");
  });

  it("after mealtime, if the cook didn't say done, the home is asked whether it was cooked", () => {
    const m = meal(D(16), "dinner", ["rajma"], { ...checked, with_cook_at: at(16, "10:31").toISOString() });
    expect(mealCard(sharma([m]), m, at(16, "20:00")).askCooked).toBe(false);
    expect(mealCard(sharma([m]), m, at(16, "21:40")).askCooked).toBe(true);
    // Tomorrow's food is never asked about.
    const thu = meal(D(17), "dinner", ["rajma"]);
    expect(mealCard(sharma([thu]), thu, at(16, "23:00")).askCooked).toBe(false);
  });

  it("the answer is shown with who said it and when, and can be undone the same day", () => {
    const base = meal(D(16), "dinner", ["rajma"], { started_at: at(16, "19:00").toISOString() });
    const yes = { ...base, cooked_at: at(16, "22:05").toISOString(), cooked_by: "Veer" };
    let card = mealCard(sharma([yes]), yes, at(16, "22:06"));
    expect(card.line).toBe("Cooked · Veer said so at 10:05 PM");
    expect(card.askCooked).toBe(false);
    expect(card.canUndoCooked).toBe(true);
    const no = { ...base, not_cooked_at: at(16, "22:05").toISOString(), not_cooked_by: "Veer" };
    card = mealCard(sharma([no]), no, at(16, "22:06"));
    expect(card.state).toBe("not_cooked");
    expect(card.line).toBe("Not cooked · Veer said so at 10:05 PM");
    const cook = { ...base, cooked_at: at(16, "13:40").toISOString() };
    card = mealCard(sharma([cook]), cook, at(16, "14:00"));
    expect(card.line).toBe("Cooked · Rekha said done at 1:40 PM");
    expect(card.canUndoCooked).toBe(false);
  });

  it("each day says who approved it, or that it needs an Approve", () => {
    const a = meal(D(17), "lunch", ["rajma"], { approved_by_id: "M1", approved_by: "Veer" });
    const b = meal(D(17), "dinner", ["aloo_gobi"], { approved_by_id: "M1", approved_by: "Veer" });
    expect(dayApproval([a, b])).toEqual({ by: "Veer", waiting: false });
    expect(dayApproval([a, { ...b, approved_by_id: null, approved_by: null }])).toEqual({ by: null, waiting: true });
    expect(dayApproval([meal(D(17), "lunch", [])])).toBeNull();
  });
});

describe("what the family sees first", () => {
  it("asks for the next cooking day by its deadline", () => {
    const s = homeSummary(sharma(), at(15, "20:00"));
    // Tuesday 8 PM: Wednesday was checked this morning, so pick Thursday; Wednesday is yours to check
    expect(s.next.date).toBe(D(17));
    expect(s.soon.map((d) => d.label)).toEqual(["Wednesday"]);
    expect(s.headline).toBe("Pick Wednesday's food and check it yourself");
    const m = [meal(D(16), "lunch", ["rajma"], { checked_at: at(15, "10:40").toISOString() }), meal(D(16), "dinner", ["aloo_gobi"], { checked_at: at(15, "10:40").toISOString() })];
    expect(homeSummary(sharma(m), at(15, "20:00")).headline).toBe("Pick Thursday's food by Wed 10:30 AM");
  });

  it("on Saturday evening the next day is Monday", () => {
    const s = homeSummary(sharma(), at(18, "20:00"));
    expect(s.next.label).toBe("Monday");
  });

  it("puts what to buy first", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { checked_at: at(16, "10:40").toISOString() });
    const s = homeSummary(sharma([m], [row("Paneer", "paneer", D(17), ["lunch"])]), at(16, "12:00"));
    expect(s.headline).toBe("Buy Paneer");
  });

  it("counts the things to buy when there are too many to name", () => {
    const m = meal(D(17), "lunch", ["matar_paneer"], { checked_at: at(16, "10:40").toISOString() });
    const n = meal(D(17), "dinner", ["matar_paneer"], { checked_at: at(16, "10:40").toISOString() });
    const rows = ["Paneer", "Onion", "Tomato"].map((x) => row(x, x.toLowerCase(), D(17), ["lunch"]));
    const summary = (list: typeof rows) => homeSummary(sharma([m, n], list), at(16, "12:00")).headline;
    expect(summary(rows)).toBe("Buy Paneer, Onion and Tomato");
    // An ingredient both meals need counts once.
    expect(summary([...rows, row("Potato", "potato", D(17), ["lunch", "dinner"])])).toBe("Buy 4 things for Thursday");
  });
});

describe("planning two days ahead", () => {
  it("on the first day plans tomorrow and the day after; tomorrow is the family's to check once she has been", () => {
    // Tuesday 8 PM, nothing planned yet
    expect(planDays(sharma(), at(15, "20:00"))).toEqual([D(16), D(17)]);
    expect(cookCanCheck(sharma(), D(16), at(15, "20:00"))).toBe(false);
    expect(cookCanCheck(sharma(), D(17), at(15, "20:00"))).toBe(true);
  });

  it("in the morning, before she comes, the day to pick is still the day after tomorrow", () => {
    expect(pickDay(sharma(), at(15, "08:00"))).toBe(D(17));
    // she checks Wednesday this morning, so Wednesday picked now still goes to her
    expect(cookCanCheck(sharma(), D(16), at(15, "08:00"))).toBe(true);
    const s = homeSummary(sharma(), at(15, "08:00"));
    expect(s.soon.map((d) => d.date)).toEqual([D(16)]);
    expect(s.headline).toBe("Pick Wednesday's food by Tue 10:30 AM");
  });

  it("from the second day only the day after is new", () => {
    const ok = { approved_by_id: "m1", approved_by: "Priya" };
    const wed = [meal(D(16), "lunch", ["rajma"], ok), meal(D(16), "dinner", ["aloo_gobi"], ok)];
    const s = homeSummary(sharma(wed), at(15, "08:00"));
    expect(s.next.date).toBe(D(17));
    expect(s.headline).toBe("Pick Thursday's food by Wed 10:30 AM");
  });

  it("picked food still waits for an Approve; picking alone never approves", () => {
    const wed = [meal(D(16), "lunch", ["rajma"]), meal(D(16), "dinner", ["aloo_gobi"])];
    expect(homeSummary(sharma(wed), at(15, "08:00")).headline).toBe("Approve Wednesday's food");
    const idea = wed.map((m) => ({ ...m, suggested: true }));
    expect(homeSummary(sharma(idea), at(15, "08:00")).headline).toBe("Pick Wednesday's food");
  });

  it("a cook who is not on WhatsApp can't check, so the family does", () => {
    const f = sharma([], [], { cook: { id: "C1", name: "Rekha", phone: null, consent_at: null } });
    expect(cookCanCheck(f, D(17), at(15, "20:00"))).toBe(false);
  });

  it("Saturday's visit checks Monday, so on Friday the days are Saturday and Monday", () => {
    expect(planDays(sharma(), at(18, "20:00"))).toEqual([D(19), D(21)]);
  });
});

describe("missing items belong to the meals that use them", () => {
  it("ties paneer to lunch and rajma to dinner", () => {
    const meals = [meal(D(17), "lunch", ["matar_paneer"]), meal(D(17), "dinner", ["rajma", "jeera_rice"])];
    const r = missingForDay(meals, [
      { item_id: "paneer", name: "Paneer", status: "out" },
      { item_id: "rajma", name: "Rajma", status: "low" },
      { item_id: "tomato", name: "Tomato", status: "out" },
      { item_id: "salt", name: "Salt", status: "out" },
    ]);
    expect(r.map((x) => x.for_meals)).toEqual([["lunch"], ["dinner"], ["lunch", "dinner"], ["lunch", "dinner"]]);
  });
});

describe("a home whose cook makes only some meals", () => {
  it("shows only those meals, even when a row exists for another meal", async () => {
    const { mealsOfDay, cooksMeal } = await import("./meals.ts");
    const lunch = meal(D(15), "lunch", ["matar_paneer", "roti"]);
    const dinner = meal(D(15), "dinner", ["roti"]);
    const base = sharma();
    const f = sharma([lunch, dinner], [], { schedule: { ...base.schedule!, meals: ["dinner"], arrives_at: "18:30" } });
    expect(mealsOfDay(f, D(15)).map((m) => m.meal)).toEqual(["dinner"]);
    expect(cooksMeal(f, "lunch")).toBe(false);
    expect(cooksMeal(f, "dinner")).toBe(true);
  });
});
