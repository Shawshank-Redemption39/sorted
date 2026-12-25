import { describe, expect, it } from "vitest";
import type { KitchenFacts } from "./stock.ts";
import { likelyFinished } from "./wall.ts";

const ids = ["milk", "onion", "tomato", "potato", "bread", "egg", "curd", "atta", "rice", "toor_dal", "cooking_oil", "banana", "paneer", "salt", "spinach"];
const items = ids.map((id) => ({ id, name: id }));
const now = new Date("2026-12-25T10:00:00+05:30");
const empty: KitchenFacts = { eaters: 4, events: [], items: [], needs: [] };
const need = (item_id: string, date: string) => ({ date, meal: "lunch" as const, item_id, name: item_id, grams: 100 });
const wall = (k: KitchenFacts, home = {}, skip: string[] = [], most = 12) => likelyFinished(k, items, home, now, new Set(skip), most).map((x) => x.key);

describe("what's finished at home", () => {
  it("a new home sees everyday things, and none it doesn't eat", () => {
    expect(wall(empty).slice(0, 4)).toEqual(["milk", "onion", "tomato", "potato"]);
    expect(wall(empty, { diet: "veg" })).not.toContain("egg");
    expect(wall(empty, { diet: "jain" })).not.toContain("onion");
    expect(wall(empty, { no_onion_garlic: true })).not.toContain("onion");
  });
  it("what the home cooks often comes up; masalas and things already on the list don't", () => {
    const k = { ...empty, items: [{ id: "salt", name: "salt", shelf: "masalas", daily_g: null, buy_g: null, keeps_days: null, everyday: true, track: "no" as const }], needs: ["26", "27", "28"].flatMap((d) => [need("paneer", `2026-12-${d}`), need("salt", `2026-12-${d}`)]) };
    expect(wall(k, {}, ["milk"], 9)).toContain("paneer");
    expect(wall(k, {}, ["milk"])).not.toContain("milk");
    expect(wall(k)).not.toContain("salt");
  });
  it("what was bought yesterday goes last", () => {
    const k: KitchenFacts = {
      ...empty,
      items: [{ id: "potato", name: "potato", shelf: "vegetables", daily_g: 30, buy_g: 1000, keeps_days: 21, everyday: false, track: "amount" }],
      events: [{ item_id: "potato", name: "potato", what: "bought", amount_g: 2000, how: "zepto", by: "Priya", at: "2026-12-24T10:00:00+05:30" } as KitchenFacts["events"][number]],
    };
    expect(wall(k, {}, [], 20).at(-1)).toBe("potato");
  });
});
