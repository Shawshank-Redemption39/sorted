// A stand-in for Zepto's sign-in and connection, for tests. It speaks the same protocol
// (OAuth with PKCE, then MCP over HTTP) and keeps a cart, so the whole flow runs without Zepto.
// The tools, what they take and what they answer are the ones Zepto's connection really uses:
// permissions asked for at sign-in, five searches at a time, a cart changed line by line, and a
// bill that comes back written out in words.
import { createHash, randomUUID } from "node:crypto";

const NEEDS = ["tools:read", "tools:write", "dev.ucp.shopping.catalog.search:read", "dev.ucp.common.location.lookup:read", "dev.ucp.shopping.cart:manage", "dev.ucp.shopping.checkout:manage", "dev.ucp.shopping.order:manage"];
const allowedTo = (scope: unknown) => typeof scope === "string" && NEEDS.every((n) => scope.split(" ").includes(n));
const rs = (paise: number) => `₹${paise % 100 ? (paise / 100).toFixed(2) : paise / 100}`;

export interface FakeProduct {
  id: string; // variant id
  sp: string; // store product id
  name: string;
  brand?: string;
  pack: string;
  price: number; // paise
  oos?: boolean;
  ad?: boolean; // a paid placement
  aisle?: string; // what a broad search like "vegetables" finds it under
  about?: string; // the words on Zepto's product page, when it sends them
  life?: string; // shelf life
  stars?: [number, number]; // Zepto's rating, and how many people rated it
}

export const SHELF: FakeProduct[] = [
  { id: "v-onion-ad", sp: "sp-0", name: "Onion Farm Select", pack: "1 kg", price: 3500, ad: true, aisle: "vegetables" },
  { id: "v-onion-1kg", sp: "sp-1", name: "Onion", pack: "1 kg", price: 3900, aisle: "vegetables", stars: [4.2, 1500] },
  { id: "v-onion-500", sp: "sp-2", name: "Onion", pack: "500 g", price: 2200, stars: [4.4, 900] },
  { id: "v-onion-powder", sp: "sp-3", name: "Onion Powder", brand: "Keya", pack: "50 g", price: 9900 },
  { id: "v-onion-5kg", sp: "sp-4", name: "Onion Value Pack", pack: "5 kg", price: 17500, stars: [4.6, 200] },
  { id: "v-paneer-amul", sp: "sp-5", name: "Amul Fresh Paneer", brand: "Amul", pack: "200 g", price: 9500, stars: [4.5, 5400] },
  { id: "v-paneer-mm", sp: "sp-6", name: "Milky Mist Paneer", brand: "Milky Mist", pack: "200 g", price: 9900, stars: [4.3, 2100], about: "Soft, fresh paneer made from cow milk. Keep refrigerated.", life: "15 days" },
  { id: "v-paneer-tikka", sp: "sp-7", name: "Paneer Tikka Masala Ready To Eat", brand: "MTR", pack: "300 g", price: 14000 },
  { id: "v-tomato-500", sp: "sp-8", name: "Tomato Local", pack: "500 g", price: 2100, oos: true },
  { id: "v-tomato-1kg", sp: "sp-9", name: "Tomato Hybrid", pack: "1 kg", price: 4400, aisle: "vegetables", stars: [4.4, 1200] },
  { id: "v-ketchup", sp: "sp-10", name: "Kissan Tomato Ketchup", brand: "Kissan", pack: "450 g", price: 9000 },
  { id: "v-potato-1kg", sp: "sp-11", name: "Potato", pack: "1 kg", price: 3200, aisle: "vegetables" },
  { id: "v-gobi", sp: "sp-12", name: "Cauliflower", pack: "1 pc", price: 4500, aisle: "vegetables" },
  { id: "v-milk", sp: "sp-13", name: "Amul Taaza Toned Milk", brand: "Amul", pack: "500 ml", price: 2900, aisle: "milk" },
  { id: "v-curd", sp: "sp-14", name: "Milky Mist Curd", brand: "Milky Mist", pack: "400 g", price: 4200, aisle: "milk" },
  { id: "v-chicken-curry", sp: "sp-15", name: "Licious Chicken Curry Cut", brand: "Licious", pack: "500 g", price: 19900, about: "Bone-in pieces from the whole bird, cleaned and cut for curry.", life: "2 days" },
  { id: "v-chicken-boneless", sp: "sp-16", name: "Licious Chicken Boneless Cubes", brand: "Licious", pack: "450 g", price: 25900, about: "Boneless cubes from leg and breast, ready to cook.", life: "2 days" },
  { id: "v-chicken-breast", sp: "sp-17", name: "FreshToHome Chicken Breast Boneless", brand: "FreshToHome", pack: "450 g", price: 27900 },
  // Staples for the journey video: things a week of Indian meals needs.
  { id: "v-atta-5kg", sp: "sp-18", name: "Aashirvaad Shudh Chakki Whole Wheat Atta", brand: "Aashirvaad", pack: "5 kg", price: 26900 },
  { id: "v-peas", sp: "sp-19", name: "Fresh Green Peas", pack: "500 g", price: 6900 },
  { id: "v-methi", sp: "sp-20", name: "Methi Leaves (Fenugreek)", pack: "1 bunch", price: 1900 },
  { id: "v-lemon", sp: "sp-23", name: "Lemon", pack: "4 pcs", price: 1600 },
  { id: "v-kabuli", sp: "sp-21", name: "Tata Sampann Kabuli Chana", brand: "Tata Sampann", pack: "500 g", price: 9900 },
  { id: "v-egg-6", sp: "sp-24", name: "Farm Eggs White", pack: "6 pcs", price: 4800 },
  { id: "v-toor", sp: "sp-25", name: "Tata Sampann Toor Dal", brand: "Tata Sampann", pack: "1 kg", price: 16500 },
  { id: "v-tea", sp: "sp-26", name: "Tata Tea Gold Leaf Tea", brand: "Tata", pack: "250 g", price: 15000 },
  { id: "v-coffee", sp: "sp-27", name: "Nescafe Classic Instant Coffee Powder", brand: "Nescafe", pack: "100 g", price: 32000 },
  { id: "v-rice", sp: "sp-22", name: "Daawat Sona Masoori Rice", brand: "Daawat", pack: "1 kg", price: 8900 },
];

/** More to choose from, for a home that has bought Licious chicken: another size of it, a sold out one, another brand. */
export const MORE_CHICKEN: FakeProduct[] = [
  { id: "v-zorabian", sp: "sp-30", name: "Zorabian Chicken Curry Cut", brand: "Zorabian", pack: "500 g", price: 16500, stars: [4.1, 800] },
  { id: "v-chicken-boneless-900", sp: "sp-31", name: "Licious Chicken Boneless Cubes", brand: "Licious", pack: "900 g", price: 49900 },
  { id: "v-chicken-keema", sp: "sp-32", name: "Licious Chicken Keema", brand: "Licious", pack: "450 g", price: 26900, oos: true },
];

export class FakeZepto {
  shelf = SHELF;
  past = ["v-paneer-mm"]; // bought before
  cart = new Map<string, number>([["v-own-chips", 2]]); // something the person put in the Zepto app themselves
  orders: { id: string; status: string; total: number }[] = [];
  selected: string | null = null;
  tokens = new Set<string>();
  refreshTokens = new Set<string>();
  codes = new Map<string, { challenge: string; redirect: string; client: string }>();
  clients = new Map<string, string[]>();
  allowed = [/^http:\/\/localhost(\/callback)?$/, /^https:\/\/sorted\.example\//];
  calls: string[] = [];
  deliveryFee = 3000;
  freeFrom = Infinity; // delivery is free once the things in the cart come to this much (paise)
  smallCart = false; // as on a real bill: packaging always, a small cart fee, and "Free delivery" beside a delivery fee
  tokenLife = 3600;
  refuse = new Set<string>(); // products Zepto won't take: the whole change is refused
  broken: string | null = null; // a tool that answers with an outage (HTTP 503)
  silent = false; // takes the order, but its answer never arrives
  tokenDown = false; // the sign-in service is down (HTTP 503)
  private n = 0;

  /** What the person does on Zepto's page: phone, OTP, and back to the app with a code. */
  signIn(authorizeUrl: string): string {
    const u = new URL(authorizeUrl);
    const client = u.searchParams.get("client_id")!;
    const redirect = u.searchParams.get("redirect_uri")!;
    if (!allowedTo(u.searchParams.get("scope"))) throw new Error("invalid_scope");
    if (u.searchParams.get("resource") !== "https://mcp.zepto.test") throw new Error("invalid_target");
    if (!this.clients.get(client)?.includes(redirect)) throw new Error("invalid_client");
    const code = `code-${++this.n}`;
    this.codes.set(code, { challenge: u.searchParams.get("code_challenge")!, redirect, client });
    return `${redirect}?code=${code}&state=${u.searchParams.get("state")}`;
  }

  private total() {
    let items = 0;
    for (const [id, q] of this.cart) items += (this.shelf.find((p) => p.id === id)?.price ?? 2000) * q;
    const fee = items >= this.freeFrom ? 0 : this.deliveryFee;
    const pack = this.smallCart ? 1300 : 0;
    const small = this.smallCart && fee ? 1500 : 0;
    return { items, fee, pack, small, total: items + fee + pack + small };
  }

  private product(p: FakeProduct) {
    return { name: p.name, price: p.price, mrp: p.price + 500, packSize: p.pack, productVariantId: p.id, storeProductId: p.sp, availableQuantity: p.oos ? 0 : 9, isAd: Boolean(p.ad), imageUrl: `https://cdn.example/${p.id}.png`, ...(p.stars ? { ratingSummary: { averageRating: p.stars[0], totalRatings: p.stars[1] } } : {}), ...(p.about ? { description: p.about } : {}), ...(p.life ? { shelfLife: p.life } : {}) };
  }

  private tool(name: string, a: Record<string, any>): unknown {
    this.calls.push(name === "create_online_payment_order" ? `${name}:${a.confirmOrder === true ? "confirm" : "preview"}` : name);
    switch (name) {
      case "list_saved_addresses":
        return { addresses: [{ id: "addr-home", label: "Home", addressLine: "12 Lake Road", addressLocality: "Pune", postalCode: "411001" }, { id: "addr-office", label: "Office", addressLine: "4 MG Road", addressLocality: "Pune", postalCode: "411001" }] };
      case "select_saved_address":
        if (!["addr-home", "addr-office"].includes(a.addressId)) throw new Error("Unknown address");
        this.selected = a.addressId;
        return { success: true, address: { id: a.addressId } };
      case "search_multiple_products": {
        if (!this.selected) throw new Error("Store not selected");
        if (!Array.isArray(a.queries) || a.queries.length < 1 || a.queries.length > 5) throw new Error("Between 1 and 5 queries");
        return {
          sections: a.queries.map((query: string) => {
            const q = String(query).toLowerCase().split(/\s+/);
            return { query, products: this.shelf.filter((p) => q.some((w) => p.name.toLowerCase().includes(w) || p.aisle === w)).map((p) => this.product(p)) };
          }),
        };
      }
      case "view_cart":
        return { items: [...this.cart].map(([productVariantId, quantity]) => ({ productVariantId, name: this.shelf.find((p) => p.id === productVariantId)?.name ?? "Chips", quantity })) };
      case "update_cart": {
        if (!this.selected) throw new Error("Store not selected");
        if (!a.deviceId || a.replaceCart !== false || !Array.isArray(a.cartItems)) throw new Error("Bad input");
        if (a.cartItems.some((i: any) => i.quantity > 0 && this.refuse.has(i.productVariantId))) throw new Error("Out of stock");
        for (const i of a.cartItems) {
          if (!i.productVariantId || !i.storeProductId || typeof i.quantity !== "number" || typeof i.price !== "number" || typeof i.mrp !== "number" || typeof i.name !== "string") throw new Error("Bad cart item");
          if (i.quantity <= 0) this.cart.delete(i.productVariantId);
          else this.cart.set(i.productVariantId, i.quantity);
        }
        return { success: true };
      }
      // The bill, and the order, come back written out in words.
      case "create_online_payment_order": {
        if (a.userAddressId !== this.selected || a.riderTip !== 0 || a.useZeptoCash !== false) throw new Error("Bad input");
        const t = this.total();
        if (a.confirmOrder !== true)
          return [`Order preview (not placed yet)`, `Item Total: ${rs(t.items)}`, t.fee ? `Delivery Fee: ${rs(t.fee)}` : `Delivery Fee: FREE (was ₹35)`, ...(t.pack ? [`Packaging Fee: ${rs(t.pack)}`] : []), ...(t.small ? [`Small Cart Fee: ${rs(t.small)}`, `Free delivery: ₹35`] : []), `**Amount To Pay: ${rs(t.total)}**`].join("\n");
        const o = { id: randomUUID(), status: "PENDING", total: t.total };
        this.orders.unshift(o);
        this.cart.clear();
        return `Order created. Order ID: ${o.id}\nPay ${rs(o.total)} in any UPI app: upi://pay?pa=zepto@fakebank&pn=Zepto&am=${o.total / 100}&tr=${o.id}\nOr open https://pay.example/z/${o.id}.`;
      }
      case "check_payment_status": {
        const o = this.orders.find((x) => x.id === a.orderId);
        if (!o) throw new Error("Unknown order");
        return { orderId: o.id, paymentStatus: o.status };
      }
      case "get_past_order_items":
        return { items: this.past.map((id) => this.product(this.shelf.find((p) => p.id === id)!)) };
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  }

  private static TOOLS = [
    ["get_past_order_items", []], ["list_saved_addresses", []], ["select_saved_address", ["addressId"]], ["search_multiple_products", ["queries"]], ["view_cart", []],
    ["update_cart", ["deviceId", "cartItems", "replaceCart"]], ["create_online_payment_order", ["confirmOrder", "userAddressId", "riderTip", "useZeptoCash"]], ["check_payment_status", ["orderId", "poll"]],
  ] as const;

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const j = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return j({ authorization_servers: ["https://auth.zepto.test"] });
    if (url.pathname === "/.well-known/oauth-authorization-server") return j({ authorization_endpoint: "https://auth.zepto.test/authorize", token_endpoint: "https://auth.zepto.test/token", registration_endpoint: "https://auth.zepto.test/register" });
    if (url.pathname === "/register") {
      const b = JSON.parse(String(init!.body));
      if (!allowedTo(b.scope)) return j({ error: "invalid_scope" }, 400);
      if (!b.redirect_uris.every((r: string) => this.allowed.some((a) => a.test(r)))) return j({ error: "invalid_redirect_uri", message: "One or more redirect URIs are not from allowed domains" }, 400);
      const id = `client-${++this.n}`;
      this.clients.set(id, b.redirect_uris);
      return j({ client_id: id }, 201);
    }
    if (url.pathname === "/token") {
      if (this.tokenDown) return j({ error: "unavailable" }, 503);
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
        return j({ jsonrpc: "2.0", id: m.id, result: { tools: FakeZepto.TOOLS.map(([name, props]) => ({ name, inputSchema: { type: "object", properties: Object.fromEntries(props.map((p) => [p, {}])) } })) } });
      if (m.method === "tools/call") {
        if (this.broken === m.params.name) return j({ error: "unavailable" }, 503);
        let result: unknown;
        try {
          const answer = this.tool(m.params.name, m.params.arguments ?? {});
          result = { content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] };
        } catch (e) {
          result = { isError: true, content: [{ type: "text", text: (e as Error).message }] };
        }
        if (this.silent && m.params.arguments?.confirmOrder === true) throw new TypeError("network error");
        // Some answers come as a short event stream, the way the real protocol allows.
        if (m.params.name === "search_multiple_products")
          return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return j({ jsonrpc: "2.0", id: m.id, result });
      }
    }
    return j({ error: "not_found" }, 404);
  };
}
