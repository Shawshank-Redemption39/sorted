// Reading what Zepto really sends: a bill written in words, an order with its UPI link, a payment's state.
import { McpSession } from "./mcp.ts";
import { describe, expect, it } from "vitest";
import { readAddresses, readBillText, readCart, readPaymentStatus, readPlacedOrder, readProducts, Zepto } from "./client.ts";

describe("Zepto's answers", () => {
  it("reads the bill Zepto writes out before an order", () => {
    const bill = readBillText("Here is your order preview\nItem Total: ₹745\nDelivery Fee: FREE (was ₹35)\nPackaging Fee: ₹13\nDiscount: ₹20\n\n**Amount To Pay: ₹1,758.50**");
    expect(bill).toEqual({
      totalPaise: 175850,
      lines: [{ label: "Item total", paise: 74500 }, { label: "Delivery fee", paise: 0 }, { label: "Packaging fee", paise: 1300 }, { label: "Discount", paise: -2000 }],
      methods: [],
    });
    expect(readBillText("Your cart is empty")).toBeNull();
  });

  it("does not count a waived charge or a savings summary as money to pay", () => {
    const bill = readBillText("Item Total: ₹705\nFree delivery: ₹99\nHandling Fee: ₹10\nDiscount: ₹241\nTotal savings on this order: ₹241\n**Amount To Pay: ₹464**");
    expect(bill?.lines).toEqual([{ label: "Item total", paise: 70500 }, { label: "Free delivery", paise: 0, said: "₹99" }, { label: "Handling fee", paise: 1000 }, { label: "Discount", paise: -24100 }]);
    expect(bill?.totalPaise).toBe(46400);
  });

  it("reads what is in the Zepto cart, with or without prices", () => {
    expect(readCart({ items: [{ productVariantId: "v1", name: "Chips", quantity: 2 }, { productVariantId: "v2", storeProductId: "s2", name: "Syrup", quantity: 1, price: 38800, packSize: "623 g" }, { productVariantId: "v3", name: "Gone", quantity: 0 }] })).toEqual([
      { variantId: "v1", storeProductId: null, name: "Chips", pack: null, quantity: 2, pricePaise: null },
      { variantId: "v2", storeProductId: "s2", name: "Syrup", pack: "623 g", quantity: 1, pricePaise: 38800 },
    ]);
    expect(readCart("Your cart is empty")).toEqual([]);
  });

  it("reads the order and prefers the UPI link", () => {
    const id = "3f2b8c1e-5d44-4a6b-9c0e-1a2b3c4d5e6f";
    expect(readPlacedOrder(undefined, `Order created: ${id}. Pay here: https://pay.example/x/1 or upi://pay?pa=zepto@bank&am=758.`)).toEqual({ id, status: "PAYMENT_PENDING", totalPaise: null, payLink: "upi://pay?pa=zepto@bank&am=758" });
    expect(readPlacedOrder({ orderId: "ZO123", paymentLink: "https://pay.example/z/ZO123", status: "CREATED" }, "")).toMatchObject({ id: "ZO123", status: "CREATED", payLink: "https://pay.example/z/ZO123" });
    expect(readPlacedOrder({}, "Something went wrong")).toBeNull();
  });

  it("believes only a plain statement that a payment went through", () => {
    expect(readPaymentStatus({ paymentStatus: "SUCCESS" }, "")).toBe("SUCCESS");
    expect(readPaymentStatus(undefined, "Payment status: PENDING")).toBe("PENDING");
    expect(readPaymentStatus(undefined, "The payment has not yet been completed.")).toBe("PENDING");
    expect(readPaymentStatus(undefined, "Payment successful, your order is on its way")).toMatch(/success/i);
    expect(readPaymentStatus(undefined, "")).toBe("PENDING");
  });

  it("reads products and addresses in Zepto's own shape", () => {
    const [p] = readProducts({ products: [{ name: "Onion", price: 3900, mrp: 4500, packSize: "1 kg", productVariantId: "v1", storeProductId: "s1", availableQuantity: 0, isAd: true, imageUrl: "https://cdn.example/o.png" }] });
    expect(p).toMatchObject({ variantId: "v1", storeProductId: "s1", name: "Onion", pack: "1 kg", pricePaise: 3900, mrpPaise: 4500, inStock: false, isAd: true, image: "https://cdn.example/o.png" });
    expect(readAddresses({ addresses: [{ id: "a1", label: "Home", addressLine: "12 Lake Road", addressLocality: "Pune", postalCode: "411001" }] })).toEqual([{ id: "a1", label: "Home", line: "12 Lake Road, Pune, 411001" }]);
  });

  it("finds every photo, the words of the product page and the rating, wherever Zepto puts them", () => {
    const [p] = readProducts({
      products: [
        {
          productVariantId: "v9",
          name: "Chicken Boneless",
          price: 25900,
          packSize: "450 g",
          images: [{ path: "cms/product_variant/a.jpeg" }, "https://cdn.zeptonow.com/production/cms/b.jpeg"],
          description: "<p>Fresh, antibiotic free.</p>",
          shelfLife: "2 days",
          attributes: [{ name: "Country of origin", value: "India" }],
          rating: 4.3,
          ratingCount: 1520,
          status: "ACTIVE",
        },
      ],
    });
    expect(p).toMatchObject({
      image: "https://cdn.zeptonow.com/production/cms/product_variant/a.jpeg",
      images: ["https://cdn.zeptonow.com/production/cms/product_variant/a.jpeg", "https://cdn.zeptonow.com/production/cms/b.jpeg"],
      rating: 4.3,
      ratingCount: 1520,
    });
    expect(p!.info).toEqual([
      { label: "Description", text: "Fresh, antibiotic free." },
      { label: "Shelf life", text: "2 days" },
      { label: "Country of origin", text: "India" },
    ]);
    const [q] = readProducts({ items: [{ productVariantId: "v1", name: "Onion", price: 3900, imageUrl: "//cdn.example/o.png" }] });
    expect(q).toMatchObject({ image: "https://cdn.example/o.png" });
    expect(q).not.toHaveProperty("info");
  });
});

describe("Zepto's conversation", () => {
  // A stand-in that counts what it is asked, and forgets a conversation when told to.
  const standIn = () => {
    const said: string[] = [];
    let n = 0;
    let open = "";
    const f = (async (_url: unknown, init: RequestInit) => {
      await new Promise((r) => setTimeout(r, 2));
      const m = JSON.parse(String(init.body));
      const j = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
      said.push(m.params?.name ?? m.method);
      if (m.method === "initialize") return j({ jsonrpc: "2.0", id: m.id, result: {} }, 200, { "mcp-session-id": (open = `s-${++n}`) });
      if (new Headers(init.headers).get("mcp-session-id") !== open) return j({}, 404);
      return j({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: JSON.stringify({ items: [{ productVariantId: "v1", name: "Paneer", price: 9500 }] }) }] } });
    }) as unknown as typeof fetch;
    return { said, f, drop: () => (open = "gone") };
  };

  it("says hello and picks the address once when several searches arrive together", async () => {
    const z = standIn();
    const zepto = new Zepto(new McpSession("https://z.test/mcp", "t", z.f), "device", "addr");
    const got = await Promise.all(["paneer", "milk", "atta"].map((q) => zepto.search(q)));
    expect(got.every((l) => l[0]?.name === "Paneer")).toBe(true);
    expect(z.said.filter((s) => s === "initialize")).toHaveLength(1);
    expect(z.said.filter((s) => s === "select_saved_address")).toHaveLength(1);
  });

  it("starts over once, together, when Zepto has dropped the conversation", async () => {
    const z = standIn();
    const zepto = new Zepto(new McpSession("https://z.test/mcp", "t", z.f), "device", "addr");
    await zepto.search("paneer");
    z.drop();
    const got = await Promise.all(["paneer", "milk", "atta"].map((q) => zepto.search(q)));
    expect(got.every((l) => l[0]?.name === "Paneer")).toBe(true);
    expect(z.said.filter((s) => s === "initialize")).toHaveLength(2);
  });
});
