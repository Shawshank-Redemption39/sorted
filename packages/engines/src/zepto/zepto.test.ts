import { describe, expect, it } from "vitest";
import { cartKey, fillDue, fillNotice, paiseText, parsePack, pickProduct, quoteGood, rankProducts, ratingScore, ratingText, readOrderStatus, reminderDue, shortForTomorrow, zeptoQuery, type ZeptoProduct } from "./zepto.ts";
import { addDays, ist } from "../days/days.ts";

const p = (variantId: string, name: string, pack: string, pricePaise: number, more: Partial<ZeptoProduct> = {}): ZeptoProduct => ({
  variantId, storeProductId: `sp-${variantId}`, name, brand: null, pack, pricePaise, mrpPaise: null, inStock: true, image: null, ...more,
});

describe("reading a pack", () => {
  it("reads weights, volumes, multipacks and counts", () => {
    expect(parsePack("500 g")).toEqual({ grams: 500 });
    expect(parsePack("1 kg")).toEqual({ grams: 1000 });
    expect(parsePack("1.5 L")).toEqual({ ml: 1500 });
    expect(parsePack("2 x 200 ml")).toEqual({ ml: 400 });
    expect(parsePack("1 pack (6 pcs)")).toEqual({ count: 6 });
    expect(parsePack("big")).toBeNull();
  });
});

describe("choosing what to put in the cart", () => {
  const onion = { item_id: "onion", name: "Onion", price_per: "kg" };
  const shelf = [
    p("powder", "Onion Powder", "50 g", 9900),
    p("5kg", "Onion Value Pack", "5 kg", 17500),
    p("500", "Onion", "500 g", 2200),
    p("1kg", "Onion", "1 kg", 3900),
  ];

  it("takes the usual pack, not the cheapest, and never a look-alike", () => {
    expect(pickProduct(onion, shelf)!.variantId).toBe("1kg");
    const ranked = rankProducts(onion, shelf);
    expect(ranked.map((r) => r.variantId)).toEqual(["1kg", "5kg", "500", "powder"]);
    expect(ranked[3]).toMatchObject({ fits: false, why: "Looks like powder" });
  });

  it("reads a name with an apostrophe, and for a typed thing takes the cheapest pack", () => {
    const list = [p("big", "Hershey's Chocolate Syrup", "1.3 kg", 39900), p("small", "Hershey's Chocolate Syrup", "200 g", 11500), p("mid", "Hershey's Chocolate Syrup", "623 g", 24000)];
    for (const name of ["hersheys", "Hershey's", "hershey"]) {
      const ranked = rankProducts({ item_id: null, name }, list);
      expect(ranked.map((r) => [r.variantId, r.fits])).toEqual([["small", true], ["mid", true], ["big", true]]);
    }
  });

  it("puts what this home bought before first", () => {
    const paneer = { item_id: "paneer", name: "Paneer" };
    const list = [p("amul", "Amul Fresh Paneer", "200 g", 9500), p("mm", "Milky Mist Paneer", "200 g", 9900), p("tikka", "Paneer Tikka Masala", "300 g", 14000)];
    expect(pickProduct(paneer, list)!.variantId).toBe("amul");
    expect(pickProduct(paneer, list, new Set(["mm"]))).toMatchObject({ variantId: "mm", why: "Bought before" });
  });

  it("lets stars decide only between packs that are nearly the same buy", () => {
    const paneer = { item_id: "paneer", name: "Paneer" };
    const list = [
      p("amul", "Amul Fresh Paneer", "200 g", 9500, { rating: 4.1, ratingCount: 5000 }),
      p("mm", "Milky Mist Paneer", "200 g", 9900, { rating: 4.6, ratingCount: 2100 }),
      p("few", "Farm Paneer", "200 g", 9000, { rating: 5, ratingCount: 3 }), // three people is not enough to beat 2,100
    ];
    expect(pickProduct(paneer, list)).toMatchObject({ variantId: "mm", why: "Top rated" });
    expect(rankProducts(paneer, list).map((r) => r.variantId)).toEqual(["mm", "few", "amul"]);
    expect(pickProduct(paneer, list, new Set(["amul"]))).toMatchObject({ variantId: "amul", why: "Bought before" });
    // No stars from Zepto: nothing changes, the usual pack at the best price.
    expect(pickProduct(paneer, list.map((x) => ({ ...x, rating: null, ratingCount: null })))).toMatchObject({ variantId: "few", why: "Usual pack" });
    // Poor stars lose to a pack nobody has rated, and are never called top rated.
    const poor = p("poor", "Sad Paneer", "200 g", 8500, { rating: 2.5, ratingCount: 400 });
    expect(pickProduct(paneer, [poor, p("new", "New Paneer", "200 g", 9000)])!.variantId).toBe("new");
    expect(pickProduct(paneer, [poor])!.why).toBe("Usual pack");
    // A hair's difference in stars is no difference: the cheaper one.
    expect(pickProduct(paneer, [p("a", "A Paneer", "200 g", 9900, { rating: 4.42, ratingCount: 9000 }), p("b", "B Paneer", "200 g", 9500, { rating: 4.4, ratingCount: 9000 })])!.variantId).toBe("b");
  });

  it("never buys a dearer or a bigger pack for its stars", () => {
    const star = (rating: number) => ({ rating, ratingCount: 5000 });
    expect(pickProduct({ item_id: "ghee", name: "Ghee" }, [p("dear", "A2 Desi Ghee", "500 ml", 149900, star(4.6)), p("plain", "Amul Pure Ghee", "500 ml", 32000, star(4.5))])!.variantId).toBe("plain");
    expect(pickProduct({ item_id: "milk", name: "Milk" }, [p("four", "Amul Taaza Toned Milk", "4 x 1 L", 24000, star(4.8)), p("one", "Nandini Toned Milk", "1 L", 5600, star(4.3))])!.variantId).toBe("one");
    expect(pickProduct({ item_id: "sugar", name: "Sugar" }, [p("four", "Madhur Pure Sugar", "4 kg", 22000, star(4.8)), p("one", "Trust Classic Sugar", "1 kg", 5500, star(4.2))])!.variantId).toBe("one");
  });

  it("says top rated only when nothing else that fits is rated higher", () => {
    const onion = { item_id: "onion", name: "Onion" };
    const kilo = (rating: number, ratingCount: number) => p("kg", "Onion", "1 kg", 3900, { rating, ratingCount });
    expect(pickProduct(onion, [kilo(4.2, 1500), p("half", "Onion", "500 g", 2200, { rating: 4.4, ratingCount: 900 })])).toMatchObject({ variantId: "kg", why: "Usual pack" });
    expect(pickProduct(onion, [kilo(4.2, 1500), p("half", "Onion", "500 g", 2200, { rating: 4.4, ratingCount: 900, inStock: false })])!.why).toBe("Top rated");
    expect(pickProduct(onion, [kilo(4.9, 19)])!.why).toBe("Usual pack"); // too few people
    expect(pickProduct(onion, [kilo(3.9, 5000)])!.why).toBe("Usual pack"); // not good enough
    expect(pickProduct(onion, [kilo(4.8, 0)])!.why).toBe("Usual pack"); // rated by nobody
  });

  it("weighs stars by how many people rated, and writes them for people", () => {
    expect(ratingScore({ rating: 4.6, ratingCount: 2100 })!).toBeGreaterThan(ratingScore({ rating: 5, ratingCount: 3 })!);
    expect(ratingScore({ rating: null })).toBeNull();
    expect(ratingScore({ rating: 4.5, ratingCount: 0 })).toBeNull();
    const text = (rating: number, ratingCount: number | null) => ratingText({ rating, ratingCount });
    expect(text(4.4, 2100)).toBe("4.4★ from 2.1k ratings");
    expect(text(4, 1)).toBe("4.0★ from 1 rating");
    expect(text(4.5, 9_990)).toBe("4.5★ from 10k ratings");
    expect(text(4.5, 22_000)).toBe("4.5★ from 22k ratings");
    expect(text(4.5, 99_999)).toBe("4.5★ from 1 lakh ratings");
    expect(text(4.5, 1_000_000)).toBe("4.5★ from 10 lakh ratings");
    expect(text(4.5, null)).toBe("4.5★");
    expect(text(4.5, 0)).toBeNull();
  });

  it("skips what is out of stock, and picks nothing rather than the wrong thing", () => {
    const tomato = { item_id: "tomato", name: "Tomato" };
    const list = [p("t500", "Tomato Local", "500 g", 2100, { inStock: false }), p("t1", "Tomato Hybrid", "1 kg", 4400), p("k", "Kissan Tomato Ketchup", "450 g", 9000)];
    expect(pickProduct(tomato, list)!.variantId).toBe("t1");
    expect(pickProduct(tomato, [list[0]!, list[2]!])).toBeNull();
    expect(rankProducts(tomato, list).length).toBe(3); // the family still sees Zepto's whole list
  });

  it("an item that is itself a powder or a masala is allowed to be one", () => {
    const haldi = { item_id: "turmeric_powder", name: "Turmeric powder", price_per: "100 g" };
    expect(pickProduct(haldi, [p("h", "Everest Turmeric Powder", "100 g", 4200)])!.variantId).toBe("h");
  });

  it("searches with the tuned words, or the plain name", () => {
    expect(zeptoQuery({ item_id: "poha", name: "Poha" })).toBe("poha thick");
    expect(zeptoQuery({ item_id: null, name: "Kasuri Methi (for paneer)" })).toBe("kasuri methi");
  });
});

describe("when", () => {
  it("fills from 7 pm India time", () => {
    expect(fillDue(new Date("2026-12-18T13:29:00Z"))).toBe(false); // 6:59 pm
    expect(fillDue(new Date("2026-12-18T13:30:00Z"))).toBe(true); // 7:00 pm
  });

  it("takes only what tomorrow needs", () => {
    const now = new Date("2026-12-18T13:30:00Z");
    const today = ist(now).date;
    const row = (id: string, for_date: string | null, bought_at: string | null = null) => ({ id, item_id: null, name: id, for_date, bought_at });
    const list = [row("no-day", null), row("tomorrow", addDays(today, 1)), row("later", addDays(today, 3)), row("bought", null, now.toISOString())];
    expect(shortForTomorrow(list, now).map((r) => r.id)).toEqual(["no-day", "tomorrow"]);
  });

  it("reminds only in the hour before the cook comes", () => {
    expect(reminderDue(new Date("2026-12-19T03:59:00Z"), "10:30")).toBe(false); // 9:29 am
    expect(reminderDue(new Date("2026-12-19T04:10:00Z"), "10:30")).toBe(true); // 9:40 am
    expect(reminderDue(new Date("2026-12-19T05:01:00Z"), "10:30")).toBe(false); // 10:31 am
  });

  it("a bill is good for 10 minutes and only for the cart it was made for", () => {
    const lines = [{ variantId: "a", quantity: 1, pricePaise: 100 }, { variantId: "b", quantity: 2, pricePaise: 50 }];
    const at = "2026-12-18T13:30:00Z";
    const q = { cart_key: cartKey(lines), total_paise: 230, at };
    expect(quoteGood(q, lines, new Date("2026-12-18T13:39:59Z"))).toBe(true);
    expect(quoteGood(q, lines, new Date("2026-12-18T13:40:00Z"))).toBe(false);
    expect(quoteGood(q, [{ ...lines[0]!, quantity: 2 }, lines[1]!], new Date("2026-12-18T13:31:00Z"))).toBe(false);
    expect(quoteGood(null, lines, new Date(at))).toBe(false);
  });
});

describe("words", () => {
  it("tells the home what was added and what it couldn't find", () => {
    const n = fillNotice(5, 41000, ["Hing (for dal)"]);
    expect(n.title).toBe("Tomorrow is ready to stock: 5 items in your Zepto cart, about ₹410");
    expect(n.body).toContain("Nothing is ordered until someone taps Pay.");
    expect(n.body).toContain("Couldn't find on Zepto: Hing.");
    expect(paiseText(123450)).toBe("₹1,234.50");
  });

  it("reads Zepto's word for an order", () => {
    expect(readOrderStatus("PAYMENT_PENDING")).toBe("awaiting_payment");
    expect(readOrderStatus("INITIATED")).toBe("awaiting_payment");
    expect(readOrderStatus("CONFIRMED")).toBe("paid");
    expect(readOrderStatus("DELIVERED")).toBe("paid");
    expect(readOrderStatus("PAYMENT_FAILED")).toBe("failed");
    expect(readOrderStatus("CANCELLED")).toBe("failed");
    expect(readOrderStatus(null)).toBe("awaiting_payment");
  });
});
