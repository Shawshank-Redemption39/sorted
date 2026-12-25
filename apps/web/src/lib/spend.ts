// What the home spent this month and who paid: one read, refreshed when someone adds a payment.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "./data";
import { addDays, ist, type HomeSpend, type IsoDate, type SpendPayment } from "./engines";
import { supabase } from "./supabase";

export function useSpend(householdId: string | null | undefined) {
  return useQuery({
    queryKey: ["spend", householdId],
    enabled: Boolean(householdId),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    queryFn: () => rpc<HomeSpend>("home_spend", { p_household: householdId }),
  });
}

export function useRefreshSpend() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["spend"] });
}

export const WHAT_WORDS: Record<string, string> = { groceries: "Groceries", vegetables: "Vegetables", milk: "Milk", gas: "Gas", other: "Something else" };

/** "Zepto order", "Rekha's salary", "Vegetables, from the market". */
export function paymentWords(p: SpendPayment, cook: string): string {
  if (p.kind === "zepto") return "Zepto order";
  if (p.kind === "cook") return `${cook}'s salary`;
  return `${WHAT_WORDS[p.what] ?? "Something else"}${p.note ? `, ${p.note}` : ""}`;
}

/** The days of a month the cook cooked here, counted as the salary counts them (private.pay_facts),
 *  and the day the cook was added: Sorted knows nothing about the days before it. */
export function useWorkedDays(householdId: string, month: IsoDate) {
  return useQuery({
    queryKey: ["facts", householdId, "worked-days", month], // under "facts", so a save refreshes it too
    queryFn: async (): Promise<{ since: IsoDate; days: IsoDate[] }> => {
      const [meals, link] = await Promise.all([
        supabase.from("meals").select("date, cooked_at, started_at, not_cooked_at").eq("household_id", householdId).gte("date", month).lt("date", addDays(month, 32).slice(0, 8) + "01"),
        supabase.from("links").select("created_at").eq("household_id", householdId).eq("status", "active").single(),
      ]);
      if (meals.error) throw meals.error;
      if (link.error) throw link.error;
      const since = ist(new Date(link.data.created_at)).date;
      const cooked = meals.data.filter((m) => m.date >= since && (m.cooked_at || (m.started_at && !m.not_cooked_at)));
      return { since, days: [...new Set(cooked.map((m) => m.date as IsoDate))] };
    },
  });
}
