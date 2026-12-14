// Worked out when someone looks, not on a timer.
// Milk running down by its daily rate and paneer getting close to spoiling are
// calculated from the stored row every time it is read. Nothing runs through
// every kitchen at night.

import type { FreshnessGroup, Level, StockRow, TrackedAs } from "../../../shared/src/index.ts";
import { gaugeToLevel } from "./levels.ts";

export interface ItemFacts {
  id: string;
  tracked_as: TrackedAs;
  freshness: FreshnessGroup;
  daily_use: number | null;
  shelf_life_days?: number | null; // overrides the group default
}

/** Default days before an item should be used, and before it is likely spoiled. */
export const FRESHNESS_DAYS: Record<FreshnessGroup, { useSoon: number; spoiled: number } | null> = {
  fast: { useSoon: 2, spoiled: 4 }, // paneer, palak, dhaniya, curd
  week: { useSoon: 5, spoiled: 9 }, // tomato, capsicum, bread
  long: null, // dals, atta, masalas: no date kept
};

export type Freshness = "fresh" | "use_soon" | "probably_spoiled" | "unknown";

export interface StockView {
  item_id: string;
  count: number | null; // estimated now, for count items
  level: Level; // what the family sees
  freshness: Freshness;
  days_since_bought: number | null;
  days_since_confirmed: number | null;
  estimated: boolean; // true when daily use has been taken off since the last confirmation
}

const DAY_MS = 24 * 60 * 60 * 1000;

const IST_MS = 330 * 60 * 1000;

function daysBetween(fromIso: string, now: Date): number {
  // A plain date ("2026-12-13", when something was bought) is a day in India: count calendar days there.
  if (/^\d{4}-\d{2}-\d{2}$/.test(fromIso)) {
    const todayIST = new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
    return Math.max(0, Math.round((Date.parse(todayIST) - Date.parse(fromIso)) / DAY_MS));
  }
  return Math.max(0, Math.floor((now.getTime() - new Date(fromIso).getTime()) / DAY_MS));
}

export function viewStock(row: StockRow, item: ItemFacts, now: Date): StockView {
  const daysConfirmed = row.last_confirmed_at ? daysBetween(row.last_confirmed_at, now) : null;
  const daysBought = row.bought_on ? daysBetween(row.bought_on, now) : null;

  let count = row.count;
  let estimated = false;
  const dailyUse = row.daily_use ?? item.daily_use;
  if (item.tracked_as === "count" && count !== null && dailyUse && daysConfirmed) {
    count = Math.max(0, Math.round((count - dailyUse * daysConfirmed) * 10) / 10);
    estimated = daysConfirmed > 0;
  }

  let level: Level;
  if (item.tracked_as === "count") {
    level = count === null || count <= 0 ? "out" : count <= (dailyUse ?? 1) ? "running_out" : "some";
    if (count !== null && count > (dailyUse ?? 1) * 3) level = "plenty";
  } else {
    level = gaugeToLevel(row.gauge ?? 0);
  }

  return {
    item_id: row.item_id,
    count,
    level,
    freshness: freshnessOf(item, daysBought),
    days_since_bought: daysBought,
    days_since_confirmed: daysConfirmed,
    estimated,
  };
}

export function freshnessOf(item: ItemFacts, daysSinceBought: number | null): Freshness {
  const rule = FRESHNESS_DAYS[item.freshness];
  if (!rule) return "fresh";
  if (daysSinceBought === null) return "unknown";
  const spoiled = item.shelf_life_days ?? rule.spoiled;
  const useSoon = item.shelf_life_days ? Math.max(1, item.shelf_life_days - 2) : rule.useSoon;
  if (daysSinceBought >= spoiled) return "probably_spoiled";
  if (daysSinceBought >= useSoon) return "use_soon";
  return "fresh";
}

/** The weekly "still have these?" check: the items unconfirmed the longest. */
export function weeklyCheckItems(rows: StockRow[], limit = 10): string[] {
  return [...rows]
    .filter((r) => (r.count ?? 0) > 0 || (r.gauge ?? 0) > 0)
    .sort((a, b) => {
      const ta = a.last_confirmed_at ? new Date(a.last_confirmed_at).getTime() : 0;
      const tb = b.last_confirmed_at ? new Date(b.last_confirmed_at).getTime() : 0;
      return ta - tb;
    })
    .slice(0, limit)
    .map((r) => r.item_id);
}
