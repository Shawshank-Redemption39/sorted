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
    expect(read("2 packet maggi, amul butter")).toEqual([["Maggi", 2], ["Amul butter", 1]]);
    expect(read("7up, bread")).toEqual([["7up", 1], ["bread", 1]]);
  });
  it("takes a number for a count only before a thing it knows", () => {
    for (const name of ["24 mantra atta", "7 up", "5 star", "50 50 biscuit"]) {
      expect(typedList(name, items)).toEqual([{ item_id: null, name, amount: null, packs: 1, said: false }]);
      expect(isTypedList(typedList(name, items))).toBe(false);
    }
    expect(read("24 mantra atta 5 kg, 2 aloo")).toEqual([["24 mantra atta", { grams: 5000 }], ["potato", 2]]);
  });
  it("reads halves, however they are written", () => {
    for (const half of ["1/2 kg aloo", "½ kg aloo", "aloo 0.5 kg", "aadha kilo aloo", "aloo - 1/2kg"]) expect(read(half)).toEqual([["potato", { grams: 500 }]]);
    for (const more of ["1,5 kg aloo", "1½ kg aloo", "1 1/2 kg aloo", "dedh kilo aloo", "1,500 g aloo"]) expect(read(more)).toEqual([["potato", { grams: 1500 }]]);
    expect(read("sawa kilo pyaaz")).toEqual([["onion", { grams: 1250 }]]);
    expect(read("doodh 2,5 pyaaz")).toEqual([["milk", 2], ["onion", 5]]);
  });
  it("splits at the amounts when there are no commas", () => {
    const three = [["potato", { grams: 2000 }], ["onion", { grams: 1000 }], ["tomato", { grams: 500 }]];
    expect(read("aloo 2 kg pyaaz 1 kg tamatar 500 g")).toEqual(three);
    expect(read("2 kg aloo 1 kg pyaaz 500 g tamatar")).toEqual(three);
    expect(read("aloo-2kg pyaaz-1kg tamatar-500g")).toEqual(three);
    expect(read("anda 12 doodh 2")).toEqual([["egg", 12], ["milk", 2]]);
    expect(read("maggi 2 packet amul butter 100 g")).toEqual([["Maggi", 2], ["Amul butter", { grams: 100 }]]);
  });
  it("reads 2x, और, and its own amounts in brackets", () => {
    expect(read("2x milk और bread x3")).toEqual([["milk", 2], ["bread", 3]]);
    expect(read("2 x 500 ml milk")).toEqual([["milk", { ml: 1000 }]]);
    expect(read("• Potato (2 kg)\n• Milk")).toEqual([["potato", { grams: 2000 }], ["milk", 1]]);
  });
  it("reads a long list to the end", () => {
    expect(typedList(Array.from({ length: 50 }, (_, i) => `thing${i}x`).join(", "), items)).toHaveLength(50);
  });
  it("a plain word is a search, not a list", () => {
    expect(isTypedList(typedList("paneer", items))).toBe(false);
    expect(isTypedList(typedList("2 kg aloo", items))).toBe(true);
    expect(isTypedList(typedList("aloo, pyaaz", items))).toBe(true);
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
