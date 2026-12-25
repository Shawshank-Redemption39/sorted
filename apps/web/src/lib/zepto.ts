// Zepto ordering: what the screens read, and the taps they send to the server.
// The home's Zepto sign-in never comes to the app; the server keeps it locked.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { rpc } from "./data";
import { supabase } from "./supabase";
import type { ZeptoFacts, ZeptoProduct } from "./engines";

export function useZepto(householdId: string | null | undefined, fast = false) {
  return useQuery({
    queryKey: ["zepto", householdId],
    enabled: Boolean(householdId),
    refetchOnMount: "always", // back from Zepto's sign-in, what the phone kept still says "not connected"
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
const KEEP = 45;
/** Of an aisle or a search the phone keeps this many, and of a search for one thing on the list, a few. */
const LONG = 40;
const SHORT = 12;
type KeptShelf = { at: number; products: ShopProduct[]; part?: boolean };
type Kept = Record<string, KeptShelf>;
// Read from the phone's storage once: the shelves are big, and Groceries asks on every letter typed.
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
/** `part`: there was more on it than the phone keeps, so opening it asks Zepto again. */
function saveShelves(household: string, shelves: { q: string; products: ShopProduct[] }[], most: number): void {
  const at = Date.now();
  const all = { ...readKept(household) };
  for (const { q, products } of shelves) all[q] = { at, products: products.slice(0, most), ...(products.length > most ? { part: true } : {}) };
  const kept: Kept = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
  keptNow.set(household, kept);
  try {
    localStorage.setItem(SHELVES(household), JSON.stringify(kept));
  } catch {
    // The phone's storage is full: keep only what the home bought before.
    try {
      localStorage.setItem(SHELVES(household), JSON.stringify({ "": kept[""] }));
    } catch {
      /* nothing kept; the shelf still shows */
    }
  }
}

const SHELVES_AT = (household: string) => `sorted.shelves.at.${household}`;
/** Another address is another Zepto store: the prices kept from the old one go, and are asked for again. */
export function forgetShelves(qc: QueryClient, household: string): void {
  era++;
  asking.clear();
  keptNow.set(household, {});
  qc.removeQueries({ queryKey: ["zepto-shop", household] });
  try {
    localStorage.removeItem(SHELVES(household));
    localStorage.removeItem(SHELVES_AT(household));
  } catch {
    /* nothing was kept */
  }
}
/** The same when the address was changed on another phone. */
export function shelvesAt(qc: QueryClient, household: string, address: string): void {
  try {
    const was = localStorage.getItem(SHELVES_AT(household));
    if (was === address) return;
    if (was !== null) forgetShelves(qc, household);
    localStorage.setItem(SHELVES_AT(household), address);
  } catch {
    /* a phone that can't remember kept no shelves either */
  }
}
let era = 0; // goes up with the address: an answer about the old one is not kept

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
  const kept = readKept(household)[q];
  return {
    queryKey: ["zepto-shop", household, q],
    staleTime: SHELF_FRESH,
    queryFn: async () => {
      const at = era;
      const r = await zeptoTap<{ products: ShopProduct[] }>(household, "shop", { q });
      if (!r.ok) throw new Error(r.error);
      if (at === era) saveShelves(household, [{ q, products: r.products }], LONG);
      return r.products;
    },
    ...(kept ? { initialData: kept.products, initialDataUpdatedAt: kept.part ? 0 : kept.at } : {}),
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

const asking = new Set<string>(); // searches on their way, so two screens never ask for the same one

/**
 * Fetch these searches ahead, five to a trip, so opening one shows it at once. Ones still fresh, or
 * already on their way, are skipped. Answers with Zepto's words when it couldn't.
 */
export async function fetchAhead(qc: QueryClient, household: string, queries: string[], keep: "aisle" | "thing" = "thing"): Promise<string | null> {
  const id = (q: string) => `${household}|${q}`;
  const fresh = (q: string) => {
    const k = readKept(household)[q];
    // A shelf this phone kept under ten minutes ago needs no new trip.
    if (k && Date.now() - k.at < SHELF_FRESH) return true;
    const st = qc.getQueryState(["zepto-shop", household, q]);
    return st?.data !== undefined && Date.now() - st.dataUpdatedAt < SHELF_FRESH;
  };
  const qs = [...new Set(queries)].filter((q) => q && !asking.has(id(q)) && !fresh(q));
  qs.forEach((q) => asking.add(id(q)));
  const at = era;
  try {
    for (let i = 0; i < qs.length; i += 5) {
      const r = await zeptoTap<{ shelves: { q: string; products: ShopProduct[] }[] }>(household, "shop", { qs: qs.slice(i, i + 5) });
      if (at !== era) return null;
      if (!r.ok) return r.error;
      for (const sh of r.shelves) qc.setQueryData(["zepto-shop", household, sh.q], sh.products);
      saveShelves(household, r.shelves, keep === "aisle" ? LONG : SHORT);
    }
    return null;
  } finally {
    if (at === era) qs.forEach((q) => asking.delete(id(q)));
  }
}

const dataOf = (results: { data: ShopProduct[] | undefined }[]) => results.map((r) => r.data);

/**
 * What Zepto has for each of these searches, all together: from the phone at once, then asked for
 * again quietly when it is old. A search still on its way is not in the answer.
 */
export function useShelves(household: string, queries: string[], keep: "aisle" | "thing" = "thing", on = true): { of: (q: string) => ShopProduct[] | undefined; failed: string | null; retry: () => void } {
  const qc = useQueryClient();
  const [failed, setFailed] = useState<string | null>(null);
  const key = on ? [...new Set(queries)].filter(Boolean).join("|") : "";
  const qs = useMemo(() => (key ? key.split("|") : []), [key]);
  const retry = useCallback(() => {
    if (qs.length) void fetchAhead(qc, household, qs, keep).then(setFailed);
  }, [qc, household, qs, keep]);
  useEffect(() => {
    retry();
    // Back on the app after a while: old prices are asked for again.
    const back = () => document.visibilityState === "visible" && retry();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [retry]);
  const data = useQueries({ queries: qs.map((q) => ({ ...shelfQuery(household, q), enabled: false })), combine: dataOf });
  return useMemo(() => {
    const byQuery = new Map(qs.map((q, i) => [q, data[i]]));
    return { of: (q: string) => byQuery.get(q), failed, retry };
  }, [qs, data, failed, retry]);
}
