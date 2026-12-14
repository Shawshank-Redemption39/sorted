// Levels without grams. Each level item has a hidden fuel gauge from 0 to 100.
// The family only ever sees plenty, some, running out or out.

import type { Amount, Level } from "../../../shared/src/index.ts";

export const GAUGE_MAX = 100;

/** Where the gauge is set when someone says a level outright. */
export const LEVEL_TO_GAUGE: Record<Level, number> = {
  plenty: 85,
  some: 50,
  running_out: 20,
  out: 0,
};

export function gaugeToLevel(gauge: number): Level {
  if (gauge <= 0) return "out";
  if (gauge <= 33) return "running_out";
  if (gauge <= 66) return "some";
  return "plenty";
}

/** Points a dish takes from a level item, for 4 people. */
export const AMOUNT_POINTS = { little: 8, lot: 20 } as const;

export const RECIPE_SERVES = 4;

/** How much a dish uses, scaled to the number of people eating. */
export function usageFor(amount: Amount, eaters: number): { gauge: number } | { count: number } {
  const scale = Math.max(eaters, 1) / RECIPE_SERVES;
  if (amount === "little" || amount === "lot") {
    return { gauge: Math.round(AMOUNT_POINTS[amount] * scale) };
  }
  // Counts round up to a whole piece, never below one: half a tomato is still a tomato used.
  return { count: Math.max(1, Math.ceil(amount * scale)) };
}

export function clampGauge(g: number): number {
  return Math.min(GAUGE_MAX, Math.max(0, Math.round(g)));
}
