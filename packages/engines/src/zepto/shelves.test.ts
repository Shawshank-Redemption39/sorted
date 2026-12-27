import { describe, expect, it } from "vitest";
import { brandOf, cookedWith, isItem, itemOfProduct, otherPacks, plainProduct, searchGroups, similarProducts } from "./shelves.ts";
import type { ZeptoProduct } from "./zepto.ts";

const ITEMS = [
  { id: "chicken", name: "Chicken", names: ["murgi"] },
  { id: "tomato", name: "Tomato", names: ["tamatar"] },
  { id: "green_chilli", name: "Green chilli", names: ["hari mirch"] },
  { id: "milk", name: "Milk", names: ["doodh"] },
];
const chicken = ITEMS[0]!;
let n = 0;
const p = (name: string, pack = "500 g", o: Partial<ZeptoProduct> = {}): ZeptoProduct => ({ variantId: `v${++n}`, storeProductId: "s", name, brand: null, pack, pricePaise: 10000, mrpPaise: null, inStock: true, image: null, ...o });
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

const cubes = p("Licious Chicken Boneless Cubes", "450 g");
const big = p("Licious Chicken Boneless Cubes", "900 g");
const curry = p("Licious Chicken Curry Cut");
const zorabian = p("Zorabian Chicken Curry Cut");
const fth = p("FreshToHome Chicken Breast Boneless");
const masala = p("Everest Chicken Masala", "100 g");
const gone = p("Licious Chicken Keema", "450 g", { inStock: false });
const shelf = [zorabian, masala, fth, gone, curry, big, cubes];
const isIt = (x: { name: string }) => isItem(chicken, x);

describe("a search", () => {
  it("puts what the home buys first, then its brand, then the rest", () => {
    const g = searchGroups(shelf, [cubes], { bought: (x) => x.variantId === cubes.variantId, isIt });
    expect(g.map((x) => [x.what, names(x.products)])).toEqual([
      ["mine", ["Licious Chicken Boneless Cubes"]],
      ["brand", ["Licious Chicken Curry Cut", "Licious Chicken Boneless Cubes", "Licious Chicken Keema"]], // sold out goes last
      ["rest", ["Zorabian Chicken Curry Cut", "FreshToHome Chicken Breast Boneless", "Everest Chicken Masala"]],
    ]);
    expect(g[1]!.brand).toBe("Licious");
  });
  it("knows the brand from another pack of the same thing, also when that one isn't on the shelf", () => {
    const g = searchGroups([zorabian, curry], [p("Licious Chicken Drumsticks")], { bought: () => false, isIt });
    expect(g.map((x) => x.what)).toEqual(["brand", "rest"]);
  });
  it("a brand bought for something else says nothing: Amul butter doesn't lift Amul milk", () => {
    const milk = p("Amul Taaza Toned Milk", "500 ml", { brand: "Amul" });
    const g = searchGroups([milk], [p("Amul Butter", "100 g", { brand: "Amul" })], { bought: () => false, isIt: (x) => isItem(ITEMS[3]!, x) });
    expect(g.map((x) => x.what)).toEqual(["rest"]);
  });
  it("with nothing bought before, is Zepto's own order", () => {
    expect(names(searchGroups([zorabian, fth, curry], [], { bought: () => false, isIt })[0]!.products)).toEqual(names([zorabian, fth, curry]));
  });
  it("two tomatoes are not one brand", () => {
    const local = p("Tomato Local");
    const g = searchGroups([p("Tomato Hybrid"), local], [local], { bought: (x) => x === local, isIt: (x) => isItem(ITEMS[1]!, x), thing: ["Tomato", "tamatar"] });
    expect(g.map((x) => x.what)).toEqual(["mine", "rest"]);
  });
});

describe("a product's page", () => {
  it("its other sizes", () => {
    expect(otherPacks(cubes, shelf).map((x) => x.pack)).toEqual(["450 g", "900 g"]);
    expect(otherPacks(curry, shelf)).toHaveLength(1);
    expect(otherPacks(p("Onion 1 kg", "1 kg"), [p("Onion 500 g", "500 g")]).map((x) => x.pack)).toEqual(["1 kg", "500 g"]);
  });
  it("what is like it: the same brand first, never masala, sold out or itself in another size", () => {
    expect(names(similarProducts(cubes, shelf, { item: chicken, bought: () => false }))).toEqual(["Licious Chicken Curry Cut", "Zorabian Chicken Curry Cut", "FreshToHome Chicken Breast Boneless"]);
  });
  it("something Sorted doesn't know goes by its last word", () => {
    const kissan = p("Kissan Tomato Ketchup", "450 g", { brand: "Kissan" });
    expect(plainProduct(kissan)).toBe("tomato ketchup");
    expect(names(similarProducts(kissan, [p("Heinz Tomato Ketchup"), p("Tomato Hybrid")], { item: null, bought: () => false }))).toEqual(["Heinz Tomato Ketchup"]);
  });
  it("which thing a product is", () => {
    expect(itemOfProduct(cubes, ITEMS)).toBe("chicken");
    expect(itemOfProduct(p("Green Chilli"), ITEMS)).toBe("green_chilli");
    expect(itemOfProduct(p("Kissan Tomato Ketchup"), ITEMS)).toBeNull();
    expect(itemOfProduct(p("Lay's Classic"), ITEMS)).toBeNull();
  });
  it("what it is cooked with, the most often first", () => {
    const d = (...ids: string[]) => ({ ingredients: ids.map((item_id) => ({ item_id })) });
    const dishes = [d("chicken", "onion", "curd"), d("chicken", "onion", "tomato"), d("chicken", "onion", "curd"), d("onion", "potato"), d("banana", "milk")];
    expect(cookedWith("chicken", dishes)).toEqual(["onion", "curd"]);
    expect(cookedWith("banana", dishes)).toEqual([]);
  });
  it("brands", () => {
    expect([brandOf(p("Fresh Paneer")), brandOf(p("Onion")), brandOf(p("24 Mantra Atta")), brandOf(p("x y", "", { brand: "Amul" }))]).toEqual([null, null, null, "Amul"]);
  });
});
