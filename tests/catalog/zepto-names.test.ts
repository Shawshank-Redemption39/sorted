// The things in Sorted's catalog against the names Zepto sells them under: found when it is the thing,
// and nothing picked when it only shares a word with it.
import { describe, expect, it } from "vitest";
import { loadCatalog } from "../../scripts/catalog.ts";
import { pickProduct, type ZeptoProduct } from "../../packages/engines/src/zepto/index.ts";

const items = new Map(loadCatalog().catalog.items.map((i) => [i.id, i]));
const p = (name: string, more: Partial<ZeptoProduct> = {}): ZeptoProduct => ({ variantId: name, storeProductId: name, name, brand: null, pack: "500 g", pricePaise: 5000, mrpPaise: null, inStock: true, image: null, ...more });
const pick = (id: string, ...shelf: (string | ZeptoProduct)[]) => {
  const i = items.get(id)!;
  return pickProduct({ item_id: id, name: i.name, names: i.names, price_per: i.price_per }, shelf.map((x) => (typeof x === "string" ? p(x) : x)))?.name ?? null;
};
const typed = (name: string, ...shelf: string[]) => pickProduct({ item_id: null, name }, shelf.map((x) => p(x)))?.name ?? null;

describe("the catalog on Zepto's shelf", () => {
  // Each after something that shares a word with it and costs the same.
  it.each([
    ["tomato_ketchup", "Kissan Fresh Tomato Ketchup", "Tomato Hybrid"],
    ["tomato_ketchup", "Heinz Ketchup", "Tomato Local", "Ching's Dark Soy Sauce"],
    ["spring_onion", "Spring Onion", "Onion"],
    ["raw_banana", "Banana Raw (Kaccha Kela)", "Banana Robusta"],
    ["sweet_potato", "Sweet Potato (Shakarkandi)", "Potato"],
    ["soy_sauce", "Ching's Secret Dark Soy Sauce", "Kissan Pizza Sauce"],
    ["coconut_oil", "Parachute Coconut Oil", "Fortune Sunflower Oil", "Coconut"],
    ["groundnut_oil", "Freedom Refined Groundnut Oil", "Saffola Gold Oil"],
    ["besan", "Tata Sampann Besan", "Rajdhani Rice Flour"],
    ["maida", "Aashirvaad Maida", "Rajdhani Ragi Flour"],
    ["bajra_atta", "24 Mantra Organic Bajra Atta", "Rice Flour"],
    ["jowar_atta", "Pro Nature Jowar Flour", "Besan Flour"],
    ["ragi_flour", "Aashirvaad Ragi Atta", "Rice Flour"],
    ["dalia", "Fortune Dalia", "Wheat Atta"],
    ["fenugreek_leaves", "Methi Leaves (Fenugreek)", "Coriander Leaves"],
    ["fenugreek_leaves", "Methi", "Coriander Leaves"],
    ["okra", "Lady Finger (Bhindi)", "Banana"],
    ["brinjal", "Brinjal Bharta", "Cabbage"],
    ["bottle_gourd", "Bottle Gourd (Lauki)", "Ridge Gourd"],
    ["ridge_gourd", "Turai", "Bottle Gourd"],
    ["french_beans", "Beans", "Cabbage"],
    ["corn", "Sweet Corn", "Sweet Potato"],
    ["urad_dal", "Tata Sampann Unpolished White Urad Dal", "Toor Dal"],
    ["whole_masoor", "Organic Masoor Whole", "Moong Whole"],
    ["kala_chana", "Tata Sampann Kala Chana", "Black Pepper"],
    ["lobia", "Lobia Black Eyed Beans", "French Beans"],
    ["cashew", "Whole Cashew Kernels", "Almonds"],
    ["almonds", "Happilo California Almonds", "Cashews"],
    ["raisins", "Kishmish Indian", "Almonds"],
    ["sesame", "White Til", "Chia Seeds"],
    ["saunf", "Catch Saunf", "Mustard Seeds"],
    ["ajwain", "Everest Ajwain", "Fennel"],
    ["jeera_powder", "Everest Cumin Powder", "Turmeric Powder"],
    ["coriander_powder", "MDH Dhaniya Powder", "Turmeric Powder"],
    ["amchur", "Everest Amchur Powder", "Turmeric Powder"],
    ["kashmiri_chilli", "Everest Kashmirilal Chilli Powder", "Turmeric Powder"],
    ["dry_red_chilli", "Whole Red Chilli Byadgi", "Green Chilli"],
    ["black_pepper", "Catch Black Pepper Whole", "Black Chana"],
    ["whole_spices", "Whole Spices", "Whole Moong"],
    ["fresh_cream", "Amul Cream", "Curd"],
    ["dosa_batter", "iD Idly Dosa Batter", "Vada Batter"],
    ["soya_chunks", "Nutrela Soya Chunks", "Soya Milk"],
    ["ginger_garlic_paste", "Dabur Hommade Ginger Garlic Paste", "Garlic"],
    ["noodles", "Yippee Noodles", "Pasta"],
    ["papad", "Lijjat Papad", "Sev"],
  ])("%s is %s", (id, right, ...others) => expect(pick(id, ...others, right)).toBe(right));

  it.each([
    ["tomato_ketchup", "Tomato Hybrid"],
    ["spring_onion", "Onion"],
    ["raw_banana", "Banana Robusta"],
    ["coconut_oil", "Fortune Sunflower Oil"],
    ["jowar_atta", "Rice Flour"],
    ["black_pepper", "Black Chana"],
  ])("%s is not %s", (id, wrong) => expect(pick(id, wrong)).toBeNull());

  it("does not let one word stand for a thing with two", () => {
    expect(typed("coconut milk", "Amul Taaza Toned Milk", "Coconut")).toBeNull();
    expect(typed("coconut milk", "Amul Taaza Toned Milk", "Dabur Coconut Milk")).toBe("Dabur Coconut Milk");
    expect(typed("peanut butter", "Amul Butter", "Pintola Peanut Butter")).toBe("Pintola Peanut Butter");
    expect(typed("amul peanut butter", "Amul Butter", "Pintola Peanut Butter")).toBe("Pintola Peanut Butter");
    expect(typed("24 mantra atta", "Aashirvaad Atta", "24 Mantra Organic Whole Wheat Atta")).toBe("24 Mantra Organic Whole Wheat Atta");
  });

  it("does not settle on a look-alike because the real one is sold out", () => {
    expect(pick("tomato_ketchup", p("Kissan Tomato Ketchup", { inStock: false }), "Tomato Hybrid")).toBeNull();
  });
});
