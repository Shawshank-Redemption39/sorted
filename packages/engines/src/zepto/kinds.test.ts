import { describe, expect, it } from "vitest";
import { kindOf, kindsFor, kindsForWord, nameWithKind } from "./kinds.ts";
import { pickProduct, zeptoQuery, type ZeptoProduct } from "./zepto.ts";

const p = (variantId: string, name: string, pack: string, pricePaise: number): ZeptoProduct => ({
  variantId, storeProductId: `sp-${variantId}`, name, brand: null, pack, pricePaise, mrpPaise: null, inStock: true, image: null,
});

describe("which kind", () => {
  it("asks which chicken, and keeps the answer in the row's name", () => {
    const k = kindsFor("chicken")!;
    expect(k.ask).toBe("Which chicken?");
    const boneless = k.kinds.find((x) => x.key === "boneless")!;
    expect(nameWithKind("Chicken", boneless)).toBe("Chicken, boneless");
    expect(nameWithKind("Chicken", k.kinds[0]!)).toBe("Chicken, curry cut");
    expect(kindOf({ item_id: "chicken", name: "Chicken, boneless" })?.key).toBe("boneless");
    expect(kindOf({ item_id: "chicken", name: "Chicken" })).toBeNull();
    expect(kindsFor("onion")).toBeNull();
  });

  it("knows a typed word by its catalog names", () => {
    expect(kindsForWord("murgi", [{ id: "chicken", name: "Chicken", names: ["murgi"] }])?.itemId).toBe("chicken");
    expect(kindsForWord("Chicken")?.itemId).toBe("chicken");
    expect(kindsForWord("tomato")).toBeNull();
  });

  it("searches and buys the kind chosen, not the usual one", () => {
    const shelf = [p("c1", "Licious Chicken Curry Cut", "500 g", 19900), p("c2", "FreshToHome Chicken Boneless Cubes", "450 g", 25900), p("c3", "Chicken Keema", "450 g", 24000)];
    expect(zeptoQuery({ item_id: "chicken", name: "Chicken" })).toBe("chicken curry cut");
    expect(zeptoQuery({ item_id: "chicken", name: "Chicken, boneless" })).toBe("chicken boneless");
    expect(pickProduct({ item_id: "chicken", name: "Chicken" }, shelf)?.variantId).toBe("c1");
    expect(pickProduct({ item_id: "chicken", name: "Chicken, boneless" }, shelf)?.variantId).toBe("c2");
    expect(pickProduct({ item_id: "chicken", name: "Chicken, keema" }, shelf)?.variantId).toBe("c3");
  });
});
