import type { ItemRow } from "./types";
import { LEVEL_TO_GAUGE, type Level } from "./engines";

/** The four tabs from the kitchen setup mockup. */
export const KITCHEN_GROUPS: { id: string; label: string; shelves: string[] }[] = [
  { id: "fresh", label: "Fridge and veg", shelves: ["vegetables", "fruits", "dairy", "meat_fish", "bakery"] },
  { id: "masala", label: "Masala dabba", shelves: ["masalas"] },
  { id: "staples", label: "Staples", shelves: ["grains", "dals", "oils"] },
  { id: "packaged", label: "Packaged", shelves: ["packaged"] },
];

/** Hide items this home never eats, so lists stay short. */
export function itemSuitsHome(item: ItemRow, avoid: string[], avoidItems: string[]): boolean {
  if (avoidItems.includes(item.id)) return false;
  const veg = avoid.includes("vegetarian") || avoid.includes("jain");
  if (veg && item.diet === "nonveg") return false;
  if (veg && item.diet === "egg" && !avoid.includes("eggetarian_ok")) return false;
  if (avoid.includes("no_egg") && item.diet === "egg") return false;
  if (avoid.includes("jain") && (item.root_veg || item.onion_garlic)) return false;
  if (avoid.includes("no_onion_garlic") && item.onion_garlic) return false;
  return true;
}

export type Draft = { count: number } | { level: Level };

export function draftToChange(itemId: string, d: Draft, freshness: string, today: string) {
  const bought = freshness === "long" ? {} : { bought_on: today };
  return "count" in d ? { item: itemId, set_count: d.count, ...bought } : { item: itemId, set_gauge: LEVEL_TO_GAUGE[d.level], ...bought };
}

export function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}
