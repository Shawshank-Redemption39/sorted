// Diet flags are worked out from a recipe's ingredients, never typed by hand,
// so a recipe marked Jain-safe really is.

import type { Avoid } from "../../../shared/src/index.ts";

export interface DietItem {
  id: string;
  diet: "veg" | "egg" | "nonveg";
  root_veg: boolean;
  onion_garlic: boolean;
  tags?: string[]; // "gluten", "dairy", "nuts", "beef", "pork"
}

export interface DietFlags {
  diet: "veg" | "egg" | "nonveg";
  jain_safe: boolean;
  has_onion_garlic: boolean;
  contains: string[]; // gluten, dairy, nuts, beef, pork
}

export function dietFlags(ingredientIds: string[], items: Map<string, DietItem>): DietFlags {
  let diet: DietFlags["diet"] = "veg";
  let jain = true;
  let og = false;
  const contains = new Set<string>();
  for (const id of ingredientIds) {
    const it = items.get(id);
    if (!it) throw new Error(`unknown item "${id}"`);
    if (it.diet === "nonveg") diet = "nonveg";
    else if (it.diet === "egg" && diet === "veg") diet = "egg";
    if (it.onion_garlic) og = true;
    if (it.root_veg || it.onion_garlic || it.diet !== "veg") jain = false;
    for (const t of it.tags ?? []) contains.add(t);
  }
  return { diet, jain_safe: jain, has_onion_garlic: og, contains: [...contains].sort() };
}

/** Does a recipe with these flags suit a home that avoids these things? Hard filter, no exceptions. */
export function suitsHome(flags: DietFlags, avoid: Avoid[]): boolean {
  for (const a of avoid) {
    switch (a) {
      case "vegetarian":
        if (flags.diet === "nonveg" || (flags.diet === "egg" && !avoid.includes("eggetarian_ok"))) return false;
        break;
      case "no_egg":
        if (flags.diet === "egg") return false;
        break;
      case "jain":
        if (!flags.jain_safe) return false;
        break;
      case "no_onion_garlic":
        if (flags.has_onion_garlic) return false;
        break;
      case "no_beef":
        if (flags.contains.includes("beef")) return false;
        break;
      case "no_pork":
        if (flags.contains.includes("pork")) return false;
        break;
      case "gluten_free":
        if (flags.contains.includes("gluten")) return false;
        break;
      case "dairy_free":
        if (flags.contains.includes("dairy")) return false;
        break;
      case "nut_free":
        if (flags.contains.includes("nuts")) return false;
        break;
      case "eggetarian_ok":
        break;
    }
  }
  return true;
}
