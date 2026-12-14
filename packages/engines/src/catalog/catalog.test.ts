import { describe, expect, it } from "vitest";
import { buildNameIndex, dietFlags, findItemsInText, normalizeName, suitsHome, type DietItem } from "./index.ts";

const items = [
  { id: "tomato", name: "Tomato", names: ["tamatar", "टमाटर", "thakkali"] },
  { id: "green_chilli", name: "Green chilli", names: ["hari mirch", "mirchi"] },
  { id: "red_chilli_powder", name: "Red chilli powder", names: ["lal mirch"] },
  { id: "coriander_leaves", name: "Coriander leaves", names: ["dhaniya", "धनिया"] },
];

describe("item names", () => {
  it("fold the usual spelling differences", () => {
    expect(normalizeName("Tamaatar")).toBe(normalizeName("tamatar"));
    expect(normalizeName("Dhaniya")).toBe(normalizeName("dhania"));
    expect(normalizeName("Bhindi")).toBe(normalizeName("bindi"));
  });

  it("find items in both scripts", () => {
    const index = buildNameIndex(items);
    expect(index.lookup("Tamaatar")).toBe("tomato");
    expect(index.lookup("टमाटर")).toBe("tomato");
    expect(index.lookup("dhania")).toBe("coriander_leaves");
    expect(index.lookup("methi")).toBeNull();
    expect(index.clashes).toEqual([]);
  });

  it("prefer the longest name in a sentence", () => {
    const found = findItemsInText("tamatar khatam, hari mirch bhi kam hai", items);
    expect(found.map((f) => f.item)).toEqual(["tomato", "green_chilli"]);
  });

  it("report names that point to two items", () => {
    const index = buildNameIndex([...items, { id: "chilli_sauce", name: "Chilli sauce", names: ["mirchi"] }]);
    expect(index.clashes.map((c) => c.name)).toContain(normalizeName("mirchi"));
  });
});

describe("diet flags", () => {
  const diet = new Map<string, DietItem>([
    ["toor_dal", { id: "toor_dal", diet: "veg", root_veg: false, onion_garlic: false }],
    ["tomato", { id: "tomato", diet: "veg", root_veg: false, onion_garlic: false }],
    ["garlic", { id: "garlic", diet: "veg", root_veg: true, onion_garlic: true }],
    ["potato", { id: "potato", diet: "veg", root_veg: true, onion_garlic: false }],
    ["egg", { id: "egg", diet: "egg", root_veg: false, onion_garlic: false }],
    ["chicken", { id: "chicken", diet: "nonveg", root_veg: false, onion_garlic: false }],
    ["paneer", { id: "paneer", diet: "veg", root_veg: false, onion_garlic: false, tags: ["dairy"] }],
  ]);

  it("are worked out from the ingredients", () => {
    expect(dietFlags(["toor_dal", "tomato"], diet)).toEqual({ diet: "veg", jain_safe: true, has_onion_garlic: false, contains: [] });
    expect(dietFlags(["toor_dal", "garlic"], diet)).toMatchObject({ jain_safe: false, has_onion_garlic: true });
    expect(dietFlags(["potato"], diet)).toMatchObject({ jain_safe: false, has_onion_garlic: false });
    expect(dietFlags(["egg", "tomato"], diet).diet).toBe("egg");
    expect(dietFlags(["egg", "chicken"], diet).diet).toBe("nonveg");
  });

  it("filter dishes hard for each home's foods to avoid", () => {
    const dal = dietFlags(["toor_dal", "tomato"], diet);
    const dalWithGarlic = dietFlags(["toor_dal", "garlic"], diet);
    const omelette = dietFlags(["egg", "tomato"], diet);
    const paneer = dietFlags(["paneer"], diet);
    expect(suitsHome(dal, ["jain"])).toBe(true);
    expect(suitsHome(dalWithGarlic, ["jain"])).toBe(false);
    expect(suitsHome(dalWithGarlic, ["no_onion_garlic"])).toBe(false);
    expect(suitsHome(omelette, ["vegetarian"])).toBe(false);
    expect(suitsHome(omelette, ["vegetarian", "eggetarian_ok"])).toBe(true);
    expect(suitsHome(paneer, ["dairy_free"])).toBe(false);
  });
});
