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
