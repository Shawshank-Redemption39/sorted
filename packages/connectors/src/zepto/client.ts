// What Sorted asks of Zepto, in Sorted's words: saved addresses, search, the cart, the bill,
// placing the order with a UPI payment link, and past orders.
//
// Zepto publishes what its connection can do (github.com/zeptonow/mcp) but not the exact shape
// of each answer, and it may change them. So this file asks Zepto for its list of tools and what
// each one takes, fills those in by meaning (the thing called "...variant..." gets the variant),
// and reads answers by looking for the fields by name wherever they sit. `describe()` shows what
// Zepto really sent, without anyone's details, for checking after a change on Zepto's side.

import type { ZeptoProduct } from "../../../engines/src/zepto/zepto.ts";
import { McpError, type McpSession, type McpTool } from "./mcp.ts";

export interface ZeptoAddress {
  id: string;
  label: string; // "Home"
  line: string; // the address in one line
}

export interface ZeptoCartItem extends ZeptoProduct {
  quantity: number;
}

export interface ZeptoBill {
  totalPaise: number;
  lines: { label: string; paise: number }[]; // item total, delivery fee, handling fee...
  methods: string[]; // the ways Zepto offers to pay, in its own words
}

export interface ZeptoOrder {
  id: string;
  status: string; // Zepto's own word
  totalPaise: number | null;
  payLink: string | null;
  at: string | null;
  variantIds: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** The fields of an object and of the objects inside it (two levels), by name. The outer one wins. */
function fields(o: Obj, depth = 2, out: Map<string, unknown> = new Map()): Map<string, unknown> {
  const inner: Obj[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (isObj(v)) inner.push(v);
    else if (!out.has(k)) out.set(k, v);
  }
  if (depth > 0) for (const i of inner) fields(i, depth - 1, out);
  return out;
}

function pick(f: Map<string, unknown>, tests: RegExp[], ok: (v: unknown) => boolean): [string, unknown] | null {
  for (const t of tests) for (const [k, v] of f) if (t.test(k) && ok(v)) return [k, v];
  return null;
}
const isText = (v: unknown) => (typeof v === "string" && v.trim() !== "") || typeof v === "number";
const isNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()));
const text = (f: Map<string, unknown>, ...tests: RegExp[]) => {
  const p = pick(f, tests, isText);
  return p ? String(p[1]).trim() : null;
};

/** Money as paise. Zepto sends paise as whole numbers; a field that says rupees, or has decimals, is rupees. */
export function asPaise(key: string, value: unknown): number {
  const n = Number(value);
  if (/paise/i.test(key)) return Math.round(n);
  if (/rupee|inr|rs$/i.test(key) || !Number.isInteger(n)) return Math.round(n * 100);
  return n;
}
const money = (f: Map<string, unknown>, ...tests: RegExp[]) => {
  const p = pick(f, tests, isNum);
  return p ? asPaise(p[0], p[1]) : null;
};

/** Every list of objects anywhere in an answer. */
function lists(v: unknown, out: Obj[][] = []): Obj[][] {
  if (Array.isArray(v)) {
    const objs = v.filter(isObj);
    if (objs.length) out.push(objs);
    for (const x of v) lists(x, out);
  } else if (isObj(v)) for (const x of Object.values(v)) lists(x, out);
  return out;
}

const VARIANT = [/^(product)?variant.?id$/i, /variant.?id/i, /^pvid$/i];
const STORE_PRODUCT = [/^store.?product.?id$/i, /store.?product/i];
const PRICE = [/^price.?in.?paise$/i, /discounted.?selling.?price/i, /^selling.?price/i, /^offer.?price/i, /^(final.?)?price/i, /price/i];

function readProduct(o: Obj): ZeptoCartItem | null {
  const f = fields(o);
  const variantId = text(f, ...VARIANT) ?? text(f, /^(product.?)?id$/i);
  const name = text(f, /^(product.?)?name$/i, /^title$/i, /name/i);
  const price = money(f, ...PRICE);
  if (!variantId || !name || price == null) return null;
  const stock = pick(f, [/out.?of.?stock|is.?oos|sold.?out/i], (v) => typeof v === "boolean");
  const avail = pick(f, [/in.?stock|is.?available|^available$/i], (v) => typeof v === "boolean");
  const left = pick(f, [/available.?quantity|stock.?count|inventory/i], isNum);
  const qty = pick(f, [/^quantity$/i, /^qty$/i, /^count$/i, /cart.?quantity/i], isNum);
  const image = pick(f, [/image|thumbnail|img/i], (v) => typeof v === "string" && /^https?:/.test(v));
  return {
    variantId,
    storeProductId: text(f, ...STORE_PRODUCT) ?? variantId,
    name,
    brand: text(f, /^brand(.?name)?$/i),
    pack: text(f, /pack.?size|^weight$|^size$|net.?(quantity|weight)|^unit$|^uom$/i),
    pricePaise: price,
    mrpPaise: money(f, /^mrp/i, /mrp/i),
    inStock: stock ? !stock[1] : avail ? Boolean(avail[1]) : left ? Number(left[1]) > 0 : true,
    image: image ? String(image[1]) : null,
    quantity: qty ? Number(qty[1]) : 1,
  };
}

/** The products in an answer: the longest list in it whose rows read as products. */
export function readProducts(answer: unknown): ZeptoCartItem[] {
  let best: ZeptoCartItem[] = [];
  for (const l of lists(answer)) {
    const got = l.map(readProduct).filter((p): p is ZeptoCartItem => p !== null);
    if (got.length > best.length) best = got;
  }
  const seen = new Set<string>();
  return best.filter((p) => !seen.has(p.variantId) && seen.add(p.variantId));
}

export function readAddresses(answer: unknown): ZeptoAddress[] {
  let best: ZeptoAddress[] = [];
  for (const l of lists(answer)) {
    const got = l.flatMap((o) => {
      const f = fields(o);
      const id = text(f, /^address.?id$/i, /^id$/i);
      if (!id) return [];
      const line = [text(f, /^(flat|house|building)/i), text(f, /^(full.?|formatted.?)?address(.?line.?1)?$/i, /address/i), text(f, /landmark|locality|area/i), text(f, /^city$/i)].filter(Boolean).join(", ");
      const label = text(f, /^label$/i, /^(address.?)?(type|tag|name)$/i, /label|tag/i) ?? "Address";
      return line || label !== "Address" ? [{ id, label, line }] : [];
    });
    if (got.length > best.length) best = got;
  }
  return best;
}

const FEE = /fee|charge|delivery|handling|discount|saving|sub.?total|item.?total|tax|gst|tip|surge|platform|packag|convenience/i;
const TOTAL = [/^(total|grand.?total|payable|to.?pay|amount.?(payable|to.?pay))(.?amount)?(.?in.?paise)?$/i, /grand.?total|payable|to.?pay/i, /^total/i, /total/i];

const label = (k: string) => {
  const s = k.replace(/in.?paise$/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return s ? s[0]!.toUpperCase() + s.slice(1) : k;
};

export function readBill(answer: unknown): ZeptoBill | null {
  if (!isObj(answer) && !Array.isArray(answer)) return null;
  const f = fields(isObj(answer) ? answer : { list: answer }, 4);
  const total = money(f, ...TOTAL);
  if (total == null) return null;
  const lines: { label: string; paise: number }[] = [];
  for (const [k, v] of f) {
    if (!isNum(v) || !FEE.test(k) || TOTAL[0]!.test(k) || /id$|count|percent|threshold|min|max/i.test(k)) continue;
    const paise = asPaise(k, v);
    if (paise !== 0) lines.push({ label: label(k), paise });
  }
  // A bill written as a list of {name, amount} rows.
  for (const l of lists(answer))
    for (const o of l) {
      const g = fields(o, 0);
      const name = text(g, /^(label|name|title|type|description)$/i);
      const amt = money(g, /^(amount|value|price)/i);
      if (name && amt != null && FEE.test(name) && !lines.some((x) => x.label.toLowerCase() === name.toLowerCase())) lines.push({ label: name, paise: amt });
    }
  const methods: string[] = [];
  for (const l of lists(answer))
    for (const o of l) {
      const g = fields(o, 1);
      const m = text(g, /^(payment.?)?(method|mode)(.?(name|type|code|id))?$/i, /^(code|type|name|id)$/i);
      if (m && /upi|cod|cash|card|wallet|link|reserve|net.?bank/i.test(m) && !methods.includes(m)) methods.push(m);
    }
  if (isObj(answer)) for (const v of Object.values(answer)) if (Array.isArray(v)) for (const s of v) if (typeof s === "string" && /upi|cod|cash|card|wallet|link/i.test(s) && !methods.includes(s)) methods.push(s);
  return { totalPaise: total, lines, methods };
}

function deepStrings(v: unknown, out: [string, string][] = [], key = ""): [string, string][] {
  if (typeof v === "string") out.push([key, v]);
  else if (Array.isArray(v)) for (const x of v) deepStrings(x, out, key);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) deepStrings(x, out, k);
  return out;
}

function readOrder(o: Obj): ZeptoOrder | null {
  const f = fields(o, 3);
  const id = text(f, /^order.?(code|id|number)$/i, /order.?(code|id)/i, /^(code|id)$/i);
  if (!id) return null;
  const links = deepStrings(o).filter(([, s]) => /^(https?:\/\/|upi:\/\/)/i.test(s) && !/\.(png|jpe?g|webp|svg)(\?|$)/i.test(s));
  const link = links.find(([k]) => /pay|upi|link|intent|checkout/i.test(k)) ?? links.find(([, s]) => /^upi:|pay|razorpay|juspay|checkout/i.test(s));
  return {
    id,
    status: text(f, /^(order.?)?status$/i, /^(order.?)?state$/i, /status/i) ?? "",
    totalPaise: money(f, ...TOTAL),
    payLink: link ? link[1] : null,
    at: text(f, /^(created|placed|order).?(at|time|date|on)$/i, /created|placed/i),
    variantIds: lists(o).flat().map((x) => text(fields(x), ...VARIANT)).filter((x): x is string => Boolean(x)),
  };
}

export function readOrders(answer: unknown): ZeptoOrder[] {
  let best: ZeptoOrder[] = [];
  for (const l of lists(answer)) {
    const got = l.map(readOrder).filter((x): x is ZeptoOrder => x !== null && x.status !== "");
    if (got.length > best.length) best = got;
  }
  if (!best.length && isObj(answer)) {
    const one = readOrder(answer);
    if (one) best = [one];
  }
  return best;
}

// ---------- Asking ----------

type Kind = "addresses" | "select_address" | "search" | "cart" | "bill" | "order" | "history" | "past_items" | "order_status";
const TOOL: Record<Kind, RegExp[]> = {
  addresses: [/^list_saved_addresses$/, /list.*address|get.*address/],
  select_address: [/^select_saved_address$/, /(select|set).*address/],
  search: [/^search_products$/, /search/],
  cart: [/^update_cart$/, /(update|add|modify).*cart/],
  bill: [/^get_payment_methods$/, /payment.?method|bill|checkout.?(summary|preview)/],
  order: [/^create_order$/, /(create|place).*order/],
  history: [/^list_order_history$/, /order.?(history|list)|list.*orders|past.?orders/],
  past_items: [/^get_past_order_items$/, /past.*items|frequent/],
  order_status: [/^get_order_status$/, /(order|payment).?(status|details)|track/],
};

const ARG: [RegExp, string][] = [
  [/store.?product/i, "storeProduct"],
  [/variant/i, "variant"],
  [/quantity|qty|count/i, "quantity"],
  [/price|amount/i, "price"],
  [/device/i, "device"],
  [/address/i, "address"],
  [/query|search|keyword|term|^q$/i, "query"],
  [/method|mode/i, "method"],
  [/confirm/i, "confirm"],
  [/order/i, "order"],
];

/** Fill a tool's inputs by what each one is called. */
export function argsFor(tool: McpTool | null, fallback: Record<string, string>, values: Record<string, unknown>): Record<string, unknown> {
  const props = Object.keys(tool?.inputSchema?.properties ?? {});
  const out: Record<string, unknown> = {};
  if (!props.length) {
    for (const [name, kind] of Object.entries(fallback)) if (values[kind] !== undefined) out[name] = values[kind];
    return out;
  }
  for (const name of props) {
    const kind = ARG.find(([re]) => re.test(name))?.[1];
    if (kind && values[kind] !== undefined) {
      const type = tool!.inputSchema!.properties![name]!.type;
      out[name] = type === "string" && typeof values[kind] === "number" ? String(values[kind]) : values[kind];
    }
  }
  return out;
}

/** Of the ways Zepto offers to pay, the plain UPI link: the person pays in their own UPI app. */
export function upiMethod(offered: unknown[]): string | null {
  const names = offered.filter((m): m is string => typeof m === "string");
  const upi = names.filter((m) => /upi|link/i.test(m) && !/reserve|collect|autopay|mandate|card|cod|cash|wallet/i.test(m));
  return upi.find((m) => /link|intent|web/i.test(m)) ?? upi[0] ?? null;
}

export class Zepto {
  private selected = false;
  constructor(private readonly mcp: McpSession, private readonly deviceId: string, private readonly addressId: string | null) {}

  private async tool(kind: Kind, need = true): Promise<McpTool | null> {
    const all = await this.mcp.tools();
    for (const re of TOOL[kind]) {
      const t = all.find((x) => re.test(x.name));
      if (t) return t;
    }
    if (need) throw new McpError(`Zepto no longer offers "${kind}"`);
    return null;
  }

  private async ask(kind: Kind, fallback: Record<string, string>, values: Record<string, unknown>): Promise<unknown> {
    const t = (await this.tool(kind))!;
    return this.mcp.call(t.name, argsFor(t, fallback, { device: this.deviceId, address: this.addressId ?? undefined, ...values }));
  }

  /** Zepto shows prices for one store: the one that serves the chosen address. Each new session says which. */
  private async atAddress(): Promise<void> {
    if (this.selected) return;
    if (!this.addressId) throw new McpError("Choose a delivery address first");
    await this.ask("select_address", { addressId: "address" }, {});
    this.selected = true;
  }

  async addresses(): Promise<ZeptoAddress[]> {
    return readAddresses(await this.ask("addresses", {}, {}));
  }

  async search(query: string): Promise<ZeptoProduct[]> {
    await this.atAddress();
    return readProducts(await this.ask("search", { query: "query" }, { query })).map(({ quantity: _q, ...p }) => p);
  }

  /** Set how many of one product are in the cart (0 takes it out). Only this product is touched. Returns the cart Zepto sends back. */
  async setQuantity(p: { variantId: string; storeProductId: string; pricePaise: number }, quantity: number): Promise<ZeptoCartItem[]> {
    await this.atAddress();
    const answer = await this.ask(
      "cart",
      { variantId: "variant", storeProductId: "storeProduct", quantity: "quantity", priceInPaise: "price", deviceId: "device" },
      { variant: p.variantId, storeProduct: p.storeProductId, quantity, price: p.pricePaise },
    );
    return readProducts(answer).filter((i) => i.quantity > 0);
  }

  /** Zepto's own bill for what is in the cart now: item total, fees, the amount to pay. */
  async bill(): Promise<ZeptoBill> {
    await this.atAddress();
    const bill = readBill(await this.ask("bill", {}, {}));
    if (!bill) throw new McpError("Zepto did not send a bill");
    return bill;
  }

  /** Place the order, to be paid by UPI link. Called only after a person taps Pay. */
  async placeOrder(methods: string[]): Promise<ZeptoOrder> {
    await this.atAddress();
    const t = (await this.tool("order"))!;
    const methodProp = Object.entries(t.inputSchema?.properties ?? {}).find(([k]) => /method|mode/i.test(k))?.[1];
    const method = upiMethod(methodProp?.enum ?? []) ?? upiMethod(methods) ?? "UPI";
    const order = readOrders(await this.ask("order", { paymentMethod: "method", addressId: "address", confirm: "confirm" }, { method, confirm: true }))[0];
    if (!order) throw new McpError("Zepto did not confirm the order");
    return order;
  }

  async orders(): Promise<ZeptoOrder[]> {
    return readOrders(await this.ask("history", {}, {}));
  }

  /** How one order stands now. */
  async order(id: string): Promise<ZeptoOrder | null> {
    const t = await this.tool("order_status", false);
    if (t) {
      const one = readOrders(await this.mcp.call(t.name, argsFor(t, { orderId: "order" }, { order: id })))[0];
      if (one) return one;
    }
    return (await this.orders()).find((o) => o.id === id) ?? null;
  }

  /** What this home bought from Zepto before, so the same brands come first. */
  async boughtBefore(): Promise<Set<string>> {
    try {
      const t = await this.tool("past_items", false);
      if (t) return new Set(readProducts(await this.mcp.call(t.name, {})).map((p) => p.variantId));
      return new Set((await this.orders()).flatMap((o) => o.variantIds));
    } catch {
      return new Set();
    }
  }

  /** What Zepto offers and takes right now. No one's details: names and input names only. */
  async describe(): Promise<{ name: string; takes: string[] }[]> {
    return (await this.mcp.tools()).map((t) => ({ name: t.name, takes: Object.keys(t.inputSchema?.properties ?? {}) }));
  }
}

/** The shape of an answer with every value blanked: for checking what Zepto sends, without anyone's details. */
export function shapeOf(v: unknown, depth = 6): unknown {
  if (Array.isArray(v)) return v.length ? [shapeOf(v[0], depth - 1), `(${v.length})`] : [];
  if (isObj(v)) return depth <= 0 ? "{…}" : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shapeOf(x, depth - 1)]));
  return typeof v;
}
