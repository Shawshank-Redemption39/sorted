import { describe, expect, it } from "vitest";
import type { HomePay, PayMonth } from "../../../shared/src/index.ts";
import { at, D, meal, row, sharma } from "../meals/fixtures.ts";
import { menuLine } from "../conversation/cook.ts";
import { kitchenLines } from "./kitchen.ts";
import { payDue, payNote, previousMonth, upiLink } from "./pay.ts";
import { dishKey, mealsToRate, notesLine, peopleFor, tally, weekStart } from "./week.ts";

const month = (m: string, extra: Partial<PayMonth> = {}): PayMonth => ({ month: m, days_worked: 0, leave_days: 0, amount_inr: 6000, method: null, paid_at: null, received_at: null, ...extra });
const pay = (months: PayMonth[], monthly: number | null = 6000): HomePay => ({ monthly_inr: monthly, months });

describe("paying the cook", () => {
  it("on the 1st, reminds for the month just ended", () => {
    const due = payDue(pay([month("2027-01-01"), month("2026-12-01", { days_worked: 16 })]), "2027-01-01");
    expect(due?.month.month).toBe("2026-12-01");
    expect(due?.remind).toBe(true);
    expect(due?.early).toBe(false);
  });

  it("once last month is paid, offers this month early and stops reminding", () => {
    const due = payDue(pay([month("2027-01-01"), month("2026-12-01", { days_worked: 16, paid_at: "2027-01-01T05:00:00Z" })]), "2027-01-03");
    expect(due?.month.month).toBe("2027-01-01");
    expect(due?.remind).toBe(false);
    expect(due?.early).toBe(true);
  });

  it("nothing is due until the family says how much they pay her", () => {
    expect(payDue(pay([month("2026-12-01", { amount_inr: null })], null), "2026-12-18")).toBeNull();
  });

  it("previous month crosses the year", () => {
    expect(previousMonth("2027-01-01")).toBe("2026-12-01");
  });

  it("the QR holds her UPI ID, the amount and a short note; the app link has no amount", () => {
    const note = payNote("Sharma ghar", "2026-12-01");
    expect(note).toBe("Sorted · Sharma · Dec");
    const qr = upiLink("rekha@okaxis", "Rekha", { amount: 6000, note });
    expect(qr).toBe("upi://pay?pa=rekha%40okaxis&pn=Rekha&am=6000.00&cu=INR&tn=Sorted%20%C2%B7%20Sharma%20%C2%B7%20Dec");
    expect(upiLink("rekha@okaxis", "Rekha")).not.toContain("am=");
  });
});

describe("the week and the Table", () => {
  it("weeks start on Monday", () => {
    expect(weekStart(D(18))).toBe(D(14)); // Fri 18 Dec → Mon 14
    expect(weekStart(D(20))).toBe(D(14)); // Sun 20 → Mon 14
    expect(weekStart(D(21))).toBe(D(21));
  });

  it("notes say who is out and how many eat", () => {
    const line = notesLine([{ id: "n", date: D(18), meal: "dinner", kind: "out", count: 1, member_id: "m", by: "Arjun" }], 3, "dinner");
    expect(line).toBe("Arjun is out · dinner for 3");
  });

  it("a meal nobody has picked yet still counts its guests and who is out", () => {
    const note = { date: D(20), meal: "dinner" as const, member_id: "m", by: "Arjun" };
    const f = sharma([], [], { notes: [{ ...note, id: "a", kind: "guest", count: 2 }, { ...note, id: "b", kind: "out", count: 1 }, { ...note, id: "c", kind: "late", count: 1 }] });
    expect(peopleFor(f, { date: D(20), meal: "dinner", people: undefined })).toBe(f.household.eaters + 1);
    expect(peopleFor(f, { date: D(20), meal: "dinner", people: 6 })).toBe(6); // the database's own number wins
    expect(peopleFor(f, { date: D(21), meal: "dinner", people: undefined })).toBe(f.household.eaters);
  });

  it("counts taps on a dish and finds meals still to rate", () => {
    const m = meal(D(17), "lunch", ["rajma", "jeera_rice"], { cooked_at: at(17, "13:00").toISOString() });
    const f = sharma([m], [], { me: { id: "me", username: "Priya", role: "admin" }, feedback: [{ meal_id: m.id, position: 0, member_id: "me", by: "Priya", rating: "loved" }] });
    expect(tally(f.feedback, m.id, 0, "me")).toEqual({ loved: 1, fine: 0, not_again: 0, mine: "loved" });
    expect(mealsToRate(f, D(17)).map((x) => x.id)).toEqual([m.id]); // jeera rice not rated yet
    expect(dishKey(m.dishes[0]!)).toBe("d:rajma");
  });
});

describe("what the cook is told", () => {
  it("names who eats, what to leave out and whose food to keep", () => {
    const m = meal(D(17), "dinner", ["rajma"], { people: 3, keep_food: 1 });
    m.dishes[0]!.left_out = [{ item_id: "onion", name: "Onion", names: ["pyaz", "pyaaz"] }];
    expect(menuLine(sharma([m]), m)).toBe("Dinner, 3 log: rajma (pyaz nahi). 1 ka khana rakhna.");
  });
  it("falls back to the home's number", () => {
    const m = meal(D(17), "lunch", ["aloo_gobi"]);
    expect(menuLine(sharma([m]), m)).toBe("Lunch, 4 log: aloo gobi.");
    expect(menuLine(sharma([m]), { ...m, spice: "mild" })).toBe("Lunch, 4 log, kam teekha: aloo gobi.");
    expect(menuLine(sharma([m]), { ...m, spice: "hot" })).toBe("Lunch, 4 log, zyada teekha: aloo gobi.");
  });
});

describe("the kitchen", () => {
  it("says where each line came from, and never more", () => {
    const now = at(17, "18:00");
    const cooked = meal(D(16), "lunch", ["aloo_gobi"], { cooked_at: at(16, "13:00").toISOString() });
    const checked = meal(D(17), "lunch", ["rajma"], { checked_at: at(16, "10:40").toISOString(), checked_by: "cook" });
    const ahead = meal(D(18), "lunch", ["matar_paneer"]);
    const list = [row("Tomato", "tomato", D(17), ["lunch"]), row("Rice", "rice", D(15), ["lunch"], { bought_at: at(15, "18:00").toISOString(), bought_by: "Priya" })];
    const lines = kitchenLines(sharma([cooked, checked, ahead], list), now);
    const by = (k: string) => lines.find((l) => l.key === k);
    expect(by("tomato")).toMatchObject({ status: "out", source: "Rekha said it ran out · on the list" });
    expect(by("rice")).toMatchObject({ status: "have", source: "Priya bought it · Tuesday" });
    expect(by("potato")).toMatchObject({ status: "have", source: "Used for aloo gobi · yesterday" });
    expect(by("rajma")).toMatchObject({ status: "have", source: "Rekha saw it · yesterday" });
    expect(by("paneer")).toMatchObject({ status: "needed", source: "Needed for tomorrow lunch" });
    expect(lines[0]!.status).toBe("out");
  });
});
