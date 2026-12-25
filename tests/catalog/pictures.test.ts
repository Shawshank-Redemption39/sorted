// Every dish and ingredient in the catalog has its own photo, and nothing else is shipped.
import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DISH_PICS, ITEM_PICS } from "../../apps/web/src/components/pictures.ts";
import { loadCatalog } from "../../scripts/catalog.ts";

const { catalog } = loadCatalog();
const img = new URL("../../apps/web/public/img/", import.meta.url);

describe("food pictures", () => {
  for (const [what, folder, listed, ids] of [
    ["dish", "plate", DISH_PICS, catalog.dishes.map((d) => d.id)],
    ["item", "ing", ITEM_PICS, catalog.items.map((i) => i.id)],
  ] as const) {
    it(`every ${what} has one`, () => {
      expect(listed.split(" ").sort()).toEqual([...ids].sort());
      expect(ids.filter((id) => !existsSync(new URL(`${folder}/${id}.webp`, img)))).toEqual([]);
    });
    it(`no ${what} picture is left over`, () => {
      const known = new Set<string>([...ids, "empty"]);
      expect(readdirSync(new URL(`${folder}/`, img)).map((f) => f.replace(".webp", "")).filter((f) => !known.has(f))).toEqual([]);
    });
  }
});
