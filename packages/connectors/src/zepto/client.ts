// What Sorted asks of Zepto, in Sorted's words: saved addresses, search, the cart, the bill,
// placing the order with a UPI payment link, and past orders.
//
// The tool names and what each takes are the ones Zepto's connection really uses (learned from
// sort-my-kitchen, which orders through it, with its owner's permission). Zepto may still change
// what it sends, so answers are read by looking for the fields by name wherever they sit, and
// `describe()` / `searchShape()` show what Zepto really sent, without anyone's details.

import type { ZeptoProduct } from "../../../engines/src/zepto/zepto.ts";
import { McpError, type McpSession } from "./mcp.ts";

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
  lines: { label: string; paise: number; said?: string }[]; // item total, delivery fee, handling fee...
  methods: string[]; // kept for old saved bills; Zepto's connection takes UPI payment only
}

export interface ZeptoOrder {
  id: string;
  status: string; // Zepto's own word
  totalPaise: number | null;
  payLink: string | null;
}

/** What Zepto needs to change one cart line: it wants the product's details back, not just its id. */
export interface CartChange {
  variantId: string;
  storeProductId: string;
  pricePaise: number;
  name?: string | null;
  mrpPaise?: number | null;
  image?: string | null;
  pack?: string | null;
  quantity: number; // 0 takes it out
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

/** Zepto's pictures live on its own CDN; an answer may give the whole address or only the path on it. */
export const ZEPTO_CDN = "https://cdn.zeptonow.com/production/";
const IMAGE_KEY = /image|thumbnail|img|photo|picture|media|asset/i;
function asImage(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^https?:\/\//i.test(s)) return /\.(svg)(\?|$)/i.test(s) ? null : s;
  if (/^\/\//.test(s)) return `https:${s}`;
  // A path on Zepto's CDN: "cms/product_variant/….jpeg"
  if (/^\/?[\w./-]+\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i.test(s)) return ZEPTO_CDN + s.replace(/^\/+/, "");
  return null;
}
/** Every picture of a product, the main one first: single fields, lists of addresses, lists of {url} objects. */
function imagesOf(o: Obj, depth = 2, out: string[] = []): string[] {
  const add = (u: string | null) => u && !out.includes(u) && out.push(u);
  for (const [k, v] of Object.entries(o)) {
    if (!IMAGE_KEY.test(k)) continue;
    if (typeof v === "string") add(asImage(v));
    else if (Array.isArray(v))
      for (const x of v) {
        if (typeof x === "string") add(asImage(x));
        else if (isObj(x)) for (const [kk, vv] of Object.entries(x)) if (/url|path|src|image|link/i.test(kk)) add(asImage(vv));
      }
    else if (isObj(v)) for (const [kk, vv] of Object.entries(v)) if (/url|path|src|image|link/i.test(kk)) add(asImage(vv));
  }
  if (depth > 0) for (const [k, v] of Object.entries(o)) if (isObj(v) && !IMAGE_KEY.test(k)) imagesOf(v, depth - 1, out);
  return out;
}

/** The words Zepto shows on a product's page: description, shelf life, origin, maker and so on. */
const INFO_KEY = /desc|about|detail|ingredient|shelf.?life|expir|best.?before|origin|country|manufactur|marketed|seller|storage|benefit|usage|how.?to|nutrition|feature|highlight|allergen|fssai|disclaimer|variety|cuisine|flavou?r|cut|type|category|veg/i;
const NOT_INFO = /id$|url|image|thumbnail|img|price|mrp|^name$|^title$|brand|pack|quantity|qty|stock|available|rating|count|status|currency|slug|sku|^is|tag|position|rank|score|ad$|sponsor|discount|offer|weight|size|unit|uom/i;
const pretty = (k: string) => {
  const s = k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return s ? s[0]!.toUpperCase() + s.slice(1) : k;
};
function infoOf(o: Obj): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  const add = (label: string, text: string) => {
    const t = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (t.length < 2 || t.length > 1200 || /^https?:/.test(t) || out.some((x) => x.label.toLowerCase() === label.toLowerCase())) return;
    out.push({ label, text: t });
  };
  const walk = (x: Obj, depth: number) => {
    for (const [k, v] of Object.entries(x)) {
      if (Array.isArray(v)) {
        // [{name: "Shelf Life", value: "3 days"}]
        for (const r of v.filter(isObj)) {
          const g = fields(r, 0);
          const label = text(g, /^(name|key|title|label|attribute)$/i);
          const value = text(g, /^(value|text|description|content)$/i);
          if (label && value) add(pretty(label), value);
        }
        const strings = v.filter((s): s is string => typeof s === "string");
        if (strings.length && INFO_KEY.test(k) && !NOT_INFO.test(k)) add(pretty(k), strings.join(" · "));
      } else if (isObj(v)) {
        if (depth > 0) walk(v, depth - 1);
      } else if (typeof v === "string" && INFO_KEY.test(k) && !NOT_INFO.test(k) && !/^[0-9a-f-]{20,}$/i.test(v)) add(pretty(k), v);
    }
  };
  walk(o, 2);
  return out.slice(0, 14);
}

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
  const images = imagesOf(o);
  const rating = pick(f, [/^(average.?|avg.?)?rating(.?value)?$/i, /avg.?rating|average.?rating/i], isNum);
  const rated = pick(f, [/rating.?count|ratings.?count|total.?ratings|review.?count|num.?ratings/i], isNum);
  const info = infoOf(o);
  return {
    variantId,
    storeProductId: text(f, ...STORE_PRODUCT) ?? variantId,
    name,
    brand: text(f, /^brand(.?name)?$/i),
    pack: text(f, /pack.?size|^weight$|^size$|net.?(quantity|weight)|^unit$|^uom$/i),
    pricePaise: price,
    mrpPaise: money(f, /^mrp/i, /mrp/i),
    inStock: stock ? !stock[1] : avail ? Boolean(avail[1]) : left ? Number(left[1]) > 0 : true,
    image: images[0] ?? null,
    ...(images.length > 1 ? { images: images.slice(0, 8) } : {}),
    ...(info.length ? { info } : {}),
    ...(rating && Number(rating[1]) > 0 && Number(rating[1]) <= 5 ? { rating: Math.round(Number(rating[1]) * 10) / 10, ratingCount: rated ? Number(rated[1]) : null } : {}),
    isAd: Boolean(pick(f, [/^is.?ad$/i, /sponsored|^is.?promoted$/i], (v) => v === true)),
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

/** One row of the person's real Zepto cart. Price and pack are there when Zepto sends them. */
export interface ZeptoCartRow {
  variantId: string;
  storeProductId: string | null;
  name: string;
  pack: string | null;
  quantity: number;
  pricePaise: number | null;
}

/** What is in the Zepto cart: the longest list in the answer whose rows have a product and a count. */
export function readCart(answer: unknown): ZeptoCartRow[] {
  let best: ZeptoCartRow[] = [];
  for (const l of lists(answer)) {
    const got = l.flatMap((o): ZeptoCartRow[] => {
      const f = fields(o);
      const variantId = text(f, ...VARIANT) ?? text(f, /^(product.?)?id$/i);
      const qty = pick(f, [/^quantity$/i, /^qty$/i, /^count$/i, /cart.?quantity/i, /quantity/i], isNum);
      if (!variantId || !qty) return [];
      return [
        {
          variantId,
          storeProductId: text(f, ...STORE_PRODUCT) ?? null,
          name: text(f, /^(product.?)?name$/i, /^title$/i, /name/i) ?? "Something",
          pack: text(f, /pack.?size|^weight$|^size$|net.?(quantity|weight)|^unit$|^uom$/i) ?? null,
          quantity: Number(qty[1]),
          pricePaise: money(f, ...PRICE),
        },
      ];
    });
    if (got.length > best.length) best = got;
  }
  const seen = new Set<string>();
  return best.filter((r) => r.quantity > 0 && !seen.has(r.variantId) && seen.add(r.variantId));
}

export function readAddresses(answer: unknown): ZeptoAddress[] {
  let best: ZeptoAddress[] = [];
  for (const l of lists(answer)) {
    const got = l.flatMap((o) => {
      const f = fields(o);
      const id = text(f, /^address.?id$/i, /^id$/i);
      if (!id) return [];
      const line = [text(f, /^(flat|house|building)/i), text(f, /^address.?line/i, /^(full.?|formatted.?)?address(.?line.?1)?$/i, /address/i), text(f, /landmark|locality|area/i), text(f, /^city$/i), text(f, /^(postal.?code|pin.?code|zip)$/i)].filter(Boolean).join(", ");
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

const rupees = (s: string): number | null => {
  const m = /(-)?\s*(?:₹|rs\.?|inr)\s*(-)?\s*([\d,]+(?:\.\d+)?)/i.exec(s);
  return m ? Math.round(Number(m[3]!.replace(/,/g, "")) * 100) * (m[1] || m[2] ? -1 : 1) : null;
};

/**
 * Zepto writes its bill out in words before an order is confirmed, one thing to a line:
 *   Delivery Fee: FREE (was ₹35)
 *   Packaging Fee: ₹13
 *   **Amount To Pay: ₹758**
 */
export function readBillText(text: string): ZeptoBill | null {
  const total = /Amount\s+To\s+Pay\**\s*:\s*\**\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)/i.exec(text);
  if (!total) return null;
  const lines: ZeptoBill["lines"] = [];
  for (const m of text.matchAll(/^[\s>*•-]*\**\s*([A-Za-z][A-Za-z &/]*?)\s*\**\s*:\s*\**\s*(.+?)\s*\**\s*$/gm)) {
    const name = m[1]!.trim();
    if (/amount to pay/i.test(name) || !FEE.test(name) || lines.some((l) => l.label.toLowerCase() === name.toLowerCase())) continue;
    // "Total savings on this order" and the like sum up rows already listed: counting them again doubles the discount.
    if (/saving|saved|^total\b/i.test(name)) continue;
    // "Free delivery: ₹99" names a charge Zepto waived, not one it takes. Zepto also writes it on a bill that does
    // charge delivery, so its words are kept: they may be the limit.
    const paise = /^free\b/i.test(m[2]!) || /^free\b/i.test(name) ? 0 : rupees(m[2]!);
    if (paise == null) continue;
    lines.push({ label: name[0]!.toUpperCase() + name.slice(1).toLowerCase(), paise: /discount|saving/i.test(name) ? -Math.abs(paise) : paise, ...(/^free\b/i.test(name) ? { said: m[2]!.slice(0, 80) } : {}) });
  }
  return { totalPaise: Math.round(Number(total[1]!.replace(/,/g, "")) * 100), lines, methods: [] };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LINK = /(?:upi:\/\/|https?:\/\/)[^\s"'<>)\]]+/gi;

/** The order Zepto made after a confirm: its id, and the link that takes the money. */
export function readPlacedOrder(data: unknown, said: string): ZeptoOrder | null {
  const strings = deepStrings(data);
  const byKey = strings.find(([k, v]) => /^order.?(id|code|number)$/i.test(k) && v.trim()) ?? strings.find(([k, v]) => /^id$/i.test(k) && v.trim());
  const id = byKey?.[1].trim() ?? (JSON.stringify(data ?? "") + said).match(UUID)?.[0] ?? /order\s*(?:id|code|number)\s*[:#]?\s*\**\s*([A-Za-z0-9_-]{5,})/i.exec(said)?.[1];
  if (!id) return null;
  const links = [...strings.map(([, v]) => v), ...(said.match(LINK) ?? [])]
    .flatMap((v) => v.match(LINK) ?? [])
    .map((l) => l.replace(/[.,;*]+$/, ""))
    .filter((l) => !/\.(png|jpe?g|webp|svg)(\?|$)/i.test(l));
  const f = isObj(data) ? fields(data, 3) : new Map<string, unknown>();
  return {
    id,
    status: text(f, /^(payment.?)?status$/i, /^(payment.?)?state$/i) ?? "PAYMENT_PENDING",
    totalPaise: money(f, ...TOTAL),
    payLink: links.find((l) => /^upi:/i.test(l)) ?? links[0] ?? null,
  };
}

/** Zepto's word for how a payment stands. From a sentence, only a plain statement is believed. */
export function readPaymentStatus(data: unknown, said: string): string {
  if (isObj(data)) {
    const s = text(fields(data, 3), /^payment.?status$/i, /^(order.?)?status$/i, /^(payment.?|order.?)?state$/i);
    if (s) return s;
  }
  const line = /(?:payment\s*)?(?:status|state)\s*[:=-]\s*\**\s*([A-Za-z_ ]{3,30})/i.exec(said)?.[1]?.trim();
  if (line) return line;
  if (/pending|await|not\s+(yet\s+)?(been\s+)?(paid|complete|received|successful)|initiat|in\s+progress|processing/i.test(said)) return "PENDING";
  return said.match(/\b(success(ful)?|paid|captured|confirmed|completed|failed|cancell?ed|expired|declined|rejected)\b/i)?.[0] ?? "PENDING";
}

// ---------- Asking ----------

export class Zepto {
  private selecting: Promise<void> | null = null;
  constructor(private readonly mcp: McpSession, private readonly deviceId: string, private readonly addressId: string | null) {}

  /** Ask Zepto one thing. If Zepto has forgotten the conversation (it does after a while), start a new one and ask once more. */
  private async ask(tool: string, args: Record<string, unknown>, atStore = true): Promise<{ data: unknown; text: string }> {
    for (let again = false; ; again = true) {
      let talk = this.mcp.current;
      try {
        if (atStore) await this.atAddress();
        talk = this.mcp.current;
        return await this.mcp.call(tool, args);
      } catch (e) {
        if (again || !(e instanceof McpError) || (e.status !== 400 && e.status !== 404)) throw e;
        // Questions asked together fail together: only the first one starts over, the rest use its new conversation.
        if (this.mcp.current === talk) {
          this.mcp.forget();
          this.selecting = null;
        }
      }
    }
  }

  /** Zepto shows prices for one store: the one that serves the chosen address. Each new conversation says which. */
  private async atAddress(): Promise<void> {
    if (!this.addressId) throw new McpError("Choose a delivery address first");
    if (!this.selecting) {
      const choosing = this.mcp.call("select_saved_address", { addressId: this.addressId }).then(() => {});
      this.selecting = choosing;
      choosing.catch(() => {
        if (this.selecting === choosing) this.selecting = null;
      });
    }
    await this.selecting;
  }

  async addresses(): Promise<ZeptoAddress[]> {
    return readAddresses((await this.ask("list_saved_addresses", {}, false)).data);
  }

  /** What is in the person's Zepto cart right now. Null when Zepto doesn't say. */
  async cart(): Promise<ZeptoCartRow[] | null> {
    try {
      return readCart((await this.ask("view_cart", {})).data);
    } catch {
      return null;
    }
  }

  /** Zepto's list for each thing asked for, in the same order. Five at a time, as Zepto takes them. */
  async searchMany(queries: string[]): Promise<ZeptoProduct[][]> {
    const out: ZeptoProduct[][] = [];
    for (let i = 0; i < queries.length; i += 5) {
      const batch = queries.slice(i, i + 5);
      const { data } = await this.ask("search_multiple_products", { queries: batch });
      const sections = isObj(data) && Array.isArray(data.sections) ? data.sections.filter(isObj) : null;
      batch.forEach((q, n) => {
        const section = sections ? sections.find((s) => typeof s.query === "string" && s.query.trim().toLowerCase() === q.trim().toLowerCase()) ?? (sections.length === batch.length ? sections[n] : undefined) : n === 0 ? data : undefined;
        out.push(readProducts(section ?? null).map(({ quantity: _q, ...p }) => p));
      });
    }
    return out;
  }

  async search(query: string): Promise<ZeptoProduct[]> {
    return (await this.searchMany([query]))[0] ?? [];
  }

  /**
   * Set how many of these products are in the cart (0 takes one out). Only these are touched:
   * `replaceCart` is always false, so whatever else the person has in their Zepto cart stays.
   */
  async setCart(changes: CartChange[]): Promise<void> {
    if (!changes.length) return;
    await this.ask("update_cart", {
      deviceId: this.deviceId,
      cartItems: changes.map((c) => ({
        productVariantId: c.variantId,
        storeProductId: c.storeProductId,
        quantity: c.quantity,
        name: c.name ?? "",
        price: c.pricePaise,
        mrp: c.mrpPaise ?? c.pricePaise,
        imageUrl: c.image ?? "",
        packSize: c.pack ?? "",
      })),
      replaceCart: false,
    });
  }

  /** Zepto's own bill for what is in the cart now: the fees and the amount to pay. Nothing is ordered. */
  async bill(): Promise<ZeptoBill> {
    const { data, text } = await this.ask("create_online_payment_order", { confirmOrder: false, userAddressId: this.addressId, riderTip: 0, useZeptoCash: false });
    const bill = readBillText(text) ?? readBillText(deepStrings(data).map(([, v]) => v).join("\n")) ?? readBill(data);
    if (!bill) throw new McpError("Zepto did not send a bill");
    return bill;
  }

  /** Place the order, to be paid by UPI. Called only after a person taps Pay. */
  async placeOrder(): Promise<ZeptoOrder> {
    const { data, text } = await this.ask("create_online_payment_order", { confirmOrder: true, userAddressId: this.addressId, riderTip: 0, useZeptoCash: false });
    const order = readPlacedOrder(data, text);
    if (!order) throw new McpError("Zepto did not confirm the order");
    return order;
  }

  /** How one order's payment stands now, in Zepto's word. */
  async order(id: string): Promise<{ status: string }> {
    const { data, text } = await this.ask("check_payment_status", { orderId: id, poll: false }, false);
    return { status: readPaymentStatus(data, text) };
  }

  /** What this home bought from Zepto before, so the same brands come first. */
  async boughtBefore(): Promise<{ ids: Set<string>; products: ZeptoProduct[] }> {
    try {
      const { data, text } = await this.ask("get_past_order_items", {}, false);
      const products = readProducts(data).map(({ quantity: _q, ...p }) => p);
      return { ids: new Set([...products.map((p) => p.variantId), ...((JSON.stringify(data ?? "") + text).match(UUID) ?? [])]), products };
    } catch {
      return { ids: new Set(), products: [] };
    }
  }

  /** The products this home bought from Zepto before, for "Buy again". Empty when Zepto doesn't say. */
  async pastItems(): Promise<ZeptoProduct[]> {
    try {
      const { data } = await this.ask("get_past_order_items", {}, false);
      return readProducts(data).map(({ quantity: _q, ...p }) => p);
    } catch {
      return [];
    }
  }

  /** What Zepto offers and takes right now. No one's details: names and input names only. */
  async describe(): Promise<{ name: string; takes: string[] }[]> {
    return (await this.mcp.tools()).map((t) => ({ name: t.name, takes: Object.keys(t.inputSchema?.properties ?? {}) }));
  }

  /** The shape of Zepto's answer to a search, every value blanked. */
  async searchShape(query: string): Promise<unknown> {
    return shapeOf((await this.ask("search_multiple_products", { queries: [query] })).data);
  }
}

/** The shape of an answer with every value blanked: for checking what Zepto sends, without anyone's details. */
export function shapeOf(v: unknown, depth = 6): unknown {
  if (Array.isArray(v)) return v.length ? [shapeOf(v[0], depth - 1), `(${v.length})`] : [];
  if (isObj(v)) return depth <= 0 ? "{…}" : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shapeOf(x, depth - 1)]));
  return typeof v;
}
