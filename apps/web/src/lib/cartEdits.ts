// Changes to the Zepto cart that show the moment they are tapped. Zepto takes a second or two to
// answer, so the screen shows what the person asked for, Zepto is told once for however many taps,
// and the cart Zepto confirmed takes over when it is back.
//
// Kept outside any one screen: something added in Groceries is already in the cart when it opens.
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ZeptoFacts, ZeptoLine, ZeptoProduct } from "./engines";
import { zeptoTap } from "./zepto";

export type EditProduct = Pick<ZeptoProduct, "variantId" | "storeProductId" | "name" | "brand" | "pack" | "pricePaise" | "image"> & Partial<ZeptoProduct> & { bought?: boolean };
/** The list row a product is bought for, or just what it is ("onion") when it isn't on the list yet. */
export type ForRow = { id: string | null; itemId: string | null };
export interface Edit {
  n: number; // how many the person asked for; 0 takes it out
  p: EditProduct;
  row?: ForRow;
  wanted?: string;
}
type Edits = Record<string, Edit>;

/** A line already in the cart, as a product, so the same buttons work on it. */
export const lineProduct = (l: ZeptoLine): EditProduct => ({ variantId: l.variant_id, storeProductId: l.store_product_id, name: l.product_name, brand: l.brand, pack: l.pack, pricePaise: l.price_paise, image: l.image });

const WAIT = 300; // taps closer together than this go to Zepto as one

class CartEdits {
  edits: Edits = {};
  error: string | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private sending: Promise<void> = Promise.resolve();
  private due = new Set<string>(); // waiting for their turn
  private done = new Map<string, number>(); // sent, and shown until the cart is read again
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

  set(p: EditProduct, n: number, more: { row?: ForRow; wanted?: string } = {}) {
    const id = p.variantId;
    this.show({ ...this.edits, [id]: { n, p, ...more } }, null);
    this.done.delete(id);
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => void this.send(id), WAIT));
  }

  /** Everything still waiting goes to Zepto now; resolves when Zepto has all of it. False if something was refused. */
  async flush(): Promise<boolean> {
    for (const id of [...this.timers.keys()]) void this.send(id);
    await this.sending;
    return this.error === null;
  }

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
    const added = edits.filter((e) => e.n > 0 && (e.row || !this.line(e)));
    const calls = added.length > 1 ? [added, ...edits.filter((e) => !added.includes(e)).map((e) => [e])] : edits.map((e) => [e]);
    for (const es of calls) {
      const r = await (es.length > 1 ? zeptoTap(this.household, "put_many", { items: es.map((e) => this.put(e)) }) : this.tell(es[0]!));
      if (!r.ok) this.show(this.edits, r.error);
      for (const e of es) this.done.set(e.p.variantId, e.n);
    }
    // The cart is read again once, after the last change, not after each.
    if (!this.due.size) await this.settle();
  }

  private line = (e: Edit) => this.qc.getQueryData<ZeptoFacts>(["zepto", this.household])?.lines.find((l) => l.variant_id === e.p.variantId);

  private put(e: Edit) {
    const { bought, ...product } = e.p;
    return { product: { ...product, ...(bought ? { why: "Bought before" } : {}) }, quantity: e.n, wanted: e.wanted ?? this.line(e)?.wanted ?? e.p.name, list_row: e.row?.id ?? undefined, item_id: e.row?.itemId ?? null };
  }

  private tell(e: Edit) {
    const line = this.line(e);
    if (e.n <= 0) return zeptoTap(this.household, "remove", { line: line?.id, variant: e.p.variantId });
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
    const qty = (id: string) => edits[id]?.n ?? byProduct.get(id)?.quantity ?? 0;
    const shown = lines.map((l) => ({ ...l, quantity: qty(l.variant_id) })).filter((l) => l.quantity > 0);
    /** Just added, and not a line of the cart yet. */
    const adding = Object.values(edits).filter((e) => e.n > 0 && !byProduct.has(e.p.variantId));
    return {
      qty,
      lines: shown,
      adding,
      count: [...shown, ...adding.map((e) => ({ quantity: e.n }))].reduce((n, l) => n + l.quantity, 0),
      total: shown.reduce((s, l) => s + l.quantity * l.price_paise, 0) + adding.reduce((s, e) => s + e.n * e.p.pricePaise, 0),
      pending: Object.keys(edits).length > 0,
      error,
      set: store.set.bind(store),
      flush: () => store.flush(),
    };
  }, [store, edits, error, lines]);
}
