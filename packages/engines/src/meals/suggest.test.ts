import { describe, expect, it } from "vitest";
import { fitsDiet, suggestMeal, type SuggestDish } from "./suggest.ts";

const d = (dish_id: string, tags: string[] = [], extra: Partial<SuggestDish> = {}): SuggestDish => ({
  dish_id, meals: ["lunch", "dinner"], tags, diet: "veg", jain_safe: false, has_onion_garlic: true, ...extra,
});
const DISHES = [
  d("rajma"), d("dal_tadka"), d("aloo_gobi"), d("palak_paneer"),
  d("butter_chicken", [], { diet: "nonveg" }),
  d("jain_dal", [], { jain_safe: true, has_onion_garlic: false }),
  d("veg_pulao", ["one_pot", "rice"]),
  d("roti", ["bread", "side"], { jain_safe: true, has_onion_garlic: false }),
  d("plain_rice", ["rice", "side"], { jain_safe: true, has_onion_garlic: false }),
  d("raita", ["side"]),
];
const home = { diet: "veg" as const, no_onion_garlic: false, regulars: ["rajma", "dal_tadka", "aloo_gobi"] };

describe("suggesting a meal", () => {
  it("diet rules", () => {
    expect(fitsDiet(DISHES[4]!, home)).toBe(false);
    expect(fitsDiet(DISHES[4]!, { diet: "nonveg", no_onion_garlic: false })).toBe(true);
    expect(fitsDiet(DISHES[0]!, { diet: "jain", no_onion_garlic: false })).toBe(false);
    expect(fitsDiet(DISHES[5]!, { diet: "jain", no_onion_garlic: false })).toBe(true);
    expect(fitsDiet(DISHES[0]!, { diet: "veg", no_onion_garlic: true })).toBe(false);
  });

  it("a main plus roti or rice, never a side as the main, never non-veg for a veg home", () => {
    for (let i = 1; i <= 28; i++) {
      const date = `2027-01-${String(i).padStart(2, "0")}`;
      for (const meal of ["lunch", "dinner"] as const) {
        const s = suggestMeal({ home, dishes: DISHES, meal, date, recent: [] });
        expect(s.length).toBeGreaterThan(0);
        expect(["roti", "plain_rice", "raita", "butter_chicken"]).not.toContain(s[0]);
        if (s[0] === "veg_pulao") expect(s).toEqual(["veg_pulao"]);
        else expect(["roti", "plain_rice"]).toContain(s[1]);
      }
    }
  });

  it("mostly regulars, sometimes something new", () => {
    const mains = Array.from({ length: 60 }, (_, i) => suggestMeal({ home, dishes: DISHES, meal: "lunch", date: `d${i}`, recent: [] })[0]!);
    const reg = mains.filter((m) => home.regulars.includes(m)).length;
    expect(reg).toBeGreaterThan(30);
    expect(reg).toBeLessThan(60);
  });

  it("skips what was eaten recently, what someone disliked, and what another meal already has", () => {
    const s = suggestMeal({ home: { ...home, regulars: ["rajma"] }, dishes: DISHES, meal: "lunch", date: "x", recent: ["rajma"], avoid: ["dal_tadka"], taken: ["aloo_gobi"] });
    expect(s[0]).not.toMatch(/rajma|dal_tadka|aloo_gobi/);
  });

  it("a Jain home only gets Jain-safe dishes", () => {
    const s = suggestMeal({ home: { diet: "jain", no_onion_garlic: true, regulars: [] }, dishes: DISHES, meal: "dinner", date: "y", recent: [] });
    expect(s).toEqual(["jain_dal", "roti"]);
  });

  it("the same day gives the same suggestion", () => {
    const a = suggestMeal({ home, dishes: DISHES, meal: "dinner", date: "2027-02-02", recent: [] });
    expect(suggestMeal({ home, dishes: DISHES, meal: "dinner", date: "2027-02-02", recent: [] })).toEqual(a);
  });
});
