import { describe, expect, it } from "vitest";
import { asUsualKind, kindOf, kindOfProduct, kindsFor, kindsForWord, nameWithKind, usualKey } from "./kinds.ts";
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

describe("the kind a home buys", () => {
  const plain = { item_id: "chicken", name: "Chicken" };
  const past = (name: string, variantId = "p1") => [{ variantId, name }];

  it("reads the kind from a product's name", () => {
    expect(kindOfProduct("chicken", "Licious Chicken Boneless Cubes")?.key).toBe("boneless");
    expect(kindOfProduct("chicken", "FreshToHome Chicken Breast Boneless")?.key).toBe("breast");
    expect(kindOfProduct("milk", "Amul Gold Full Cream Milk")?.key).toBe("full_cream");
    expect(kindOfProduct("chicken", "Chicken Masala")).toBeNull();
    expect(kindOfProduct("onion", "Onion")).toBeNull();
  });

  it("a home that only ever bought boneless gets boneless for plain chicken", () => {
    expect(asUsualKind(plain, {}, past("Licious Chicken Boneless Cubes")).name).toBe("Chicken, boneless");
    expect(asUsualKind({ item_id: "milk", name: "Milk" }, {}, past("Amul Gold Full Cream Milk")).name).toBe("Milk, full cream");
  });

  it("stays as it was with nothing to go on, with a kind already named, or when the usual one was bought too", () => {
    expect(asUsualKind(plain, {}, [])).toBe(plain);
    const keema = { item_id: "chicken", name: "Chicken, keema" };
    expect(asUsualKind(keema, { "chicken:boneless": "p1" }, past("Licious Chicken Boneless Cubes"))).toBe(keema);
    expect(asUsualKind(plain, {}, [...past("Chicken Boneless"), ...past("Chicken Curry Cut", "p2")]).name).toBe("Chicken, curry cut");
  });

  it("'always buy' beats what was bought before, and the last one chosen for plain chicken wins", () => {
    const bought = past("Chicken Curry Cut", "p2");
    expect(asUsualKind(plain, { "chicken:boneless": "p1" }, bought).name).toBe("Chicken, boneless");
    expect(asUsualKind(plain, { "chicken:boneless": "p1", "chicken:keema": "p3", chicken: "p3" }, bought).name).toBe("Chicken, keema");
    // Saved before kinds were kept: worked out from what the home bought.
    expect(asUsualKind(plain, { chicken: "p1" }, past("Chicken Boneless")).name).toBe("Chicken, boneless");
    expect(usualKey({ item_id: "chicken", name: "Chicken, boneless" })).toBe("chicken:boneless");
  });
});
