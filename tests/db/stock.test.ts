// Kitchen ledger in the database: changes and current stock always agree,
// history is add-only, and undo puts things back as a new change.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, service } from "./helpers.ts";

let db: pg.Client;
const anita = newPhone();
let home: string;

beforeAll(async () => {
  db = await freshDatabase("sorted_test_stock");
  const [{ r }] = await as(db, anita, "select public.create_household('Mehta ghar', 'Anita', 4) as r");
  home = r.household_id;
});
afterAll(async () => db?.end());

const stock = async (item: string) =>
  (await as(db, anita, "select count, gauge, last_confirmed_by, bought_on from public.current_stock where household_id = $1 and item_id = $2", [home, item]))[0];

describe("stock changes", () => {
  it("save the change and the new stock together", async () => {
    await as(db, anita, "select public.record_stock_change($1, 'toor_dal', 'setup', p_set_gauge => 85)", [home]);
    await as(db, anita, "select public.record_stock_change($1, 'toor_dal', 'cooked', p_delta_gauge => -20, p_note => 'cooked dal tadka for 4')", [home]);
    expect(await stock("toor_dal")).toMatchObject({ gauge: 65 });
    const history = await as(db, anita, "select reason, gauge_before, gauge_after, by_name from public.stock_changes where item_id = 'toor_dal' order by created_at");
    expect(history).toEqual([
      { reason: "setup", gauge_before: null, gauge_after: 85, by_name: "Anita" },
      { reason: "cooked", gauge_before: 85, gauge_after: 65, by_name: "Anita" },
    ]);
  });

  it("never go below empty or above full", async () => {
    await as(db, anita, "select public.record_stock_change($1, 'toor_dal', 'cooked', p_delta_gauge => -500)", [home]);
    expect((await stock("toor_dal")).gauge).toBe(0);
    await as(db, anita, "select public.record_stock_change($1, 'tomato', 'cooked', p_delta_count => -3)", [home]);
    expect(Number((await stock("tomato")).count)).toBe(0);
  });

  it("buying sets the bought date and counts as confirming", async () => {
    await as(db, anita, "select public.record_stock_change($1, 'paneer', 'bought', p_set_gauge => 85)", [home]);
    const s = await stock("paneer");
    expect(s.bought_on).not.toBeNull();
    expect(s.last_confirmed_by).toBe("Anita");
  });

  it("cooking does not count as confirming", async () => {
    await as(db, anita, "select public.record_stock_change($1, 'atta', 'cooked', p_delta_gauge => -10)", [home]);
    expect((await stock("atta")).last_confirmed_by).toBeNull();
  });

  it("cannot be written directly, only through the function", async () => {
    await refused(db, anita, "insert into public.current_stock (household_id, item_id, count) values ($1, 'milk', 99)", [home]);
    await refused(db, anita, "insert into public.stock_changes (household_id, item_id, delta_count, reason) values ($1, 'milk', 99, 'bought')", [home]);
  });

  it("history cannot be edited or deleted, even by the server", async () => {
    await refused(db, service, "update public.stock_changes set delta_gauge = 5");
    await refused(db, service, "delete from public.stock_changes");
  });
});

describe("undo", () => {
  it("puts the old value back as a new change, keeping history complete", async () => {
    await as(db, anita, "select public.record_stock_change($1, 'onion', 'setup', p_set_count => 6)", [home]);
    const [{ id }] = await as(db, anita, "select public.record_stock_change($1, 'onion', 'family_edit', p_delta_count => -2) as id", [home]);
    expect(Number((await stock("onion")).count)).toBe(4);
    await as(db, anita, "select public.undo_stock_change($1)", [id]);
    expect(Number((await stock("onion")).count)).toBe(6);
    const history = await as(db, anita, "select reason, undone_by is not null as undone from public.stock_changes where item_id = 'onion' order by created_at");
    expect(history).toEqual([
      { reason: "setup", undone: false },
      { reason: "family_edit", undone: true },
      { reason: "undo", undone: false },
    ]);
  });

  it("cannot undo twice, or undo something older than the latest change", async () => {
    const [{ id }] = await as(db, anita, "select id from public.stock_changes where item_id = 'onion' and reason = 'family_edit'");
    await refused(db, anita, "select public.undo_stock_change($1)", [id]);
    const [{ id: setup }] = await as(db, anita, "select id from public.stock_changes where item_id = 'onion' and reason = 'setup'");
    await refused(db, anita, "select public.undo_stock_change($1)", [setup]);
  });
});

describe("meals", () => {
  it("can only be rated once cooked", async () => {
    const [recipe] = await as(db, anita, "select id from public.recipes where catalog_key = 'dal_tadka'");
    const [plan] = await as(db, anita, "insert into public.meal_plans (household_id, date, meal, recipe_id, eaters, status, picked_by_kind) values ($1, '2026-12-15', 'dinner', $2, 4, 'picked', 'family') returning id", [home, recipe.id]);
    await refused(db, anita, "update public.meal_plans set rating = 'up' where id = $1", [plan.id]);
    await as(db, anita, "update public.meal_plans set status = 'cooked', rating = 'up' where id = $1", [plan.id]);
  });

  it("one plan per home, day and meal", async () => {
    await refused(db, anita, "insert into public.meal_plans (household_id, date, meal, eaters) values ($1, '2026-12-15', 'dinner', 4)", [home]);
  });
});

describe("catalog", () => {
  it("Jain flags are right for the dal tadka versions", async () => {
    const rows = await as(db, anita, "select catalog_key, jain_safe, has_onion_garlic from public.recipes where dish_id = 'dal_tadka' order by catalog_key");
    expect(rows).toEqual([
      { catalog_key: "dal_tadka", jain_safe: false, has_onion_garlic: true },
      { catalog_key: "dal_tadka.jain", jain_safe: true, has_onion_garlic: false },
    ]);
  });

  it("signed-in people can read it but not change it", async () => {
    expect((await as(db, anita, "select count(*)::int as n from public.items"))[0].n).toBeGreaterThanOrEqual(150);
    const changed = await as(db, anita, "update public.items set name = 'x' where id = 'tomato' returning id");
    expect(changed).toEqual([]);
  });
});

describe("kitchen setup in one go", () => {
  it("records each item as its own change", async () => {
    const n = await as(db, anita, "select public.record_stock_changes($1, 'setup', $2::jsonb) as n", [
      home,
      JSON.stringify([{ item: "milk", set_count: 2 }, { item: "rice", set_gauge: 85 }, { item: "haldi_not_real", set_gauge: 85 }].slice(0, 2)),
    ]);
    expect(n[0].n).toBe(2);
    const rows = await as(db, anita, "select item_id, reason from public.stock_changes where item_id in ('milk','rice') and reason = 'setup'");
    expect(rows.length).toBe(2);
  });

  it("is refused for another home", async () => {
    const other = newPhone();
    const [{ r }] = await as(db, other, "select public.create_household('Other', 'Om', 2) as r");
    await refused(db, anita, "select public.record_stock_changes($1, 'setup', '[{\"item\":\"milk\",\"set_count\":9}]'::jsonb)", [r.household_id]);
  });
});
