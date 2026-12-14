// Made-up kitchens with known right answers.
import { describe, expect, it } from "vitest";
import { cookFallback, planWeek, rankDishes, suggestMeals, toBuyFor, type PlanDish, type PlanItem, type PlanRecipe, type PlanningFacts } from "./suggest.ts";
import type { StockRow } from "../../../shared/src/index.ts";

const NOW = new Date("2026-12-14T06:00:00Z"); // Monday 14 Dec, 11:30 in India
const TODAY = "2026-12-14";
const HOME = "home-1";

const item = (id: string, tracked_as: "count" | "level", freshness: "fast" | "week" | "long", extra: Partial<PlanItem> = {}): PlanItem => ({
  id,
  name: id[0].toUpperCase() + id.slice(1).replace(/_/g, " "),
  tracked_as,
  freshness,
  daily_use: null,
  shelf_life_days: null,
  assumed_present: false,
  ...extra,
});

const ITEMS: PlanItem[] = [
  item("spinach", "level", "fast", { name: "Spinach (palak)" }),
  item("paneer", "level", "fast"),
  item("tomato", "count", "week"),
  item("onion", "count", "long"),
  item("potato", "count", "long"),
  item("cauliflower", "count", "week"),
  item("toor_dal", "level", "long"),
  item("moong_dal", "level", "long"),
  item("atta", "level", "long"),
  item("chicken", "level", "fast"),
  item("garlic", "level", "long"),
  item("jeera", "level", "long"),
  item("salt", "level", "long", { assumed_present: true }),
  item("coriander_leaves", "level", "fast"),
];

const dish = (id: string, meals: ("breakfast" | "lunch" | "dinner")[], tags: string[] = ["regular"], cuisine: PlanDish["cuisine"] = "north_indian"): PlanDish => ({
  id,
  name: id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
  name_hi: null,
  cuisine,
  meals,
  tags,
  video_search: `${id} recipe`,
});

const DISHES: PlanDish[] = [
  dish("palak_dal", ["lunch", "dinner"], ["light"]),
  dish("palak_paneer", ["lunch", "dinner"]),
  dish("aloo_gobi", ["lunch", "dinner"]),
  dish("dal_tadka", ["lunch", "dinner"], ["light"]),
  dish("chicken_curry", ["lunch", "dinner"]),
  dish("jeera_aloo", ["lunch", "dinner"], ["quick", "side"]),
  dish("roti", ["lunch", "dinner"], ["bread", "side"], "basics"),
  dish("idli", ["breakfast"], ["light"], "south_indian"),
];

type Ing = [string, "main" | "garnish" | "masala", "little" | "lot" | number];
const recipe = (id: string, dish_id: string, ings: Ing[], flags: Partial<PlanRecipe> = {}): PlanRecipe => ({
  id,
  dish_id,
  catalog_key: id,
  label: null,
  owner_household_id: null,
  diet: "veg",
  jain_safe: true,
  has_onion_garlic: false,
  contains: [],
  ingredients: ings.map(([item_id, role, a]) => ({ item_id, role, amount_kind: typeof a === "number" ? "count" : a, amount_count: typeof a === "number" ? a : null })),
  ...flags,
});

const RECIPES: PlanRecipe[] = [
  recipe("palak_dal", "palak_dal", [["moong_dal", "main", "lot"], ["spinach", "main", "lot"], ["tomato", "main", 1], ["jeera", "masala", "little"], ["salt", "masala", "little"]]),
  recipe("palak_paneer", "palak_paneer", [["spinach", "main", "lot"], ["paneer", "main", "lot"], ["onion", "main", 1], ["garlic", "masala", "little"]], { jain_safe: false, has_onion_garlic: true }),
  recipe("palak_paneer.jain", "palak_paneer", [["spinach", "main", "lot"], ["paneer", "main", "lot"], ["tomato", "main", 2]], { label: "Jain version", catalog_key: "palak_paneer.jain" }),
  recipe("aloo_gobi", "aloo_gobi", [["potato", "main", 2], ["cauliflower", "main", 1], ["tomato", "main", 1], ["coriander_leaves", "garnish", "little"]], { jain_safe: false }),
  recipe("dal_tadka", "dal_tadka", [["toor_dal", "main", "lot"], ["tomato", "main", 1], ["onion", "main", 1], ["garlic", "masala", "little"]], { jain_safe: false, has_onion_garlic: true }),
  recipe("chicken_curry", "chicken_curry", [["chicken", "main", "lot"], ["onion", "main", 2], ["tomato", "main", 2]], { diet: "nonveg", jain_safe: false, has_onion_garlic: true }),
  recipe("jeera_aloo", "jeera_aloo", [["potato", "main", 4], ["jeera", "masala", "little"]], { jain_safe: false }),
  recipe("roti", "roti", [["atta", "main", "lot"]]),
  recipe("idli", "idli", [["salt", "masala", "little"]]),
];

const row = (item_id: string, v: { count?: number; gauge?: number; bought?: string }): StockRow => ({
  household_id: HOME,
  item_id,
  count: v.count ?? null,
  gauge: v.gauge ?? null,
  bought_on: v.bought ?? null,
  daily_use: null,
  last_confirmed_at: NOW.toISOString(),
  last_confirmed_by: "Anita",
});

/** A well stocked kitchen. Tests change what they need. */
function kitchen(over: Partial<PlanningFacts["home"]> = {}, stock: StockRow[] = FULL): PlanningFacts {
  return {
    home: { id: HOME, avoid: [], avoid_items: [], cuisines: ["north_indian"], usual_dishes: [], nonveg_off_days: [], default_eaters: 4, ...over },
    dishes: DISHES,
    recipes: RECIPES,
    items: ITEMS,
    stock,
    meals: [],
    taste: { favourites: [], stop_suggesting: [], recipe_scores: {} },
  };
}

const FULL: StockRow[] = [
  row("spinach", { gauge: 85, bought: "2026-12-13" }),
  row("paneer", { gauge: 85, bought: "2026-12-13" }),
  row("tomato", { count: 8, bought: "2026-12-12" }),
  row("onion", { count: 8 }),
  row("potato", { count: 10 }),
  row("cauliflower", { count: 1, bought: "2026-12-13" }),
  row("toor_dal", { gauge: 85 }),
  row("moong_dal", { gauge: 85 }),
  row("atta", { gauge: 85 }),
  row("chicken", { gauge: 85, bought: "2026-12-14" }),
  row("garlic", { gauge: 50 }),
  row("jeera", { gauge: 50 }),
];

const ids = (s: { dish_id: string }[]) => s.map((x) => x.dish_id);
const lunch = { date: TODAY, meal: "lunch" as const, now: NOW };

describe("suggestions", () => {
  it("puts palak dishes first when the palak was bought 3 days ago", () => {
    const stock = FULL.map((r) => (r.item_id === "spinach" ? { ...r, bought_on: "2026-12-11" } : r));
    const s = suggestMeals(kitchen({}, stock), lunch);
    expect(ids(s).slice(0, 2).sort()).toEqual(["palak_dal", "palak_paneer"]);
    expect(s[0].soon_text).toBe("Uses the spinach before it spoils");
    expect(s[0].reason).toBe(s[0].soon_text);
  });

  it("never offers a Jain home anything with onion, garlic or potato, and picks the Jain version of a dish", () => {
    const s = rankDishes(kitchen({ avoid: ["jain"] }), lunch);
    expect(ids(s).sort()).toEqual(["palak_dal", "palak_paneer"]);
    expect(s.find((x) => x.dish_id === "palak_paneer")!.recipe_id).toBe("palak_paneer.jain");
  });

  it("skips dishes eaten in the last 3 days, and never ranks roti", () => {
    const f = kitchen();
    f.meals = [{ date: "2026-12-12", meal: "dinner", status: "cooked", picked_by_kind: "family", dish_ids: ["aloo_gobi", "roti"], recipe_ids: ["aloo_gobi", "roti"] }];
    const s = ids(rankDishes(f, lunch));
    expect(s).not.toContain("aloo_gobi");
    expect(s).not.toContain("roti");
    f.meals[0].date = "2026-12-10"; // 4 days ago is fine again
    expect(ids(rankDishes(f, lunch))).toContain("aloo_gobi");
  });

  it("hides non-veg on the home's no non-veg days only", () => {
    expect(ids(rankDishes(kitchen(), lunch))).toContain("chicken_curry");
    expect(ids(rankDishes(kitchen({ nonveg_off_days: ["mon"] }), lunch))).not.toContain("chicken_curry");
    expect(ids(rankDishes(kitchen({ avoid: ["vegetarian"] }), lunch))).not.toContain("chicken_curry");
  });

  it("keeps out dishes with an item the home avoids", () => {
    expect(ids(rankDishes(kitchen({ avoid_items: ["paneer"] }), lunch))).not.toContain("palak_paneer");
  });

  it("says what is missing, and ranks what can be cooked from stock higher", () => {
    const stock = FULL.filter((r) => r.item_id !== "toor_dal");
    const s = rankDishes(kitchen({}, stock), lunch);
    const dal = s.find((x) => x.dish_id === "dal_tadka")!;
    expect(dal.missing).toEqual(["toor_dal"]);
    expect(dal.reason).toBe("Need to buy: toor dal");
    expect(s.findIndex((x) => x.dish_id === "dal_tadka")).toBeGreaterThan(s.findIndex((x) => x.dish_id === "palak_dal"));
  });

  it("counts pieces: one potato is not enough for jeera aloo for 4", () => {
    const stock = FULL.map((r) => (r.item_id === "potato" ? { ...r, count: 1 } : r));
    expect(rankDishes(kitchen({}, stock), lunch).find((x) => x.dish_id === "jeera_aloo")!.missing).toEqual(["potato"]);
  });

  it("treats masalas as at home unless someone said they ran out", () => {
    const noJeeraRow = FULL.filter((r) => r.item_id !== "jeera");
    expect(rankDishes(kitchen({}, noJeeraRow), lunch).find((x) => x.dish_id === "palak_dal")!.missing).toEqual([]);
    const jeeraOut = FULL.map((r) => (r.item_id === "jeera" ? { ...r, gauge: 0 } : r));
    expect(rankDishes(kitchen({}, jeeraOut), lunch).find((x) => x.dish_id === "palak_dal")!.missing).toEqual(["jeera"]);
  });

  it("does not give lunch and dinner the same main ingredient if it can help it", () => {
    const f = kitchen();
    const before = rankDishes(f, { ...lunch, meal: "dinner" }).find((x) => x.dish_id === "palak_paneer")!.score;
    f.meals = [{ date: TODAY, meal: "lunch", status: "picked", picked_by_kind: "family", dish_ids: ["palak_dal"], recipe_ids: ["palak_dal"] }];
    const after = rankDishes(f, { ...lunch, meal: "dinner" }).find((x) => x.dish_id === "palak_paneer")!.score;
    expect(after).toBeLessThan(before);
  });

  it("listens to thumbs up and stop-suggesting", () => {
    const f = kitchen();
    f.taste.favourites = [{ dish_id: "dal_tadka", picks: 4, ups: 3, downs: 0 }];
    expect(rankDishes(f, lunch)[0].dish_id).toBe("dal_tadka");
    f.taste.stop_suggesting = [{ dish_id: "dal_tadka", why: "thumbs down twice" }];
    expect(ids(rankDishes(f, lunch))).not.toContain("dal_tadka");
  });

  it("keeps one of five slots for something new", () => {
    const f = kitchen({ usual_dishes: ["palak_dal", "palak_paneer", "aloo_gobi", "dal_tadka", "chicken_curry"] });
    const s = suggestMeals(f, lunch);
    expect(s).toHaveLength(5);
    expect(s[4].dish_id).toBe("jeera_aloo");
    expect(s[4].is_new).toBe(true);
  });

  it("only uses the home's cuisines and the dishes it ticked", () => {
    expect(ids(rankDishes(kitchen(), { ...lunch, meal: "breakfast" }))).toEqual([]);
    expect(ids(rankDishes(kitchen({ usual_dishes: ["idli"] }), { ...lunch, meal: "breakfast" }))).toEqual(["idli"]);
  });
});

describe("the cook's 1/2/3 fallback", () => {
  it("offers only dishes she can cook from stock, the home's usual ones first", () => {
    const stock = FULL.filter((r) => r.item_id !== "toor_dal" && r.item_id !== "chicken");
    const f = kitchen({}, stock);
    f.taste.favourites = [{ dish_id: "aloo_gobi", picks: 5, ups: 0, downs: 0 }];
    const s = cookFallback(f, lunch);
    expect(s).toHaveLength(3);
    expect(s[0].dish_id).toBe("aloo_gobi");
    expect(s.every((x) => x.missing.length === 0)).toBe(true);
    expect(ids(s)).not.toContain("dal_tadka");
  });
});

describe("planning the week", () => {
  it("fills each meal without repeating a dish within 3 days", () => {
    const slots = ["2026-12-14", "2026-12-15", "2026-12-16"].flatMap((date) => [
      { date, meal: "lunch" as const },
      { date, meal: "dinner" as const },
    ]);
    const plan = planWeek(kitchen(), slots, NOW);
    const chosen = plan.map((p) => p.suggestion?.dish_id).filter(Boolean);
    expect(new Set(chosen).size).toBe(chosen.length);
  });
});

describe("the shopping list from a menu", () => {
  it("adds only what is short, scaled to the people eating", () => {
    const stock = FULL.map((r) => (r.item_id === "tomato" ? { ...r, count: 1 } : r)).filter((r) => r.item_id !== "toor_dal");
    const list = toBuyFor(kitchen({}, stock), ["dal_tadka", "palak_dal"], 8, "Mon lunch", NOW);
    expect(list).toEqual([
      { item_id: "toor_dal", quantity: null, why: "for dal tadka, Mon lunch" },
      { item_id: "tomato", quantity: 3, why: "for dal tadka and palak dal, Mon lunch" },
    ]);
  });
});
