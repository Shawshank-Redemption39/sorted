// What the cook's side reads and sends.
// Reads: one call, cook_facts(), which the database limits to homes she said Haan for.
// Taps (Shuru, Ban gaya, what's missing, chhutti, Haan): the cook-app server function,
// which runs the same steps as the WhatsApp bot.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "../lib/data";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import type { CookFacts, CookHomeFacts, CookTap, HomeFacts, TapResult } from "../lib/engines";

// Her one-time WhatsApp login link lands on the app with this in the address. Kept here, not in
// CookSide, so the family's side can check for it without loading the cook's screens.
export const LOGIN_HASH = "#cook-login=";
export const isCookLoginLink = (hash: string) => hash.startsWith(LOGIN_HASH);

export function useCookFacts() {
  const { userId } = useSession();
  return useQuery({
    queryKey: ["cook-facts", userId],
    enabled: Boolean(userId),
    staleTime: (q) => (q.state.data ? 10_000 : 0), // "not signed in" is asked again each time, never remembered
    refetchInterval: (q) => (q.state.data ? 15_000 : false),
    refetchIntervalInBackground: false,
    queryFn: () => rpc<CookFacts | null>("cook_facts"),
  });
}

export function useRefreshCook() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["cook-facts"] });
}

export async function cookTap(tap: CookTap): Promise<TapResult> {
  const { data, error } = await supabase.functions.invoke("cook-app", { body: tap });
  if (error) throw error;
  return data as TapResult;
}

/** Her view of a home in the shape the shared rules (cooking days, meals of a day) expect. */
export function asHome(h: CookHomeFacts, now: string): HomeFacts {
  return {
    now,
    household: { ...h.household, house_code: "", setup_step: 3 },
    cook: { id: h.cook.id, name: h.cook.name ?? "", phone: null, consent_at: h.cook.consent_at },
    schedule: h.schedule,
    meals: h.meals,
    list: [],
    events: [],
    last_cook_message_at: null,
  };
}

// Which version of each meal's menu she last opened, to mark "menu badla".
const SEEN_KEY = "sorted-cook-seen-menus";
const readSeen = (): Record<string, string | null> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
  } catch {
    return {};
  }
};
export function markSeen(mealId: string, pickedAt: string | null) {
  if (!mealId) return;
  const seen = readSeen();
  seen[mealId] = pickedAt;
  const keys = Object.keys(seen);
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete seen[k];
  localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
}
export function changedSinceSeen(mealId: string, pickedAt: string | null): boolean {
  const seen = readSeen();
  return Boolean(mealId) && mealId in seen && seen[mealId] !== pickedAt;
}
