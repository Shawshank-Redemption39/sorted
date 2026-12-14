// The shopping list builds itself: missing ingredients of picked dishes (added when a meal is
// picked), items running out, and daily items expected to run out within 2 days. Each item once.
// Prices are always "about ₹": what this home paid before, else a typical city price.

import type { StockRow, TrackedAs, FreshnessGroup } from "../../../shared/src/index.ts";
import { viewStock } from "../ledger/onRead.ts";

export interface ListItemFacts {
  id: string;
  name: string;
  tracked_as: TrackedAs;
  freshness: FreshnessGroup;
  daily_use: number | null;
  shelf_life_days: number | null;
  unit: string;
  typical_price_inr: number | null;
  price_per: string | null;
  assumed_present?: boolean;
}

export interface ListRow {
  id: string;
  item_id: string | null;
  custom_name: string | null;
  quantity: number | null;
  amount: string | null;
  why: string | null;
  source: "manual" | "meal" | "running_out" | "daily" | "cook";
  bought: boolean;
  paid_inr: number | null;
  bought_at: string | null;
}

export interface AutoAdd {
  item: string;
  quantity: number | null;
  why: string;
  source: "running_out" | "daily";
}

/** What should be on the list because it is running out, given what is already there. */
export function autoListItems(stock: StockRow[], items: ListItemFacts[], onList: Set<string>, now: Date): AutoAdd[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: AutoAdd[] = [];
  for (const row of stock) {
    const it = byId.get(row.item_id);
    if (!it || it.assumed_present || onList.has(it.id)) continue;
    const v = viewStock(row, it, now);
    const daily = row.daily_use ?? it.daily_use;
    if (it.tracked_as === "count" && daily && v.count !== null && v.count <= daily * 2) {
      out.push({ item: it.id, quantity: Math.max(1, Math.ceil(daily * 3) - Math.floor(v.count)), why: v.count <= 0 ? "Used up" : "Runs out in 2 days", source: "daily" });
    } else if (v.level === "out" || v.level === "running_out") {
      out.push({ item: it.id, quantity: it.tracked_as === "count" ? Math.max(1, Math.ceil((daily ?? 1) * 3)) : null, why: v.level === "out" ? "Out" : "Running out", source: "running_out" });
    }
  }
  return out;
}

/** Roughly what one piece (count items) or one pack (level items) costs, from the typical price. */
export function typicalUnitPrice(it: ListItemFacts): number | null {
  const p = it.typical_price_inr;
  if (p === null || p === undefined) return null;
  const per = (it.price_per ?? "").toLowerCase();
  if (it.tracked_as === "count") {
    if (per === "dozen") return p / 12;
    if (per === "kg") return p * 0.15; // a tomato, onion or potato weighs about 150 g
    if (per === "500 g") return p * 0.3;
    return p; // piece, bunch, packet
  }
  return p; // one pack of the size the price is for
}

export interface PriceMemory {
  item_id: string;
  quantity: number | null;
  paid_inr: number;
}

/** About how much a list row costs. Best first: what this home paid, then a typical price. */
export function estimateRow(row: Pick<ListRow, "item_id" | "quantity">, it: ListItemFacts | undefined, paid: PriceMemory[]): { inr: number | null; source: "home_paid" | "typical" | null } {
  if (!it) return { inr: null, source: null };
  const qty = it.tracked_as === "count" ? Math.max(1, row.quantity ?? 1) : 1;
  const mine = paid.filter((p) => p.item_id === it.id && p.paid_inr > 0).slice(0, 3);
  if (mine.length) {
    const perUnit = mine.reduce((s, p) => s + p.paid_inr / (it.tracked_as === "count" ? Math.max(1, p.quantity ?? 1) : 1), 0) / mine.length;
    return { inr: Math.round(perUnit * qty), source: "home_paid" };
  }
  const unit = typicalUnitPrice(it);
  return unit === null ? { inr: null, source: null } : { inr: Math.round(unit * qty), source: "typical" };
}

/** Round to a friendly "about" figure: ₹10s under 200, ₹50s above. */
export function about(inr: number): number {
  return inr < 200 ? Math.round(inr / 10) * 10 : Math.round(inr / 50) * 50;
}

export function inr(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

/** The name and amount a person would write on a list: "Tomato, 4", "Milk, 2 packets", "Atta". */
export function listLabel(row: Pick<ListRow, "item_id" | "custom_name" | "quantity" | "amount">, it: ListItemFacts | undefined): string {
  const name = it ? it.name.replace(/\s*\(([^)]+)\)$/, " ($1)") : row.custom_name ?? "";
  if (row.amount) return `${name}, ${row.amount}`;
  if (it?.tracked_as === "count" && row.quantity) {
    const unit = it.unit === "pcs" ? "" : ` ${it.unit}${row.quantity > 1 && !it.unit.endsWith("s") ? "s" : ""}`;
    return `${name}, ${row.quantity}${unit}`;
  }
  return name;
}

/** Text to paste into a grocery app or send to the sabziwala. */
export function shareText(homeName: string, rows: { label: string }[]): string {
  return `${homeName} shopping list:\n${rows.map((r) => `• ${r.label}`).join("\n")}`;
}

/** Monday of the week this date is in (weeks run Monday to Sunday). */
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

export interface BudgetView {
  budget: number | null;
  spent: number;
  left: number | null;
  list_total: number;
  after_list: number | null;
  state: "no_budget" | "fits" | "tight" | "over";
}

/** Budget left is the week's budget minus spend so far; the list's estimate shows whether it fits. */
export function budgetView(budget: number | null, spentThisWeek: number, listTotal: number): BudgetView {
  if (!budget) return { budget: null, spent: spentThisWeek, left: null, list_total: listTotal, after_list: null, state: "no_budget" };
  const left = budget - spentThisWeek;
  const after = left - listTotal;
  const state = left < 0 || after < 0 ? "over" : after < budget * 0.1 ? "tight" : "fits";
  return { budget, spent: spentThisWeek, left, list_total: listTotal, after_list: after, state };
}
