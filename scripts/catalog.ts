// Load and check the catalog files. Shared by the seed builder, the review page and tests.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "yaml";
import { buildCatalog, type DishEntry, type ItemEntry } from "../packages/engines/src/catalog/index.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export function loadCatalog() {
  const items = parse(readFileSync(join(ROOT, "catalog/items.yaml"), "utf8")) as ItemEntry[];
  const dishes = parse(readFileSync(join(ROOT, "catalog/dishes.yaml"), "utf8")) as DishEntry[];
  return buildCatalog(items, dishes);
}
