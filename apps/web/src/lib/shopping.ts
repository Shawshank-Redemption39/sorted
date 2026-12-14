// Shopping list, spending and alerts: reads straight from the tables (privacy rules apply),
// writes through the database functions.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { weekStart, type ListRow, type PriceMemory } from "./engines";
import { todayIST } from "./kitchen";

export function useList(householdId: string | undefined) {
  return useQuery({
    queryKey: ["list", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 15_000,
    queryFn: async (): Promise<ListRow[]> => {
      const { data, error } = await supabase
        .from("shopping_items")
        .select("id, item_id, custom_name, quantity, amount, why, source, bought, paid_inr, bought_at")
        .eq("household_id", householdId!)
        .or(`bought.eq.false,bought_at.gte.${new Date(Date.now() - 12 * 3600_000).toISOString()}`)
        .order("created_at");
      if (error) throw error;
      return data as ListRow[];
    },
  });
}

/** What this home paid for things before, newest first, for "about ₹" estimates. */
export function usePricesPaid(householdId: string | undefined) {
  return useQuery({
    queryKey: ["list", householdId, "paid"],
    enabled: Boolean(householdId),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PriceMemory[]> => {
      const { data, error } = await supabase
        .from("shopping_items")
        .select("item_id, quantity, paid_inr")
        .eq("household_id", householdId!)
        .eq("bought", true)
        .not("paid_inr", "is", null)
        .not("item_id", "is", null)
        .order("bought_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data as PriceMemory[];
    },
  });
}

export function useSpentThisWeek(householdId: string | undefined) {
  return useQuery({
    queryKey: ["spend", householdId],
    enabled: Boolean(householdId),
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase.from("spend").select("amount_inr").eq("household_id", householdId!).gte("date", weekStart(todayIST()));
      if (error) throw error;
      return (data ?? []).reduce((s, r) => s + Number(r.amount_inr), 0);
    },
  });
}

export interface AlertRow {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  seen_by: string[];
  created_at: string;
}

export function useAlerts(householdId: string | undefined) {
  return useQuery({
    queryKey: ["alerts", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<AlertRow[]> => {
      const { data, error } = await supabase
        .from("alerts")
        .select("id, kind, title, body, link, seen_by, created_at")
        .eq("household_id", householdId!)
        .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data as AlertRow[];
    },
  });
}

export const LIST_GROUPS: { id: string; title: string; sources: ListRow["source"][] }[] = [
  { id: "meal", title: "For meals", sources: ["meal"] },
  { id: "cook", title: "Cook said", sources: ["cook"] },
  { id: "low", title: "Running low", sources: ["running_out"] },
  { id: "daily", title: "Daily", sources: ["daily"] },
  { id: "manual", title: "Added by you", sources: ["manual"] },
];
