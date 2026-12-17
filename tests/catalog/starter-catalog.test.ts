// Checks on the real starter catalog in catalog/*.yaml.
import { describe, expect, it } from "vitest";
import { buildNameIndex, suitsHome } from "../../packages/engines/src/catalog/index.ts";
import { loadCatalog } from "../../scripts/catalog.ts";

const { catalog, errors } = loadCatalog();

describe("the starter catalog", () => {
  it("has no problems", () => {
    expect(errors).toEqual([]);
  });

  it("is big enough to be useful", () => {
    expect(catalog.items.length).toBeGreaterThanOrEqual(150);
    expect(catalog.dishes.length).toBeGreaterThanOrEqual(120);
  });

  it("has dishes for every cuisine and meal", () => {
    for (const cuisine of ["north_indian", "south_indian", "gujarati", "maharashtrian", "bengali", "basics"]) {
      expect(catalog.dishes.filter((d) => d.cuisine === cuisine).length, cuisine).toBeGreaterThanOrEqual(10);
    }
    for (const meal of ["breakfast", "lunch", "dinner"] as const) {
      expect(catalog.dishes.filter((d) => d.meals.includes(meal)).length, meal).toBeGreaterThanOrEqual(25);
    }
  });

  it("gives a Jain home enough to choose from", () => {
    const jain = catalog.recipes.filter((r) => suitsHome(r.flags, ["jain"]));
    expect(jain.length).toBeGreaterThanOrEqual(30);
    // and never something with onion, garlic or potato
    const byId = new Map(catalog.items.map((i) => [i.id, i]));
    for (const r of jain) {
      for (const ing of r.ingredients) {
        const it = byId.get(ing.item)!;
        expect(it.onion_garlic || it.root_veg, `${r.id} uses ${ing.item}`).toBe(false);
      }
    }
  });

  it("understands everyday words a cook uses", () => {
    const index = buildNameIndex(catalog.items);
    const cases: Record<string, string> = {
      tamatar: "tomato",
      pyaz: "onion",
      aloo: "potato",
      dhaniya: "coriander_leaves",
      "hari mirch": "green_chilli",
      doodh: "milk",
      dahi: "curd",
      paneer: "paneer",
      atta: "atta",
      chawal: "rice",
      "arhar dal": "toor_dal",
      jeera: "jeera",
      haldi: "turmeric",
      bhindi: "okra",
      palak: "spinach",
      methi: "fenugreek_leaves",
      "kadi patta": "curry_leaves",
      ande: "egg",
      टमाटर: "tomato",
      दूध: "milk",
    };
    for (const [word, item] of Object.entries(cases)) expect(index.lookup(word), word).toBe(item);
  });

  it("has a typical price for every item", () => {
    expect(catalog.items.filter((i) => i.typical_price_inr === null).map((i) => i.id)).toEqual([]);
  });
});
