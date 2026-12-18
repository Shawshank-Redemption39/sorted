// Reads catalog/nutrition.yaml and turns it into SQL updates on public.items.
// Used by build-seed.ts (local and test databases) and to write the migration that loads the
// same numbers into the live database.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { ROOT } from "./catalog.ts";
import type { NutritionEntry } from "../packages/engines/src/family/nutrition.ts";

export function loadNutrition(): Record<string, NutritionEntry> {
  return parse(readFileSync(join(ROOT, "catalog/nutrition.yaml"), "utf8")) as Record<string, NutritionEntry>;
}

/** Problems: unknown item ids, bad numbers. */
export function checkNutrition(table: Record<string, NutritionEntry>, itemIds: Set<string>): string[] {
  const errors: string[] = [];
  for (const [id, e] of Object.entries(table)) {
    if (!itemIds.has(id)) errors.push(`nutrition.yaml: "${id}" is not an item in items.yaml`);
    if (!Array.isArray(e?.per100) || e.per100.length !== 4 || e.per100.some((v) => typeof v !== "number" || v < 0)) errors.push(`nutrition.yaml: "${id}" needs per100: [kcal, protein, carbs, fat]`);
    else if (e.per100[1] + e.per100[2] + e.per100[3] > 100) errors.push(`nutrition.yaml: "${id}" has more than 100 g of protein, carbs and fat in 100 g`);
    for (const k of ["lot", "little", "piece", "pack", "masala"] as const) if (e?.[k] != null && !(typeof e[k] === "number" && e[k]! > 0)) errors.push(`nutrition.yaml: "${id}" ${k} must be a positive number of grams`);
  }
  return errors;
}

export function nutritionSql(table: Record<string, NutritionEntry>): string[] {
  const n = (v: number | undefined) => (v == null ? "null" : String(v));
  return Object.entries(table)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([id, e]) =>
        `update public.items set kcal_100g = ${e.per100[0]}, protein_100g = ${e.per100[1]}, carbs_100g = ${e.per100[2]}, fat_100g = ${e.per100[3]}, ` +
        `grams_lot = ${n(e.lot)}, grams_little = ${n(e.little)}, grams_piece = ${n(e.piece)}, grams_pack = ${n(e.pack)}, grams_masala = ${n(e.masala)} where id = '${id}';`,
    );
}
