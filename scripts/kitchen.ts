// Reads catalog/kitchen.yaml (how each item runs down) and turns it into SQL updates on public.items.
// Used by build-seed.ts, and printed by hand (`npx tsx scripts/kitchen.ts`) to write a migration that
// loads the same numbers into the live database.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { ROOT, loadCatalog } from "./catalog.ts";

export type Track = "amount" | "yesno" | "no";
export interface RunDown {
  daily?: number;
  keeps?: number;
  buy?: number;
  track?: Track;
}
export interface KitchenTable {
  shelves: Record<string, RunDown>;
  items: Record<string, RunDown>;
}

export function loadKitchen(): KitchenTable {
  return parse(readFileSync(join(ROOT, "catalog/kitchen.yaml"), "utf8")) as KitchenTable;
}

export function checkKitchen(table: KitchenTable, items: { id: string; shelf: string }[]): string[] {
  const errors: string[] = [];
  const ids = new Set(items.map((i) => i.id));
  for (const id of Object.keys(table.items)) if (!ids.has(id)) errors.push(`kitchen.yaml: "${id}" is not an item in items.yaml`);
  for (const i of items) if (!table.shelves[i.shelf]?.buy) errors.push(`kitchen.yaml: shelf "${i.shelf}" needs a usual buy`);
  for (const [shelf, e] of Object.entries(table.shelves)) if (!e.track) errors.push(`kitchen.yaml: shelf "${shelf}" needs track`);
  for (const [id, e] of [...Object.entries(table.items), ...Object.entries(table.shelves)]) {
    for (const [k, v] of Object.entries(e)) {
      if (k === "track") {
        if (!["amount", "yesno", "no"].includes(String(v))) errors.push(`kitchen.yaml: "${id}" track must be amount, yesno or no`);
      } else if (!["daily", "keeps", "buy"].includes(k)) errors.push(`kitchen.yaml: "${id}" has an unknown field "${k}"`);
      else if (typeof v !== "number" || v < 0 || (v === 0 && k !== "daily")) errors.push(`kitchen.yaml: "${id}" ${k} must be a positive number`);
    }
  }
  return errors;
}

export function kitchenSql(table: KitchenTable, items: { id: string; shelf: string }[]): string[] {
  return [...items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => {
      const e = { ...table.shelves[i.shelf], ...table.items[i.id] };
      return `update public.items set daily_g = ${e.daily ? e.daily : "null"}, keeps_days = ${e.keeps ?? "null"}, buy_g = ${e.buy}, track = '${e.track}' where id = '${i.id}';`;
    });
}

if (process.argv[1]?.endsWith("scripts/kitchen.ts")) console.log(kitchenSql(loadKitchen(), loadCatalog().catalog.items).join("\n"));
