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
  // "all": also while no screen shows it, so House is right the moment it opens.
  return () => qc.invalidateQueries({ queryKey: ["spend"], refetchType: "all" });
}

/** What someone may type as an amount: up to six digits, and paise if they want ("150.50"). The dot
 *  stays on the screen, so the digits after it never run on into the rupees. */
export const amountTyped = (s: string) => /^\d{0,6}(\.\d{0,2})?/.exec(s.replace(/[^\d.]/g, ""))![0];
/** The whole rupees in it: the paise are dropped. */
export const wholeRupees = (typed: string) => Math.floor(Number(typed) || 0);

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
    refetchInterval: 15_000, // like the facts: a meal cooked just now shows while House is open
    refetchIntervalInBackground: false,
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
