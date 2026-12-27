// What the Groceries tab knows and can do, worked out once for all its pages: what the cook asked for,
// the rest of the list, what may be finished at home, which pack on Zepto each of them is, and the
// cart. Every tap shows at once; the saving happens behind it (lib/cartEdits.ts, lib/kitchenSay.ts).
//
// A home that isn't on Zepto uses the same page: things go on the shopping list, with no prices.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ToastMsg } from "../../components/ui";
import { lineProduct, useCartEdits, type EditProduct } from "../../lib/cartEdits";
import { rpc, useCatalog, useKitchen, useRefreshFacts, useRefreshKitchen } from "../../lib/data";
import { asUsualKind, brandOf, isItem, kindOf, kindOfProduct, kindsFor, likelyFinished, NOT_A_NAME, plainProduct, rankProducts, searchGroups, usualKey, zeptoQuery, type HomeFacts, type ListRow, type Ranked, type WallItem, type Wanted, type ZeptoFacts } from "../../lib/engines";
import { useKitchenSay } from "../../lib/kitchenSay";
import { friendlyError } from "../../lib/supabase";
import { asQuery, shelfQuery, shelvesAt, useRefreshZepto, useShelves, zeptoTap, type ShopProduct } from "../../lib/zepto";

export interface Thing {
  key: string;
  item_id: string | null;
  name: string; // as the page shows it: "Atta"
  shelf: string | null;
  want: Wanted; // as Zepto is asked for it, with the kind this home buys: "Milk, full cream"
  row?: ListRow;
  tag?: "low" | "finished";
}

export type Pick =
  | { state: "off" } // no Zepto here
  | { state: "wait" } // Zepto is being asked
  | { state: "none" } // Zepto has none
  | { state: "ok"; p: EditProduct; line: string; brand: string | null; more: boolean }; // `more`: there is another pack or kind to choose

/** Every aisle, what Sorted types into Zepto's search for it, and what is drawn until its photos are here. */
export const AISLES: { key: string; name: string; q: string; item: string | null; shelf: string }[] = [
  { key: "vegetables", name: "Vegetables", q: "fresh vegetables", item: "tomato", shelf: "vegetables" },
  { key: "fruits", name: "Fruits", q: "fresh fruits", item: "apple", shelf: "fruits" },
  { key: "milk", name: "Milk and curd", q: "milk curd", item: "milk", shelf: "dairy" },
  { key: "atta", name: "Atta and rice", q: "atta rice", item: "atta", shelf: "grains" },
  { key: "dal", name: "Dal", q: "dal", item: null, shelf: "dals" },
  { key: "meat", name: "Meat and fish", q: "chicken mutton fish", item: "chicken", shelf: "meat_fish" },
  { key: "oil", name: "Oil and ghee", q: "cooking oil ghee", item: null, shelf: "oils" },
  { key: "masala", name: "Masala", q: "masala", item: null, shelf: "masalas" },
  { key: "eggs", name: "Eggs", q: "eggs", item: "egg", shelf: "dairy" },
  { key: "bread", name: "Bread", q: "bread", item: null, shelf: "bakery" },
  { key: "snacks", name: "Snacks", q: "snacks", item: null, shelf: "packaged" },
  { key: "cleaning", name: "Cleaning", q: "cleaning", item: null, shelf: "cleaning" },
];
const UNDO_MS = 6500; // a little longer than the line with Undo stays (useToast)
/** The aisles of a home: no meat for one that eats none. */
export const aislesFor = (f: HomeFacts) => AISLES.filter((a) => a.key !== "meat" || !f.household.diet || f.household.diet === "nonveg");

const upper = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** "Wheat flour (atta)" is Atta to everyone at home; "Moong dal (yellow)" is not Yellow. Other notes in brackets are left out, and so is the kind. */
export const homeName = (name: string) => {
  const word = /\((\p{L}+)\)/u.exec(name)?.[1];
  return word && !NOT_A_NAME.has(word.toLowerCase()) ? upper(word) : name.replace(/ \(.*\)$/, "").split(",")[0]!.trim();
};
export const keyOf = (x: { item_id: string | null; name: string }) => x.item_id ?? x.name.toLowerCase();
/** "Toned, 500 ml": the kind when there are kinds, else just the pack. */
export const packLine = (item: string | null, p: { name: string; pack: string | null }) => [kindOfProduct(item, p.name)?.label.replace(/\s*\(.*\)$/, ""), p.pack].filter(Boolean).join(", ");

/** Zepto's packs of a thing, the one Sorted would buy first; what isn't it, or is sold out, is marked so. */
export function packsOf(want: Wanted, shelf: ShopProduct[], z: ZeptoFacts, bought: ReadonlySet<string>): Ranked[] {
  const always = z.usuals?.[usualKey(want)] ?? (want.item_id ? z.usuals?.[want.item_id] : undefined);
  return rankProducts(want, shelf, always && shelf.some((p) => p.variantId === always && p.inStock) ? new Set([always]) : bought);
}

/** What to look up for everything like a product: its thing in every kind ("chicken"), or its own plain name. */
export function shelfOf(shop: { items: Shop["items"] }, id: string | null, p: { name: string; brand?: string | null }): string {
  const item = id ? shop.items.get(id) : undefined;
  if (!item) return asQuery(plainProduct(p));
  return kindsFor(item.id) ? homeName(item.name).toLowerCase() : zeptoQuery({ item_id: item.id, name: item.name });
}

/** Zepto's products as this home would want them: what it buys, more of that brand, the rest. `text`: the words typed, for what Sorted doesn't know. */
export function groupsOf(shop: { items: Shop["items"]; before: Shop["before"]; isBought: Shop["isBought"] }, id: string | null, found: ShopProduct[], text = "") {
  const item = id ? shop.items.get(id) : undefined;
  const typed = asQuery(text).split(" ");
  const isIt = (p: { name: string }) => (item ? isItem(item, p) : typed.every((w) => ` ${p.name.toLowerCase()}`.includes(` ${w}`)));
  return searchGroups(found, shop.before, { bought: shop.isBought, isIt, thing: item ? [item.name, ...item.names] : [text] });
}

export type Shop = ReturnType<typeof useShop>;

/** `lists`: false when only searching and looking, so Zepto isn't asked about the whole list. */
export function useShop(f: HomeFacts, z: ZeptoFacts, show: (t: ToastMsg) => void, lists = true) {
  const household = f.household.id;
  const linked = z.connected && !z.needs_signin && z.has_address;
  const qc = useQueryClient();
  useState(() => linked && shelvesAt(qc, household, z.address_label ?? "")); // before any shelf is read
  const refresh = useRefreshFacts();
  const refreshKitchen = useRefreshKitchen();
  const catalog = useCatalog().data;
  const kitchen = useKitchen(household);
  const cart = useCartEdits(household, z.lines);
  const sorry = useCallback((why: string) => show({ text: why }), [show]);
  const { said, say } = useKitchenSay(household, sorry);
  useEffect(() => {
    if (cart.error) sorry(cart.error);
  }, [cart.error, sorry]);

  const items = useMemo(() => new Map((catalog?.items ?? []).map((i) => [i.id, i])), [catalog]);
  const past = useQuery({ ...shelfQuery(household, ""), enabled: linked }).data;
  const bought = useMemo(() => new Set((past ?? []).map((p) => p.variantId)), [past]);

  // Everything bought from Zepto: what it says was bought before, and what was paid for through Sorted.
  const paid = useMemo(() => z.orders.flatMap((o) => o.items), [z.orders]);
  const before = useMemo(() => [...(past ?? []), ...paid.map((i) => ({ name: i.name, brand: null, pack: i.pack }))], [past, paid]);
  const same = useMemo(() => new Set(paid.map((i) => `${i.name}|${i.pack ?? ""}`)), [paid]);
  const isBought = useCallback((p: { variantId: string; name: string; pack: string | null }) => bought.has(p.variantId) || same.has(`${p.name}|${p.pack ?? ""}`), [bought, same]);
  const refreshZepto = useRefreshZepto();
  /** "Always buy this one", or not any more. */
  const always = async (t: Thing, wanted: string, p: EditProduct, on: boolean) => {
    const r = await zeptoTap(household, "always", { item_id: t.item_id, wanted, variant: p.variantId, name: p.name, on });
    if (!r.ok) sorry(r.error);
    await refreshZepto();
  };

  const thing = useCallback(
    (x: { item_id: string | null; name: string }, row?: ListRow): Thing => {
      const item = x.item_id ? items.get(x.item_id) : undefined;
      const want = asUsualKind({ item_id: x.item_id, name: x.name, names: item?.names, price_per: item?.price_per }, z.usuals ?? {}, past ?? []);
      return { key: keyOf(x), item_id: x.item_id, name: homeName(x.name), shelf: item?.shelf ?? null, want, row, tag: row && (row.status === "low" ? "low" : "finished") };
    },
    [items, z.usuals, past],
  );

  // ---- The list. What the cook asked for stays under their name after it is approved, until it is bought. ----
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set()); // taken off a moment ago
  const open = f.list.filter((r) => !r.bought_at && !r.ordered && !gone.has(r.id));
  const onList = new Set(open.map(keyOf));

  // ---- What may be finished: chosen once when the page opens, so nothing moves under a thumb. ----
  // What the phone remembered shows at once; the first fresh answer may still change it, if it comes
  // before anyone could have reached for a tile.
  const once = useRef<{ items: WallItem[]; empty: boolean; first: boolean; fresh: boolean } | null>(null);
  const [opened] = useState(() => Date.now());
  const touched = useRef(false);
  const tookOff = useRef(new Set<string>()); // taken off the list on this visit: never a guess, so Undo has its place on the list back
  const fresh = kitchen.isFetchedAfterMount;
  if (catalog && (kitchen.data || kitchen.isError) && (!once.current || (fresh && !once.current.fresh && !touched.current && Date.now() - opened < 1500))) {
    const none = { eaters: 0, events: [], items: [], needs: [] };
    once.current = {
      items: likelyFinished(kitchen.data ?? none, catalog.items, f.household, new Date(), new Set([...onList, ...tookOff.current])),
      empty: !open.length,
      first: !f.list.length && !z.orders.length && !z.lines.length,
      fresh,
    };
  }
  const wall = once.current;
  const onWall = new Set(wall?.items.map((w) => w.key));
  const asks = open.filter((r) => r.source === "cook").map((r) => thing(r, r));
  const list = open.filter((r) => r.source !== "cook" && !onWall.has(keyOf(r))).map((r) => thing(r, r));
  const finished = (wall?.items ?? []).map((w) => thing(w));

  // ---- Which pack each one is. The list comes first, then the wall, then the aisles behind it. ----
  const things = [...asks, ...list, ...finished];
  const shelves = useShelves(household, things.map((t) => zeptoQuery(t.want)), "thing", lists && linked && Boolean(past && catalog));
  const ready = things.every((t) => shelves.of(zeptoQuery(t.want)) !== undefined);
  const aisles = useShelves(household, aislesFor(f).map((a) => a.q), "aisle", lists && linked && (ready || shelves.failed !== null));
  const [chosen, setChosen] = useState<Record<string, EditProduct>>({}); // another pack than the one Sorted picked

  /** Is this product the thing, going by its name? For what was added from an aisle or a search, which says only what it is. */
  const known = useRef(new Map<string, boolean>());
  const isIt = (t: Thing, p: EditProduct) => {
    const key = `${t.key}|${t.want.name}|${p.variantId}`;
    let yes = known.current.get(key);
    if (yes === undefined) known.current.set(key, (yes = rankProducts(t.want, [{ ...p, mrpPaise: null, inStock: true, isAd: false }])[0]!.fits));
    return yes;
  };

  /** The line of the cart a thing is in, if it is. */
  const inCart = (t: Thing): { p: EditProduct; n: number } | null => {
    const l = cart.lines.find((x) => (t.row && x.list_row === t.row.id) || (t.item_id && x.item_id === t.item_id));
    if (l) return { p: lineProduct(l), n: l.quantity };
    const e = cart.adding.find((x) => (t.row && x.row?.id === t.row.id) || (t.item_id && x.row?.itemId === t.item_id));
    if (e) return { p: e.p, n: e.n };
    const loose = cart.lines.find((x) => !x.list_row && !x.item_id && isIt(t, lineProduct(x)));
    if (loose) return { p: lineProduct(loose), n: loose.quantity };
    const coming = cart.adding.find((x) => !x.row?.id && !x.row?.itemId && isIt(t, x.p));
    return coming ? { p: coming.p, n: coming.n } : null;
  };

  /** What a thing looks like now: its pack, and how many are in the cart. `shelf`: where to look when it isn't on this page. */
  const seen = (t: Thing, shelf = shelves.of(zeptoQuery(t.want))): { pick: Pick; n: number } => {
    if (!linked) return { pick: { state: "off" }, n: 0 };
    const has = inCart(t);
    const fits = shelf && packsOf(t.want, shelf, z, bought).filter((p) => p.fits);
    const p = has?.p ?? chosen[t.key] ?? fits?.[0];
    if (!p) return { pick: { state: shelf || shelves.failed ? "none" : "wait" }, n: 0 };
    return { pick: { state: "ok", p, line: packLine(t.item_id, p), brand: brandOf(p, [t.want.name, ...(t.want.names ?? [])]), more: (fits?.length ?? 0) > 1 || Boolean(kindsFor(t.item_id)) }, n: has?.n ?? 0 };
  };

  // ---- Taps ----
  /** Adding never takes away: as many as are in the cart already, or more. */
  const put = (t: Thing, p: EditProduct, n: number) => cart.set({ ...p, bought: bought.has(p.variantId) }, Math.max(n, cart.qty(p.variantId)), { row: { id: t.row?.id ?? null, itemId: t.item_id }, wanted: t.want.name });

  /** The family's yes to what the cook asked for. */
  const [yes, setYes] = useState<ReadonlySet<string>>(new Set());
  const isYes = (t: Thing) => !t.row?.waiting || yes.has(t.row.id);
  /** Shown at once. `when`: which of them it is still for, once the cart has answered. */
  const approve = async (ts: Thing[], when?: () => Promise<Thing[]>) => {
    const rows = (xs: Thing[]) => xs.flatMap((t) => (t.row?.waiting ? [t.row.id] : []));
    const asked = rows(ts.filter((t) => !isYes(t)));
    if (!asked.length) return;
    const takeBack = (ids: string[]) => setYes((y) => new Set([...y].filter((id) => !ids.includes(id))));
    setYes((y) => new Set([...y, ...asked]));
    try {
      const still = when ? rows(await when()) : asked;
      takeBack(asked.filter((id) => !still.includes(id)));
      if (!still.length) return;
      await rpc("approve_cook_items", { p_household: household, p_rows: still });
      await refresh();
    } catch (e) {
      takeBack(asked);
      sorry(friendlyError(e));
    }
  };

  // Leaving the page takes the Undo away too.
  const leaving = useRef(new Set<() => void>());
  useEffect(() => () => leaving.current.forEach((go) => go()), []);
  const undoGone = () => new Promise<void>((go) => (leaving.current.add(go), setTimeout(go, UNDO_MS)));

  /** Into the cart, and with it the yes to the cook's ask: only for what Zepto took and nobody has undone. */
  const add = (now: { t: Thing; p: EditProduct }[], undo = false) => {
    now.forEach(({ t, p }) => put(t, p, 1));
    void approve(now.map((x) => x.t), async () => {
      await cart.flush();
      // Said for good only when the Undo on the screen has gone.
      if (undo) await undoGone().then(cart.flush);
      return now.filter((x) => cart.landed(x.p.variantId)).map((x) => x.t);
    });
  };

  /** All of these, each as the pack it shows. Undo takes out what this tap put in. */
  const addAll = (ts: Thing[]) => {
    const now = ts.flatMap((t) => {
      const s = seen(t);
      return s.pick.state === "ok" && !s.n ? [{ t, p: s.pick.p }] : [];
    });
    add(now, now.length > 1);
    if (now.length > 1) show({ text: `Added ${now.length} things`, action: { label: "Undo", run: () => now.forEach(({ p }) => cart.set(p, 0)) } });
  };

  const setQty = (t: Thing, n: number) => {
    const has = inCart(t);
    if (has) cart.set(has.p, n);
  };

  /** Another pack or kind: the one in the cart is changed for it, and stays if Zepto refuses. */
  const choose = (t: Thing, p: EditProduct) => {
    setChosen((c) => ({ ...c, [t.key]: p }));
    const has = inCart(t);
    if (!has || has.p.variantId === p.variantId) return;
    cart.swap(has.p, { ...p, bought: bought.has(p.variantId) }, Math.max(has.n, cart.qty(p.variantId)), { row: { id: t.row?.id ?? null, itemId: t.item_id }, wanted: t.want.name });
  };

  // Finished: on the shopping list, and with Zepto in the cart too. Tapping it again takes both back.
  const isOut = (t: Thing) => (said[t.key] ? said[t.key] === "out" : onList.has(t.key));
  const early = useRef(new Set<string>()); // tapped before Zepto had answered with the pack
  const toggle = (t: Thing) => {
    const s = seen(t);
    const on = s.pick.state === "ok" ? s.n > 0 : isOut(t);
    touched.current = true;
    early.current.delete(t.key);
    if (on) setQty(t, 0);
    else if (s.pick.state === "ok") put(t, s.pick.p, 1);
    else if (s.pick.state === "wait") early.current.add(t.key);
    say(t, on ? "have" : "out");
  };
  useEffect(() => {
    for (const t of finished) {
      if (!early.current.has(t.key)) continue;
      const s = seen(t);
      if (s.pick.state === "wait") continue;
      early.current.delete(t.key);
      if (s.pick.state === "ok" && !s.n) put(t, s.pick.p, 1);
    }
  });

  /** Off the list, at once; back with a word when it couldn't be saved, or when they tap Undo. */
  const takeOff = async (t: Thing, fn: "remove_from_list" | "mark_bought", words: string) => {
    const id = t.row!.id;
    tookOff.current.add(t.key);
    const back = () => setGone((g) => new Set([...g].filter((x) => x !== id)));
    setGone((g) => new Set(g).add(id));
    const saved = (async () => await rpc(fn, { p_row: id }))();
    const undo = async () => {
      // Not saved: it is back on the list already, with a word about why.
      if (!(await saved.then(() => true, () => false))) return;
      if (fn === "mark_bought") await rpc("unmark_bought", { p_row: id });
      else await rpc("add_to_list", { p_household: household, p_items: [{ item_id: t.item_id, name: t.row!.name }] });
      void refreshKitchen();
      await refresh();
      back();
    };
    show({ text: words, action: { label: "Undo", run: () => void undo().catch((e) => sorry(friendlyError(e))) } });
    try {
      await saved;
      if (fn === "mark_bought") void refreshKitchen();
      await refresh();
    } catch (e) {
      back();
      sorry(friendlyError(e));
    }
  };

  const addToList = async (xs: { item_id: string | null; name: string }[], words?: string, instead: string[] = []) => {
    if (words) show({ text: words });
    try {
      // The new row first: if that fails, what the cook asked for is still there.
      if (xs.length) await rpc("add_to_list", { p_household: household, p_items: xs });
      for (const id of instead) await rpc("remove_from_list", { p_row: id });
      await refresh();
      return true;
    } catch (e) {
      sorry(friendlyError(e));
      return false;
    }
  };

  const toBuy = new Set([...onList, ...Object.keys(said).filter((k) => said[k] === "out")]);
  for (const k of Object.keys(said)) if (said[k] === "have") toBuy.delete(k);

  return {
    f, z, household, linked, catalog, items, cart, past, bought, before, isBought, always, asks, list, wall, finished, shelves, aisles,
    toBuy, // everything on the shopping list, by key
    thing, seen, inCart, put, add, addAll, approve, isYes, setQty, choose, toggle, isOut, takeOff, addToList, say, show,
  };
}

/** The kind a want names, if any: which of "Which milk?" is on. */
export const kindOfWant = (t: Thing, p: { name: string } | undefined) => (p && kindOfProduct(t.item_id, p.name)) ?? kindOf(t.want);
