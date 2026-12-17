// The rule reader on the real catalog: the short notes cooks actually send.
import { describe, expect, it } from "vitest";
import { readNote } from "../../packages/engines/src/voice/ruleReader.ts";
import { loadCatalog } from "../../scripts/catalog.ts";

const { catalog } = loadCatalog();
const items = catalog.items.map((i) => ({ id: i.id, name: i.name, names: i.names }));
const read = (t: string) => readNote(t, items, ["mehta", "ghar"]);
const pairs = (t: string) => read(t).changes.map((c) => `${c.item_id}:${c.action}${c.amount ? `:${c.amount}` : ""}`);

describe("reading cook notes with rules only", () => {
  const cases: [string, string[]][] = [
    ["tamatar khatam, atta kam", ["tomato:out", "atta:running_out"]],
    ["Tamaatar khatam ho gaya", ["tomato:out"]],
    ["टमाटर ख़त्म, आटा कम", ["tomato:out", "atta:running_out"]],
    ["2 kilo aloo aa gaya", ["potato:bought:2"]],
    ["doodh aa gaya", ["milk:bought"]],
    ["pyaaz aur tamatar khatam", ["onion:out", "tomato:out"]],
    ["Mehta ghar mein dhaniya khatam", ["coriander_leaves:out"]],
    ["jeera thoda bacha hai", ["jeera:running_out"]],
    ["chawal bahut hai", ["rice:plenty"]],
    ["paneer kharab ho gaya", ["paneer:spoiled"]],
    ["hari mirch nahi hai", ["green_chilli:out"]],
    ["ek dozen ande aa gaye", ["egg:bought:12"]],
  ];
  for (const [note, expected] of cases) {
    it(note, () => expect(pairs(note)).toEqual(expected));
  }

  it("leaves a note it cannot place for the AI", () => {
    const r = read("aaj dal mein namak zyada ho gaya tha, kal se dhyan rakhungi");
    expect(r.leftover_words).toBe(true);
  });

  it("does not take house words as leftovers", () => {
    expect(read("Mehta ghar mein tamatar khatam").leftover_words).toBe(false);
  });

  it("knows when an item was named without an action", () => {
    expect(read("tamatar").unclear_items).toEqual(["tomato"]);
  });
});
