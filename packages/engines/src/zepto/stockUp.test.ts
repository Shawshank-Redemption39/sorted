import { describe, expect, it } from "vitest";
import type { ListRow } from "../../../shared/src/index.ts";
import type { KitchenEvent, KitchenFacts, KitchenItem } from "../kitchen/stock.ts";
import { alsoStock, moreAWeek, cartPackGrams, stockLine } from "./stockUp.ts";

const NOW = new Date("2026-12-26T10:00:00Z");
const item = (id: string, name: string, extra: Partial<KitchenItem> = {}): KitchenItem => ({ id, name, shelf: "vegetables", daily_g: null, buy_g: 1000, keeps_days: null, everyday: false, track: "amount", ...extra });
const ITEMS = [
  item("egg", "Eggs", { buy_g: 300, keeps_days: 14 }),
  item("onion", "Onion", { keeps_days: 30 }),
  item("milk", "Milk", { keeps_days: 2, daily_g: 200 }),
  item("chicken", "Chicken", { buy_g: 500, keeps_days: 2, track: "yesno" }),
  item("atta", "Atta", { buy_g: 5000 }),
  item("coffee", "Coffee", { shelf: "packaged", buy_g: 100, daily_g: 2, track: "yesno" }),
  item("salt", "Salt", { everyday: true, track: "no" }),
];
let n = 0;
const ev = (id: string, daysAgo: number, amount_g: number | null, what: KitchenEvent["what"] = "bought"): KitchenEvent => ({ id: ++n, item_id: id, name: id, what, amount_g, how: "zepto", by: null, detail: null, at: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString() });
const kitchen = (events: KitchenEvent[], eaters = 3): KitchenFacts => ({ eaters, events, items: ITEMS, needs: [] });
const line = (item_id: string | null, pack: string | null, quantity = 1, product_name = item_id ?? "thing") => ({ item_id, wanted: item_id ?? "thing", product_name, pack, quantity });
const more = (k: KitchenFacts, ...lines: ReturnType<typeof line>[]) => [...moreAWeek(k, lines, NOW).keys()];
const row = (item_id: string, extra: Partial<ListRow> = {}) => ({ id: "r", item_id, name: item_id, bought_at: null, ...extra }) as ListRow;
/** Six eggs every three days, finished now, for a month. */
const eggs = [30, 27, 24, 21, 18, 15, 12, 9, 6, 3].map((d) => ev("egg", d, 300)).concat(ev("egg", 0, null, "out"));

describe("needs more than this in a week", () => {
  it("a home that finishes six eggs in three days needs more than one pack, and not more than three", () => {
    expect(moreAWeek(kitchen(eggs), [line("egg", "6 pcs")], NOW).get("egg")).toEqual({ seen: true, freeze: false });
    expect(more(kitchen(eggs), line("egg", "6 pcs", 3))).toEqual([]);
    expect(more(kitchen(eggs), line("egg", "6 pcs"), line("egg", "12 pcs"))).toEqual([]); // both packs count
  });

  it("where one pack lasts the week, nothing is said", () => {
    const k = kitchen([28, 21, 14, 7].map((d) => ev("onion", d, 1000)).concat(ev("onion", 0, null, "out")));
    expect(more(k, line("onion", "1 kg"))).toEqual([]);
    expect(more(k, line("onion", "500 g"))).toEqual(["onion"]);
  });

  it("what is still at home counts", () => {
    expect(more(kitchen([...eggs, ev("egg", 0, 1500)]), line("egg", "6 pcs"))).toEqual([]);
  });

  it("a new home goes by how many people it has, and is told so", () => {
    const m = moreAWeek(kitchen([]), [line("egg", "6 pcs"), line("onion", "1 kg")], NOW);
    expect(m.get("egg")).toEqual({ seen: false, freeze: false });
    expect(m.has("onion")).toBe(false); // 750 g for three
    expect(more(kitchen([], 5), line("onion", "1 kg"))).toEqual(["onion"]);
    expect(more(kitchen([], 1), line("egg", "6 pcs"))).toEqual([]);
  });

  it("after a month, a food without a pace of its own stays quiet", () => {
    expect(more(kitchen([ev("onion", 40, 1000), ev("egg", 10, 300)]), line("egg", "6 pcs"))).toEqual([]);
  });

  it("never for what spoils in days, everyday things, or a pack it can't read", () => {
    const often = (id: string, g: number) => [12, 9, 6, 3].map((d) => ev(id, d, g));
    expect(more(kitchen([...often("milk", 1000), ...often("salt", 1000)]), line("milk", "500 ml"), line("salt", "1 kg"))).toEqual([]);
    expect(more(kitchen([]), line("egg", null), line(null, "500 g"))).toEqual([]);
  });

  it("chicken can wait only in the freezer, and the line says so", () => {
    const m = moreAWeek(kitchen([]), [line("chicken", "450 g")], NOW).get("chicken")!;
    expect(m.freeze).toBe(true);
    expect(stockLine(m, 3)).toBe("3 people often need more than this in a week. Add more and freeze it for later.");
    expect(stockLine({ seen: true, freeze: false }, 3)).toBe("You usually need more than this in a week. Add more to stock up for later.");
  });

  it("reads eggs by the piece", () => {
    expect(cartPackGrams(line("egg", "6 pcs"))).toBe(300);
    expect(cartPackGrams(line("lemon", "4 pcs"))).toBeNull();
  });
});

describe("stock up on these too", () => {
  const ids = (k: KitchenFacts, home: Parameters<typeof alsoStock>[1] = { diet: "nonveg" }, list: ListRow[] = [], skip: string[] = []) => alsoStock(k, home, list, new Set(skip), NOW).map((x) => x.item_id);

  it("a new home: what most homes use, without what it has in the cart or doesn't eat", () => {
    expect(ids(kitchen([]), { diet: "nonveg" }, [], ["egg", "onion", "tomato"])).toEqual(["chicken", "potato", "toor_dal"]);
    expect(ids(kitchen([]), { diet: "jain" })).toEqual(["toor_dal", "tomato"]);
    expect(ids(kitchen([]), { diet: "veg", no_onion_garlic: true })).toEqual(["potato", "toor_dal", "tomato"]);
  });

  it("a home we know: only what it buys again and again, and has run out of", () => {
    const atta = [40, 25, 10].map((d) => ev("atta", d, 5000)); // the last bag is still nearly full
    expect(ids(kitchen([...eggs, ...atta, ev("onion", 35, 1000)]))).toEqual(["egg"]);
  });

  it("coffee at breakfast counts from the first time, for a home of any age; its milk spoils, so it never does", () => {
    const need = (item_id: string, grams: number) => ({ date: "2026-12-27", meal: "breakfast" as const, item_id, name: item_id, grams });
    const planned = (events: KitchenEvent[]): KitchenFacts => ({ ...kitchen(events), needs: [need("coffee", 6), need("milk", 375)] });
    expect(ids(planned([]))[0]).toBe("coffee");
    expect(ids(planned([]))).not.toContain("milk");
    expect(ids(planned(eggs))).toEqual(["egg", "coffee"]);
    expect(ids(kitchen([...eggs, ev("coffee", 2, 6, "used")]))).toEqual(["egg", "coffee"]);
    expect(ids(kitchen([...eggs, ev("coffee", 20, 6, "used")]))).toEqual(["egg"]); // not lately
    expect(ids(planned([...eggs, ev("coffee", 1, 100)]))).toEqual(["egg"]); // a new jar is at home
    expect(more(planned([]), line("coffee", "100 g"))).toEqual([]); // a jar lasts three people two weeks
  });

  it("nothing on the list, waiting for a yes, or just taken out", () => {
    expect(ids(kitchen([]), { diet: "veg" }, [row("onion", { waiting: true }), row("potato")], ["tomato"])).toEqual(["toor_dal"]);
  });
});
