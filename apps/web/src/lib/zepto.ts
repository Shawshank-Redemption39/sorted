// Zepto ordering: what the screens read, and the taps they send to the server.
// The home's Zepto sign-in never comes to the app; the server keeps it locked.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "./data";
import { supabase } from "./supabase";
import type { ZeptoFacts } from "./engines";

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
