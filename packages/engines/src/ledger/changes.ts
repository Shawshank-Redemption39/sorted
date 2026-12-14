// The kitchen ledger's decisions. Each function returns the changes to record;
// the plumbing saves the change and the new current stock together.

import type { Amount, Level, StockChange, StockReason, StockRow, TrackedAs } from "../../../shared/src/index.ts";
import { AMOUNT_POINTS, LEVEL_TO_GAUGE, clampGauge, usageFor } from "./levels.ts";

/** A change to record. Exactly one of the delta/set pairs is filled in. */
export interface PlannedChange {
  item_id: string;
  delta_count: number | null;
  delta_gauge: number | null;
  set_count: number | null;
  set_gauge: number | null;
  reason: StockReason;
  note: string | null;
}

const blank = (item_id: string, reason: StockReason, note: string | null = null): PlannedChange => ({
  item_id,
  delta_count: null,
  delta_gauge: null,
  set_count: null,
  set_gauge: null,
  reason,
  note,
});

export interface CookedIngredient {
  item: string;
  tracked_as: TrackedAs;
  amount: Amount;
  assumed_present: boolean; // basic masalas are not tracked down by cooking
}

/** A dish was cooked: take each ingredient down by its usual amount, scaled to the eaters. */
export function dishCooked(ingredients: CookedIngredient[], eaters: number, dishName: string): PlannedChange[] {
  const note = `cooked ${dishName} for ${eaters}`;
  const out: PlannedChange[] = [];
  for (const ing of ingredients) {
    if (ing.assumed_present) continue;
    const c = blank(ing.item, "cooked", note);
    if (ing.tracked_as === "count") {
      // A count item written as "a little" or "a lot" uses one piece for 4 people.
      const pieces = typeof ing.amount === "number" ? ing.amount : 1;
      const use = usageFor(pieces, eaters);
      c.delta_count = "count" in use ? -use.count : -1;
    } else {
      // A level item written as a number (rare) is treated as "a lot".
      const use = usageFor(typeof ing.amount === "number" ? "lot" : ing.amount, eaters);
      c.delta_gauge = "gauge" in use ? -use.gauge : -20;
    }
    out.push(c);
  }
  return out;
}

/** The cook or family says a level outright ("jeera kam hai"). Their word always wins. */
export function setLevel(item_id: string, level: Level, reason: StockReason, note: string | null): PlannedChange {
  const c = blank(item_id, reason, note);
  c.set_gauge = LEVEL_TO_GAUGE[level];
  return c;
}

export function setCount(item_id: string, count: number, reason: StockReason, note: string | null): PlannedChange {
  const c = blank(item_id, reason, note);
  c.set_count = Math.max(0, count);
  return c;
}

/** Bought: counts go up; level items go to plenty. */
export function bought(item_id: string, tracked_as: TrackedAs, quantity: number | null, note: string | null): PlannedChange {
  const c = blank(item_id, "bought", note);
  if (tracked_as === "count") c.delta_count = Math.max(1, quantity ?? 1);
  else c.set_gauge = LEVEL_TO_GAUGE.plenty;
  return c;
}

/** Apply a change to a stock row, returning the new row values. Used by tests and the database function alike. */
export function applyChange(row: Pick<StockRow, "count" | "gauge">, c: PlannedChange): { count: number | null; gauge: number | null } {
  let count = row.count;
  let gauge = row.gauge;
  if (c.set_count !== null) count = Math.max(0, c.set_count);
  if (c.delta_count !== null) count = Math.max(0, (count ?? 0) + c.delta_count);
  if (c.set_gauge !== null) gauge = clampGauge(c.set_gauge);
  if (c.delta_gauge !== null) gauge = clampGauge((gauge ?? 0) + c.delta_gauge);
  return { count, gauge };
}

/**
 * Undo is a new change that puts the old values back, so history stays complete.
 * `before` is the stock just before the change being undone.
 */
export function undoOf(change: Pick<StockChange, "item_id" | "id">, before: { count: number | null; gauge: number | null }): PlannedChange & { undo_of: string } {
  const c = blank(change.item_id, "undo", "undo");
  c.set_count = before.count;
  c.set_gauge = before.gauge;
  return { ...c, undo_of: change.id };
}

/** What the cook said, as changes to record. Her word sets the value outright. */
export type CookSaid = "out" | "running_out" | "some" | "plenty" | "bought" | "used_extra" | "spoiled";

const COUNT_FOR: Record<"running_out" | "some" | "plenty", number> = { running_out: 1, some: 3, plenty: 6 };

export function cookSaid(item_id: string, tracked_as: TrackedAs, said: CookSaid, amount: number | null, note: string | null): PlannedChange & { to_list: boolean } {
  const c = { ...blank(item_id, said === "bought" ? "bought" : said === "spoiled" ? "spoiled" : "cook_said", note), to_list: false };
  if (said === "bought") return { ...bought(item_id, tracked_as, amount, note), to_list: false };
  if (said === "used_extra") {
    if (tracked_as === "count") c.delta_count = -1;
    else c.delta_gauge = -AMOUNT_POINTS.lot;
    return c;
  }
  const level: Level = said === "spoiled" ? "out" : said;
  if (tracked_as === "count") c.set_count = level === "out" ? 0 : COUNT_FOR[level];
  else c.set_gauge = LEVEL_TO_GAUGE[level];
  c.to_list = level === "out" || level === "running_out";
  return c;
}
