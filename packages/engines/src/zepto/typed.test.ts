import { describe, expect, it } from "vitest";
import { isTypedList, itemForWord, packFor, typedList } from "./typed.ts";

const items = [
  { id: "potato", name: "Potato", names: ["aloo", "alu"] },
  { id: "onion", name: "Onion", names: ["pyaz", "pyaaz"] },
  { id: "milk", name: "Milk", names: ["doodh"] },
  { id: "egg", name: "Eggs", names: ["anda", "ande", "egg"] },
  { id: "bread", name: "Bread", names: [] },
  { id: "tomato", name: "Tomato", names: ["tamatar"] },
];
const read = (s: string) => typedList(s, items).map((t) => [t.item_id ?? t.name, t.amount ?? t.packs]);

describe("a typed list", () => {
  it("reads amounts and Hindi names", () => {
    expect(read("2 kg aloo, pyaaz, doodh, 1 dozen anda")).toEqual([["potato", { grams: 2000 }], ["onion", 1], ["milk", 1], ["egg", { count: 12 }]]);
    expect(read("aloo 500g\ndoodh 2\n- bread")).toEqual([["potato", { grams: 500 }], ["milk", 2], ["bread", 1]]);
  });
  it("reads numbers said in Hindi", () => {
    expect(read("doodh do packet, aadha kilo tamatar aur ek darjan anda")).toEqual([["milk", 2], ["tomato", { grams: 500 }], ["egg", { count: 12 }]]);
    expect(read("do pyaaz")).toEqual([["onion", 2]]);
  });
  it("takes words with no commas when each one is a thing, and forgives one slip", () => {
    expect(read("aloo pyaaz doodh")).toEqual([["potato", 1], ["onion", 1], ["milk", 1]]);
    expect(itemForWord("tamatr", items)).toBe("tomato");
    expect(itemForWord("tmato", items)).toBe("tomato");
    expect(itemForWord("maggi", items)).toBeNull();
  });
  it("keeps what it doesn't know as typed", () => {
    expect(read("2 maggi, amul butter")).toEqual([["Maggi", 2], ["Amul butter", 1]]);
    expect(read("7up, bread")).toEqual([["7up", 1], ["bread", 1]]);
  });
  it("a plain word is a search, not a list", () => {
    expect(isTypedList("paneer", typedList("paneer", items))).toBe(false);
    expect(isTypedList("2 kg aloo", typedList("2 kg aloo", items))).toBe(true);
    expect(isTypedList("aloo, pyaaz", typedList("aloo, pyaaz", items))).toBe(true);
    expect(typedList(" , ", items)).toEqual([]);
  });
});

describe("the pack for an amount", () => {
  const p = (pack: string) => ({ pack, name: "x" });
  const of = (amount: object | null, packs: string[], n = 1) => {
    const r = packFor({ amount, packs: n }, packs.map(p));
    return r && [r.p.pack, r.n];
  };
  it("takes the very pack, else as many as it needs", () => {
    expect(of({ grams: 2000 }, ["1 kg", "500 g", "2 kg"])).toEqual(["2 kg", 1]);
    expect(of({ grams: 2000 }, ["500 g", "1 kg", "5 kg"])).toEqual(["1 kg", 2]);
    expect(of({ count: 12 }, ["6 pcs", "30 pcs"])).toEqual(["6 pcs", 2]);
    expect(of({ grams: 100 }, ["250 g", "500 g"])).toEqual(["250 g", 1]);
    expect(of(null, ["500 ml", "1 L"], 2)).toEqual(["500 ml", 2]);
    expect(of({ grams: 500 }, ["1 bunch"])).toEqual(["1 bunch", 1]);
    expect(of({ grams: 500 }, [])).toBeNull();
  });
});
