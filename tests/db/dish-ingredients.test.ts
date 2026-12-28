// A dish's ingredients include its garnish and the masalas that run out (ginger garlic paste),
// so the dish page shows them and the check asks about them. Salt, turmeric, oil and the other
// everyday masalas stay out.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { readFileSync } from "node:fs";
import { freshDatabase } from "./helpers.ts";

let db: pg.Client;
beforeAll(async () => {
  db = await freshDatabase("sorted_dish_ingredients");
}, 60_000);
afterAll(async () => {
  await db?.end();
});

const ings = async (dish: string) =>
  (await db.query("select x ->> 'item_id' as id, x ->> 'role' as role from jsonb_array_elements(private.dish_ingredients($1, null)) x", [dish])).rows as { id: string; role: string }[];

describe("a dish's ingredients", () => {
  it("chicken biryani: main, then garnish, then masalas like ginger garlic paste", async () => {
    const r = await ings("chicken_biryani");
    expect(r.filter((x) => x.role === "main").map((x) => x.id).sort()).toEqual(["chicken", "curd", "onion", "rice"]);
    expect(r.filter((x) => x.role === "garnish").map((x) => x.id).sort()).toEqual(["coriander_leaves", "mint"]);
    expect(r.filter((x) => x.role === "masala").map((x) => x.id).sort()).toEqual(["ginger_garlic_paste", "whole_spices"]);
    expect(r.map((x) => x.role)).toEqual([...r.map((x) => x.role)].sort((a, b) => ["main", "garnish", "masala"].indexOf(a) - ["main", "garnish", "masala"].indexOf(b)));
  });

  it("never the everyday masalas that are always at home", async () => {
    const ids = (await ings("chicken_biryani")).map((x) => x.id);
    for (const everyday of ["salt", "turmeric", "ghee", "garam_masala", "red_chilli_powder"]) expect(ids).not.toContain(everyday);
  });

  it("chai and coffee come with what they need, and reach a database that is already running", async () => {
    await db.query("begin");
    await db.query("delete from public.recipes where dish_id in ('chai', 'coffee')");
    await db.query("delete from public.dishes where id in ('chai', 'coffee')");
    await db.query("update public.items set grams_lot = null where id in ('tea', 'coffee')");
    await db.query(readFileSync("supabase/migrations/20261227050000_chai_and_coffee.sql", "utf8"));
    expect((await ings("chai")).map((x) => x.id).sort()).toEqual(["milk", "tea"]);
    expect((await ings("coffee")).map((x) => x.id).sort()).toEqual(["coffee", "milk"]);
    expect((await db.query("select meals from public.dishes where id in ('chai', 'coffee')")).rows).toEqual([{ meals: ["breakfast"] }, { meals: ["breakfast"] }]);
    await db.query("rollback");
  });

  it("names with a comma in brackets are whole", async () => {
    expect((await db.query("select name from public.items where id = 'whole_spices'")).rows[0].name).toBe("Whole spices (elaichi, laung, dalchini)");
  });
});
