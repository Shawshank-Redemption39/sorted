// The starter catalog: items and dishes, kept as reviewed data files in /catalog.
// This file turns the compact file format into full records and checks them.
// Parsing YAML happens in the caller, so this stays free of dependencies.

import type { Amount, Cuisine, Dish, FreshnessGroup, IngredientRole, Item, Meal, Shelf, TrackedAs } from "../../../shared/src/index.ts";
import { buildNameIndex } from "./names.ts";
import { dietFlags, type DietFlags, type DietItem } from "./diet.ts";

// ---------- The file formats ----------

export interface ItemEntry {
  id: string;
  name: string;
  names?: string[];
  shelf: Shelf;
  track: TrackedAs;
  unit?: string;
  fresh: FreshnessGroup;
  life?: number; // shelf life in days, overrides the group default
  daily?: number;
  price?: number;
  per?: string;
  diet?: "veg" | "egg" | "nonveg";
  root?: boolean;
  og?: boolean;
  basic?: boolean;
  tags?: string[];
}

type IngredientMap = Record<string, Amount>;

export interface RecipeEntry {
  id: string; // suffix for the recipe id, e.g. "jain"
  label: string; // "Jain version"
  main?: IngredientMap;
  garnish?: IngredientMap;
  masala?: string[] | IngredientMap;
}

export interface DishEntry {
  id: string;
  name: string;
  hi?: string;
  cuisine: Cuisine;
  meals: Meal[];
  tags?: string[];
  video?: string;
  main?: IngredientMap;
  garnish?: IngredientMap;
  masala?: string[] | IngredientMap;
  versions?: RecipeEntry[];
}

// ---------- Full records ----------

export interface CatalogItem extends Item {
  shelf_life_days: number | null;
  tags: string[];
}

export interface CatalogRecipe {
  id: string; // "dal_tadka" for Sorted's main recipe, "dal_tadka.jain" for a version
  dish_id: string;
  label: string | null;
  ingredients: { item: string; role: IngredientRole; amount: Amount }[];
  flags: DietFlags;
}

export interface Catalog {
  items: CatalogItem[];
  dishes: Dish[];
  recipes: CatalogRecipe[];
}

export const CUISINES: Cuisine[] = ["north_indian", "south_indian", "gujarati", "maharashtrian", "bengali", "basics"];
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];
export const SHELVES: Shelf[] = ["vegetables", "fruits", "dairy", "grains", "dals", "masalas", "oils", "packaged", "meat_fish", "bakery"];

export function toItem(e: ItemEntry): CatalogItem {
  return {
    id: e.id,
    name: e.name,
    names: e.names ?? [],
    tracked_as: e.track,
    unit: e.unit ?? (e.track === "count" ? "pcs" : "pack"),
    shelf: e.shelf,
    freshness: e.fresh,
    shelf_life_days: e.life ?? null,
    daily_use: e.daily ?? null,
    typical_price_inr: e.price ?? null,
    price_per: e.per ?? null,
    diet: e.diet ?? "veg",
    root_veg: e.root ?? false,
    onion_garlic: e.og ?? false,
    assumed_present: e.basic ?? false,
    tags: e.tags ?? [],
  };
}

function ingredientsOf(src: { main?: IngredientMap; garnish?: IngredientMap; masala?: string[] | IngredientMap }) {
  const out: CatalogRecipe["ingredients"] = [];
  for (const [item, amount] of Object.entries(src.main ?? {})) out.push({ item, role: "main", amount });
  for (const [item, amount] of Object.entries(src.garnish ?? {})) out.push({ item, role: "garnish", amount });
  const masala = src.masala ?? [];
  if (Array.isArray(masala)) for (const item of masala) out.push({ item, role: "masala", amount: "little" });
  else for (const [item, amount] of Object.entries(masala)) out.push({ item, role: "masala", amount });
  return out;
}

export function buildCatalog(itemEntries: ItemEntry[], dishEntries: DishEntry[]): { catalog: Catalog; errors: string[] } {
  const errors: string[] = [];
  const items = itemEntries.map(toItem);
  const byId = new Map<string, CatalogItem>();
  for (const it of items) {
    if (byId.has(it.id)) errors.push(`item "${it.id}" is listed twice`);
    byId.set(it.id, it);
    if (!/^[a-z][a-z0-9_]*$/.test(it.id)) errors.push(`item id "${it.id}" must be lower case letters, digits and _`);
    if (!SHELVES.includes(it.shelf)) errors.push(`item "${it.id}": unknown shelf "${it.shelf}"`);
    if (!["count", "level"].includes(it.tracked_as)) errors.push(`item "${it.id}": track must be count or level`);
    if (!["fast", "week", "long"].includes(it.freshness)) errors.push(`item "${it.id}": fresh must be fast, week or long`);
    if (it.typical_price_inr !== null && !it.price_per) errors.push(`item "${it.id}": price needs "per" (kg, packet, ...)`);
    if (it.daily_use !== null && it.tracked_as !== "count") errors.push(`item "${it.id}": daily use only works for count items`);
  }

  const index = buildNameIndex(items);
  for (const c of index.clashes) errors.push(`the name "${c.name}" points to more than one item: ${c.items.join(", ")}`);

  const dietItems = new Map<string, DietItem>(items.map((i) => [i.id, i]));
  const dishes: Dish[] = [];
  const recipes: CatalogRecipe[] = [];
  const dishIds = new Set<string>();

  for (const d of dishEntries) {
    if (dishIds.has(d.id)) errors.push(`dish "${d.id}" is listed twice`);
    dishIds.add(d.id);
    if (!CUISINES.includes(d.cuisine)) errors.push(`dish "${d.id}": unknown cuisine "${d.cuisine}"`);
    if (!d.meals?.length || d.meals.some((m) => !MEALS.includes(m))) errors.push(`dish "${d.id}": meals must be breakfast, lunch and/or dinner`);
    dishes.push({
      id: d.id,
      name: d.name,
      name_hi: d.hi ?? null,
      cuisine: d.cuisine,
      meals: d.meals,
      tags: d.tags ?? [],
      video_search: d.video ?? `${d.name} recipe`,
    });

    const versions: { id: string; label: string | null; src: DishEntry | RecipeEntry }[] = [{ id: d.id, label: null, src: d }];
    for (const v of d.versions ?? []) versions.push({ id: `${d.id}.${v.id}`, label: v.label, src: v });

    for (const v of versions) {
      const ingredients = ingredientsOf(v.src);
      if (!ingredients.some((i) => i.role === "main")) errors.push(`recipe "${v.id}" has no main ingredient`);
      const seen = new Set<string>();
      for (const ing of ingredients) {
        if (!byId.has(ing.item)) errors.push(`recipe "${v.id}" uses unknown item "${ing.item}"`);
        if (seen.has(ing.item)) errors.push(`recipe "${v.id}" lists "${ing.item}" twice`);
        seen.add(ing.item);
        const okAmount = ing.amount === "little" || ing.amount === "lot" || (typeof ing.amount === "number" && ing.amount > 0);
        if (!okAmount) errors.push(`recipe "${v.id}": amount for "${ing.item}" must be little, lot or a number`);
      }
      let flags: DietFlags;
      try {
        flags = dietFlags(ingredients.map((i) => i.item), dietItems);
      } catch {
        flags = { diet: "veg", jain_safe: false, has_onion_garlic: false, contains: [] };
      }
      recipes.push({ id: v.id, dish_id: d.id, label: v.label, ingredients, flags });
    }
  }

  return { catalog: { items, dishes, recipes }, errors };
}
