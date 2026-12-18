// Reading what Zepto really sends: a bill written in words, an order with its UPI link, a payment's state.
import { describe, expect, it } from "vitest";
import { readAddresses, readBillText, readPaymentStatus, readPlacedOrder, readProducts } from "./client.ts";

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
});
