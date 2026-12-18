// A stand-in for Zepto's sign-in and connection, for tests. It speaks the same protocol
// (OAuth with PKCE, then MCP over HTTP) and keeps a cart, so the whole flow runs without Zepto.
// The answers are shaped the way a shop's API usually is (nested, prices in paise), on purpose:
// Sorted reads fields by name wherever they sit.
import { createHash } from "node:crypto";

export interface FakeProduct {
  id: string; // variant id
  sp: string; // store product id
  name: string;
  brand?: string;
  pack: string;
  price: number; // paise
  oos?: boolean;
}

export const SHELF: FakeProduct[] = [
  { id: "v-onion-1kg", sp: "sp-1", name: "Onion", pack: "1 kg", price: 3900 },
  { id: "v-onion-500", sp: "sp-2", name: "Onion", pack: "500 g", price: 2200 },
  { id: "v-onion-powder", sp: "sp-3", name: "Onion Powder", brand: "Keya", pack: "50 g", price: 9900 },
  { id: "v-onion-5kg", sp: "sp-4", name: "Onion Value Pack", pack: "5 kg", price: 17500 },
  { id: "v-paneer-amul", sp: "sp-5", name: "Amul Fresh Paneer", brand: "Amul", pack: "200 g", price: 9500 },
  { id: "v-paneer-mm", sp: "sp-6", name: "Milky Mist Paneer", brand: "Milky Mist", pack: "200 g", price: 9900 },
  { id: "v-paneer-tikka", sp: "sp-7", name: "Paneer Tikka Masala Ready To Eat", brand: "MTR", pack: "300 g", price: 14000 },
  { id: "v-tomato-500", sp: "sp-8", name: "Tomato Local", pack: "500 g", price: 2100, oos: true },
  { id: "v-tomato-1kg", sp: "sp-9", name: "Tomato Hybrid", pack: "1 kg", price: 4400 },
  { id: "v-ketchup", sp: "sp-10", name: "Kissan Tomato Ketchup", brand: "Kissan", pack: "450 g", price: 9000 },
];

export class FakeZepto {
  cart = new Map<string, number>([["v-own-chips", 2]]); // something the person put in the Zepto app themselves
  orders: { orderCode: string; status: string; totalAmountInPaise: number; items: { variantId: string }[] }[] = [];
  selected: string | null = null;
  tokens = new Set<string>();
  refreshTokens = new Set<string>();
  codes = new Map<string, { challenge: string; redirect: string; client: string }>();
  clients = new Map<string, string[]>();
  allowed = [/^http:\/\/localhost(\/callback)?$/, /^https:\/\/sorted\.example\//];
  calls: string[] = [];
  deliveryFee = 3000;
  tokenLife = 3600;
  private n = 0;

  /** What the person does on Zepto's page: phone, OTP, and back to the app with a code. */
  signIn(authorizeUrl: string): string {
    const u = new URL(authorizeUrl);
    const client = u.searchParams.get("client_id")!;
    const redirect = u.searchParams.get("redirect_uri")!;
    if (!this.clients.get(client)?.includes(redirect)) throw new Error("invalid_client");
    const code = `code-${++this.n}`;
    this.codes.set(code, { challenge: u.searchParams.get("code_challenge")!, redirect, client });
    return `${redirect}?code=${code}&state=${u.searchParams.get("state")}`;
  }

  private total() {
    let items = 0;
    for (const [id, q] of this.cart) items += (SHELF.find((p) => p.id === id)?.price ?? 2000) * q;
    return { items, total: items + this.deliveryFee };
  }

  private product(p: FakeProduct, quantity?: number) {
    return {
      storeProductId: p.sp,
      discountedSellingPrice: p.price,
      outOfStock: Boolean(p.oos),
      product: { name: p.name, brand: p.brand ?? null },
      productVariant: { id: p.id, formattedPacksize: p.pack, mrp: p.price + 500, images: [{ path: `https://cdn.example/${p.id}.png` }] },
      ...(quantity != null ? { quantity } : {}),
    };
  }

  private tool(name: string, a: Record<string, any>): unknown {
    this.calls.push(name);
    switch (name) {
      case "list_saved_addresses":
        return { addresses: [{ addressId: "addr-home", label: "Home", address: "12 Lake Road", city: "Pune" }, { addressId: "addr-office", label: "Office", address: "4 MG Road", city: "Pune" }] };
      case "select_saved_address":
        if (!["addr-home", "addr-office"].includes(a.addressId)) throw new Error("Unknown address");
        this.selected = a.addressId;
        return { success: true, store: { id: "store-9" } };
      case "search_products": {
        if (!this.selected) throw new Error("Store not selected");
        const q = String(a.query).toLowerCase().split(/\s+/);
        return { results: SHELF.filter((p) => q.some((w) => p.name.toLowerCase().includes(w))).map((p) => this.product(p)) };
      }
      case "update_cart": {
        if (!this.selected) throw new Error("Store not selected");
        if (typeof a.quantity !== "number" || !a.deviceId || !a.storeProductId || typeof a.priceInPaise !== "number") throw new Error("Bad input");
        if (a.quantity <= 0) this.cart.delete(a.variantId);
        else this.cart.set(a.variantId, a.quantity);
        return { cart: { items: [...this.cart].flatMap(([id, q]) => (SHELF.find((p) => p.id === id) ? [this.product(SHELF.find((p) => p.id === id)!, q)] : [])), itemTotalInPaise: this.total().items } };
      }
      case "get_payment_methods":
        return { bill: { itemTotalInPaise: this.total().items, deliveryFeeInPaise: this.deliveryFee, totalAmountInPaise: this.total().total }, paymentMethods: [{ method: "COD" }, { method: "UPI_LINK" }, { method: "UPI_RESERVE_PAY" }] };
      case "create_order": {
        if (a.confirm !== true) return { preview: true, totalAmountInPaise: this.total().total };
        if (a.paymentMethod !== "UPI_LINK") throw new Error(`Sorted must pay by UPI link, got ${a.paymentMethod}`);
        const o = { orderCode: `ZO${++this.n}`, status: "PAYMENT_PENDING", totalAmountInPaise: this.total().total, items: [...this.cart.keys()].map((variantId) => ({ variantId })) };
        this.orders.unshift(o);
        this.cart.clear();
        return { order: { ...o, payment: { paymentLink: `https://pay.example/z/${o.orderCode}` } } };
      }
      case "list_order_history":
        return { orders: this.orders };
      case "get_past_order_items":
        return { items: [this.product(SHELF.find((p) => p.id === "v-paneer-mm")!)] };
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  }

  private static TOOLS = [
    ["list_order_history", []], ["get_past_order_items", []], ["list_saved_addresses", []], ["select_saved_address", ["addressId"]],
    ["search_products", ["query"]], ["update_cart", ["variantId", "storeProductId", "quantity", "priceInPaise", "deviceId"]],
    ["get_payment_methods", []], ["create_order", ["paymentMethod", "addressId", "confirm"]],
  ] as const;

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const j = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return j({ authorization_servers: ["https://auth.zepto.test"] });
    if (url.pathname === "/.well-known/oauth-authorization-server") return j({ authorization_endpoint: "https://auth.zepto.test/authorize", token_endpoint: "https://auth.zepto.test/token", registration_endpoint: "https://auth.zepto.test/register" });
    if (url.pathname === "/register") {
      const b = JSON.parse(String(init!.body));
      if (!b.redirect_uris.every((r: string) => this.allowed.some((a) => a.test(r)))) return j({ error: "invalid_redirect_uri", message: "One or more redirect URIs are not from allowed domains" }, 400);
      const id = `client-${++this.n}`;
      this.clients.set(id, b.redirect_uris);
      return j({ client_id: id }, 201);
    }
    if (url.pathname === "/token") {
      const p = new URLSearchParams(String(init!.body));
      if (p.get("grant_type") === "authorization_code") {
        const c = this.codes.get(p.get("code")!);
        this.codes.delete(p.get("code")!);
        const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
        if (!c || c.challenge !== challenge || c.redirect !== p.get("redirect_uri") || c.client !== p.get("client_id")) return j({ error: "invalid_grant" }, 400);
      } else if (!this.refreshTokens.delete(p.get("refresh_token")!)) return j({ error: "invalid_grant" }, 400);
      const access = `at-${++this.n}`;
      const refresh = `rt-${this.n}`;
      this.tokens.add(access);
      this.refreshTokens.add(refresh);
      return j({ access_token: access, refresh_token: refresh, expires_in: this.tokenLife, token_type: "Bearer" });
    }
    if (url.pathname === "/mcp") {
      const auth = new Headers(init!.headers).get("authorization") ?? "";
      if (!this.tokens.has(auth.replace("Bearer ", ""))) return j({ error: "unauthorized" }, 401);
      const m = JSON.parse(String(init!.body));
      if (m.method === "initialize") {
        this.selected = null; // a new session starts with no store chosen
        return j({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "zepto" } } }, 200, { "mcp-session-id": `s-${++this.n}` });
      }
      if (m.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (m.method === "tools/list")
        return j({ jsonrpc: "2.0", id: m.id, result: { tools: FakeZepto.TOOLS.map(([name, props]) => ({ name, inputSchema: { type: "object", properties: Object.fromEntries(props.map((p) => [p, p === "paymentMethod" ? { type: "string", enum: ["COD", "UPI_LINK", "UPI_RESERVE_PAY", "CARD"] } : {}])) } })) } });
      if (m.method === "tools/call") {
        let result: unknown;
        try {
          result = { content: [{ type: "text", text: JSON.stringify(this.tool(m.params.name, m.params.arguments ?? {})) }] };
        } catch (e) {
          result = { isError: true, content: [{ type: "text", text: (e as Error).message }] };
        }
        // Some answers come as a short event stream, the way the real protocol allows.
        if (m.params.name === "search_products")
          return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return j({ jsonrpc: "2.0", id: m.id, result });
      }
    }
    return j({ error: "not_found" }, 404);
  };
}
