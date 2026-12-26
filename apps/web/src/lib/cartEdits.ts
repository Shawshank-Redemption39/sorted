// Changes to the Zepto cart that show the moment they are tapped. Zepto takes a second or two to
// answer, so the screen shows what the person asked for, Zepto is told once for however many taps,
// and the cart Zepto confirmed takes over when it is back.
//
// Kept outside any one screen: something added in Groceries is already in the cart when it opens.
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ZeptoFacts, ZeptoLine, ZeptoProduct } from "./engines";
import { zeptoTap } from "./zepto";

export type EditProduct = Pick<ZeptoProduct, "variantId" | "storeProductId" | "name" | "brand" | "pack" | "pricePaise" | "image"> & Partial<ZeptoProduct> & { bought?: boolean; why?: string };
/** The list row a product is bought for, or just what it is ("onion") when it isn't on the list yet. */
export type ForRow = { id: string | null; itemId: string | null };
export interface Edit {
  n: number; // how many the person asked for; 0 takes it out
  p: EditProduct;
  row?: ForRow;
  wanted?: string;
  swap?: string; // the product this one takes the place of
  at: number; // which tap it was
}
type More = Pick<Edit, "row" | "wanted" | "swap">;
type Edits = Record<string, Edit>;

/** A line already in the cart, as a product, so the same buttons work on it. Its stars and "you buy this" go along, for Undo. */
export const lineProduct = (l: ZeptoLine): EditProduct => ({ variantId: l.variant_id, storeProductId: l.store_product_id, name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image, ...(l.rating != null ? { rating: l.rating, ratingCount: l.rating_count ?? null } : {}), ...(l.usual ? { why: "Bought before" } : l.why ? { why: l.why } : {}) });

const WAIT = 300; // taps closer together than this go to Zepto as one
const MOST = 40; // as many as the server takes in one go

/** "Couldn't add Paneer, Milk: sold out." Zepto's reason, with what it is about. */
function refusal(no: { e: Edit; why: string }[]): string {
  const by = new Map<string, string[]>();
  for (const { e, why } of no) by.set(why, [...(by.get(why) ?? []), (e.wanted ?? e.p.name).split(/,| \(/)[0]!]);
  return [...by].map(([why, names]) => `Couldn't add ${names.join(", ")}: ${why.replace(/^(?!Zepto)./, (c) => c.toLowerCase()).replace(/\.$/, "")}.`).join(" ");
}

class CartEdits {
  edits: Edits = {};
  error: string | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private sending: Promise<void> = Promise.resolve();
  private due = new Set<string>(); // waiting for their turn
  private done = new Map<string, number>(); // sent, and shown until the cart is read again
  private refused = new Set<string>(); // the last change to it didn't go in
  private refusals = 0; // how many times Zepto said no
  private taps = 0;
  private subs = new Set<() => void>();
  constructor(private readonly household: string, private readonly qc: QueryClient) {}

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
  private show(edits: Edits, error = this.error) {
    this.edits = edits;
    this.error = error;
    this.version = { edits, error };
    this.subs.forEach((f) => f());
  }
  version: { edits: Edits; error: string | null } = { edits: this.edits, error: null };

  set(p: EditProduct, n: number, more: More = {}) {
    const id = p.variantId;
    const was = this.edits[id]; // tapped again before Zepto answered: still for the same thing on the list
    const swap = more.swap ?? was?.swap;
    const edit: Edit = { n, p, row: more.row ?? was?.row, wanted: more.wanted ?? was?.wanted, ...(swap && swap !== id ? { swap } : {}), at: ++this.taps };
    this.show({ ...this.edits, [id]: edit }, null);
    this.done.delete(id);
    this.refused.delete(id);
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => void this.send(id), WAIT));
  }

  /** Another pack in place of the one in the cart. The old one stays until Zepto has taken the new one. */
  swap(old: EditProduct, p: EditProduct, n: number, more: Omit<More, "swap">) {
    let from = old.variantId;
    if (this.timers.has(from)) {
      // Zepto hasn't heard of that one yet: it is left out, and what was there before it is what goes.
      clearTimeout(this.timers.get(from));
      this.timers.delete(from);
      const { [from]: unsent, ...rest } = this.edits;
      this.edits = rest;
      from = unsent?.swap ?? from;
    }
    this.set(p, n, { ...more, swap: from });
  }

  /** Everything still waiting goes to Zepto now; resolves when Zepto has answered all of it. False if any of it was refused. */
  async flush(): Promise<boolean> {
    const before = this.refusals;
    if (this.error) this.show(this.edits, null); // about an earlier change, already gone from the cart shown
    for (const id of [...this.timers.keys()]) void this.send(id);
    await this.sending;
    return this.refusals === before;
  }

  /** Is it in the cart now, after `flush`: not refused, and not taken out again meanwhile? */
  landed = (id: string) => !this.refused.has(id) && (this.edits[id] ? this.edits[id].n > 0 : Boolean(this.lineOf(id)));

  private send(id: string): Promise<void> {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.due.add(id);
    return (this.sending = this.sending.then(() => this.sendDue()));
  }

  /** Everything due by now, in one go: "Add all 8" is one trip to Zepto, not eight. */
  private async sendDue() {
    if (!this.due.size) return; // went along with the turn before
    const edits = [...this.due].map((id) => this.edits[id]).filter((e): e is Edit => e !== undefined && this.done.get(e.p.variantId) !== e.n);
    this.due.clear();
    const added = edits.filter((e) => e.n > 0 && !e.swap && (e.row || !this.line(e)));
    const alone = added.length > 1 ? edits.filter((e) => !added.includes(e)) : edits;
    for (let i = 0; added.length > 1 && i < added.length; i += MOST) await this.many(added.slice(i, i + MOST));
    for (const e of alone) await this.one(e);
    // The cart is read again once, after the last change, not after each.
    if (!this.due.size) await this.settle();
  }

  private async many(es: Edit[]) {
    const r = await zeptoTap<{ failed?: { variant: string; error: string }[] }>(this.household, "put_many", { items: es.map((e) => this.put(e)) });
    // A server from before "several at once": one by one.
    if (!r.ok && /doesn't know that button/.test(r.error)) {
      for (const e of es) await this.one(e);
      return;
    }
    if (!r.ok) return this.refuse(es, r.code === "zepto" ? refusal(es.map((e) => ({ e, why: r.error }))) : r.error);
    const why = new Map((r.failed ?? []).map((f) => [f.variant, f.error]));
    const no = es.flatMap((e) => (why.has(e.p.variantId) ? [{ e, why: why.get(e.p.variantId)! }] : []));
    for (const e of es) if (!why.has(e.p.variantId)) this.done.set(e.p.variantId, e.n);
    if (no.length) this.refuse(no.map((x) => x.e), refusal(no));
  }

  private async one(e: Edit) {
    const r = await this.tell(e);
    if (r.ok) this.done.set(e.p.variantId, e.n);
    else this.refuse([e], e.n > 0 && r.code === "zepto" ? refusal([{ e, why: r.error }]) : r.error);
  }

  /** It didn't go in: the cart goes back to what Zepto has, unless it was tapped again since. */
  private refuse(es: Edit[], why: string) {
    this.refusals++;
    const still = es.filter((e) => this.edits[e.p.variantId] === e);
    still.forEach((e) => this.refused.add(e.p.variantId));
    this.show(Object.fromEntries(Object.entries(this.edits).filter(([, e]) => !still.includes(e))), why);
  }

  private lineOf = (id: string) => this.qc.getQueryData<ZeptoFacts>(["zepto", this.household])?.lines.find((l) => l.variant_id === id);
  private line = (e: Edit) => this.lineOf(e.p.variantId);

  private put(e: Edit) {
    const { bought, ...product } = e.p;
    return { product: { ...product, ...(bought ? { why: "Bought before" } : {}) }, quantity: e.n, wanted: e.wanted ?? this.line(e)?.wanted ?? e.p.name, list_row: e.row?.id ?? undefined, item_id: e.row?.itemId ?? null };
  }

  private async tell(e: Edit) {
    const line = this.line(e);
    const old = e.swap ? this.lineOf(e.swap) : undefined;
    const drop = () => zeptoTap(this.household, "remove", { variant: e.swap });
    if (e.n <= 0) {
      if (e.swap) await drop();
      return zeptoTap(this.household, "remove", { line: line?.id, variant: e.p.variantId });
    }
    // Zepto takes the old pack out and the new one in together, or neither.
    if (e.swap) {
      const r = await zeptoTap(this.household, "put", { ...this.put(e), line: old?.id });
      return r.ok && !old ? drop() : r;
    }
    if (line && !e.row) return zeptoTap(this.household, "qty", { line: line.id, quantity: e.n });
    return zeptoTap(this.household, "put", this.put(e));
  }

  private async settle() {
    await Promise.all([this.qc.invalidateQueries({ queryKey: ["zepto"] }), this.qc.invalidateQueries({ queryKey: ["facts"] })]);
    // Nothing newer was tapped meanwhile: the cart Zepto confirmed is the one to show.
    const left = Object.fromEntries(Object.entries(this.edits).filter(([id, e]) => this.done.get(id) !== e.n));
    for (const id of [...this.done.keys()]) if (!left[id]) this.done.delete(id);
    this.show(left);
  }
}

const homes = new Map<string, CartEdits>();
function editsFor(household: string, qc: QueryClient): CartEdits {
  let e = homes.get(household);
  if (!e) homes.set(household, (e = new CartEdits(household, qc)));
  return e;
}

/** The cart as the person sees it: Zepto's lines with what was just tapped on top. */
export function useCartEdits(household: string, lines: ZeptoLine[]) {
  const store = editsFor(household, useQueryClient());
  const { edits, error } = useSyncExternalStore(store.subscribe, useCallback(() => store.version, [store]));
  return useMemo(() => {
    const byProduct = new Map(lines.map((l) => [l.variant_id, l]));
    // A pack that is being changed for another is no longer shown.
    const swapped = new Set(Object.values(edits).flatMap((e) => (e.swap && !((edits[e.swap]?.at ?? 0) > e.at) ? [e.swap] : [])));
    const qty = (id: string) => (swapped.has(id) ? 0 : (edits[id]?.n ?? byProduct.get(id)?.quantity ?? 0));
    const shown = lines.map((l) => ({ ...l, quantity: qty(l.variant_id) })).filter((l) => l.quantity > 0);
    /** Just added, and not a line of the cart yet. */
    const adding = Object.values(edits).filter((e) => e.n > 0 && !swapped.has(e.p.variantId) && !byProduct.has(e.p.variantId));
    return {
      qty,
      lines: shown,
      adding,
      count: [...shown, ...adding.map((e) => ({ quantity: e.n }))].reduce((n, l) => n + l.quantity, 0),
      total: shown.reduce((s, l) => s + l.quantity * l.price_paise, 0) + adding.reduce((s, e) => s + e.n * e.p.pricePaise, 0),
      pending: Object.keys(edits).length > 0,
      error,
      set: store.set.bind(store),
      swap: store.swap.bind(store),
      flush: () => store.flush(),
      landed: store.landed,
    };
  }, [store, edits, error, lines]);
}
