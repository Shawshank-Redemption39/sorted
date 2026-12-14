// Writes build/catalog-review.json: the starter catalog in plain words, for the review spreadsheet.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, loadCatalog } from "./catalog.ts";

const { catalog, errors } = loadCatalog();
if (errors.length) throw new Error(errors.join("\n"));

const shelf: Record<string, string> = { vegetables: "Vegetables", fruits: "Fruits", dairy: "Dairy and eggs", grains: "Grains and flours", dals: "Dals and pulses", masalas: "Masalas", oils: "Oils and ghee", packaged: "Packaged", meat_fish: "Meat and fish", bakery: "Bread" };
const fresh: Record<string, string> = { fast: "2 to 4 days", week: "about a week", long: "keeps long" };
const cuisine: Record<string, string> = { north_indian: "North Indian", south_indian: "South Indian", gujarati: "Gujarati", maharashtrian: "Maharashtrian", bengali: "Bengali", basics: "Everyday basics" };
const byId = new Map(catalog.items.map((i) => [i.id, i]));
const amt = (a: unknown) => (a === "lot" ? "a lot" : a === "little" ? "a little" : String(a));

const items = catalog.items.map((i) => ({
  Item: i.name,
  "Other names": i.names.join(", "),
  Shelf: shelf[i.shelf],
  "Tracked as": i.tracked_as === "count" ? `count (${i.unit})` : "level",
  "Stays fresh": i.shelf_life_days ? `${i.shelf_life_days} days` : fresh[i.freshness],
  "Typical price (₹)": i.typical_price_inr,
  Per: i.price_per,
  "Assumed in stock": i.assumed_present ? "yes" : "",
  id: i.id,
}));

const dishes = catalog.recipes.map((r) => {
  const d = catalog.dishes.find((x) => x.id === r.dish_id)!;
  const list = (role: string) => r.ingredients.filter((g) => g.role === role).map((g) => (role === "masala" ? byId.get(g.item)!.name : `${byId.get(g.item)!.name} (${amt(g.amount)})`)).join(", ");
  return {
    Dish: r.label ? `${d.name}: ${r.label}` : d.name,
    Hindi: d.name_hi ?? "",
    Cuisine: cuisine[d.cuisine],
    Meals: d.meals.join(", "),
    "Main ingredients (for 4)": list("main"),
    Garnish: list("garnish"),
    "Masalas and tadka": list("masala"),
    Diet: r.flags.diet === "veg" ? "Veg" : r.flags.diet === "egg" ? "Egg" : "Non-veg",
    "Jain-safe": r.flags.jain_safe ? "yes" : "",
    "Onion or garlic": r.flags.has_onion_garlic ? "yes" : "",
    id: r.id,
  };
});

mkdirSync(join(ROOT, "build"), { recursive: true });
writeFileSync(join(ROOT, "build/catalog-review.json"), JSON.stringify({ items, dishes }, null, 1));
console.log(`build/catalog-review.json: ${items.length} items, ${dishes.length} recipes`);
