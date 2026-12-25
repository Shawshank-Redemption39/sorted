// Zepto ordering: what the screens read, and the taps they send to the server.
// The home's Zepto sign-in never comes to the app; the server keeps it locked.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { rpc } from "./data";
import { supabase } from "./supabase";
import type { ZeptoFacts, ZeptoProduct } from "./engines";

export function useZepto(householdId: string | null | undefined, fast = false) {
  return useQuery({
    queryKey: ["zepto", householdId],
    enabled: Boolean(householdId),
    refetchInterval: fast ? 4_000 : 20_000,
    refetchIntervalInBackground: false,
    queryFn: () => rpc<ZeptoFacts>("zepto_facts", { p_household: householdId }),
  });
}

export function useRefreshZepto() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["zepto"] }), qc.invalidateQueries({ queryKey: ["facts"] })]);
}

export type ZeptoAnswer<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

/** One tap, sent to the server with this phone's session. Never throws: a failure comes back as words. */
export async function zeptoTap<T = Record<string, unknown>>(household: string, action: string, more: Record<string, unknown> = {}): Promise<ZeptoAnswer<T>> {
  try {
    const { data, error } = await supabase.functions.invoke("zepto", { body: { household, action, ...more } });
    if (error) {
      const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
      return { ok: false, error: body?.error ?? "No internet right now, or Zepto isn't answering. Try again in a minute." };
    }
    return data as ZeptoAnswer<T>;
  } catch {
    return { ok: false, error: "No internet right now. Try again in a minute." };
  }
}

// ---------- Shelves kept on the phone ----------
// Groceries opens with the shelves the phone saw last, at once, and refreshes them quietly. Prices on
// a kept shelf can be a little old; the bill always reads Zepto's real cart before anyone pays.
const SHELVES = (household: string) => `sorted.shelves.v1.${household}`;
const KEEP = 12;
type Kept = Record<string, { at: number; products: unknown[] }>;
// Read from the phone's storage once: twelve full shelves are big, and Groceries asks on every letter typed.
const keptNow = new Map<string, Kept>();
const readKept = (household: string): Kept => {
  let kept = keptNow.get(household);
  if (!kept) {
    try {
      kept = JSON.parse(localStorage.getItem(SHELVES(household)) ?? "{}") as Kept;
    } catch {
      kept = {};
    }
    keptNow.set(household, kept);
  }
  return kept;
};
export function savedShelf<T>(household: string, q: string): { at: number; products: T[] } | undefined {
  return readKept(household)[q] as { at: number; products: T[] } | undefined;
}
export function saveShelf(household: string, q: string, products: unknown[]): void {
  const all = { ...readKept(household), [q]: { at: Date.now(), products } };
  const newest = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP);
  const kept: Kept = Object.fromEntries(newest);
  keptNow.set(household, kept);
  try {
    localStorage.setItem(SHELVES(household), JSON.stringify(kept));
  } catch {
    // The phone's storage is full: keep only this shelf.
    try {
      localStorage.setItem(SHELVES(household), JSON.stringify({ [q]: all[q] }));
    } catch {
      /* nothing kept; the shelf still shows */
    }
  }
}

/** A product on one of Zepto's shelves, as the Groceries tab, the cart's search and Swap all show it. */
export type ShopProduct = ZeptoProduct & { bought: boolean };
export const SHELF_FRESH = 10 * 60_000;
/** Zepto reads "Paneer" and "paneer" the same, so one search serves both. */
export const asQuery = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * One search on Zepto ("" is what the home bought before), the same for every screen, so what one
 * screen looked up the others show at once. A shelf the phone kept shows straight away and is asked
 * for again when it is over ten minutes old.
 */
export function shelfQuery(household: string, q: string) {
  const kept = savedShelf<ShopProduct>(household, q);
  return {
    queryKey: ["zepto-shop", household, q],
    staleTime: SHELF_FRESH,
    queryFn: async () => {
      const r = await zeptoTap<{ products: ShopProduct[] }>(household, "shop", { q });
      if (!r.ok) throw new Error(r.error);
      saveShelf(household, q, r.products);
      return r.products;
    },
    ...(kept ? { initialData: kept.products, initialDataUpdatedAt: kept.at } : {}),
  };
}

/** Things on shelves fetched in the last ten minutes that match every word typed: shown at once, while Zepto is asked. */
export function heldProducts(qc: QueryClient, household: string, q: string): ShopProduct[] {
  const words = asQuery(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const found = new Map<string, ShopProduct>();
  for (const s of qc.getQueryCache().findAll({ queryKey: ["zepto-shop", household] })) {
    if (Date.now() - s.state.dataUpdatedAt >= SHELF_FRESH) continue;
    for (const p of (s.state.data as ShopProduct[] | undefined) ?? []) {
      const name = ` ${p.name.toLowerCase()}`;
      if (p.inStock && words.every((w) => name.includes(` ${w}`))) found.set(p.variantId, p);
    }
  }
  return [...found.values()];
}

/** Fetch these searches ahead, five to a trip, so opening one shows it at once. Ones still fresh are skipped. */
export async function fetchAhead(qc: QueryClient, household: string, queries: string[], most = 15): Promise<void> {
  const fresh = (q: string) => {
    const k = savedShelf<ShopProduct>(household, q);
    // A shelf this phone kept under ten minutes ago needs no new trip.
    if (k && Date.now() - k.at < SHELF_FRESH && !qc.getQueryState(["zepto-shop", household, q])) qc.setQueryData(["zepto-shop", household, q], k.products, { updatedAt: k.at });
    const st = qc.getQueryState(["zepto-shop", household, q]);
    return st?.data !== undefined && Date.now() - st.dataUpdatedAt < SHELF_FRESH;
  };
  const qs = [...new Set(queries)].filter((q) => q && !fresh(q)).slice(0, most);
  for (let i = 0; i < qs.length; i += 5) {
    const r = await zeptoTap<{ shelves: { q: string; products: ShopProduct[] }[] }>(household, "shop", { qs: qs.slice(i, i + 5) });
    if (!r.ok || !Array.isArray(r.shelves)) return;
    for (const sh of r.shelves) {
      if (!fresh(sh.q)) qc.setQueryData(["zepto-shop", household, sh.q], sh.products);
      saveShelf(household, sh.q, sh.products);
    }
  }
}
