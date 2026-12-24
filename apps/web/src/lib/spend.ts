// What the home spent this month and who paid: one read, refreshed when someone adds a payment.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "./data";
import type { HomeSpend, SpendPayment } from "./engines";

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

/** "Groceries on Zepto", "Rekha's pay", "Vegetables · from the market". */
export function paymentWords(p: SpendPayment, cook: string): string {
  if (p.kind === "zepto") return "Groceries on Zepto";
  if (p.kind === "cook") return `${cook}'s pay`;
  return `${WHAT_WORDS[p.what] ?? "Something else"}${p.note ? ` · ${p.note}` : ""}`;
}
