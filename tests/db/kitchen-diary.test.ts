// The kitchen diary (20261225060000_kitchen_diary.sql): it fills itself in from the check, the list,
// cooked meals and paid Zepto orders, takes things back, and no other home can read it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, loadCatalog } from "../../scripts/catalog.ts";
import { kitchenSql, loadKitchen } from "../../scripts/kitchen.ts";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone();
const anil = newPhone();
let sharma: string;
let mehta: string;

const facts = async (who = priya, home = sharma) => (await as(db, who, "select public.kitchen_facts($1) as f", [home]))[0].f as any;
const lines = async (item: string) => (await facts()).events.filter((e: any) => e.item_id === item).map((e: any) => [e.what, e.how, e.amount_g === null ? null : Number(e.amount_g)]);
const mealId = async (offset = 0) => (await db.query("select id from public.meals where household_id = $1 and date = private.today_ist() + $2::int and meal = 'dinner'", [sharma, offset])).rows[0].id as string;

beforeAll(async () => {
  db = await freshDatabase("sorted_kitchen_diary");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  await db.query("update public.households set eaters = 2 where id = $1", [sharma]); // half of a recipe for 4
  for (const d of [0, 1]) await as(db, priya, "select public.plan_meal($1, private.today_ist() + $3::int, 'dinner', $2)", [sharma, JSON.stringify([{ dish_id: "aloo_gobi" }]), d]);
}, 60_000);
afterAll(async () => { await db?.end(); });

describe("the diary fills itself in", () => {
  it("the check: what wasn't reported missing was seen, what was is out", async () => {
    await as(db, priya, "select public.family_check($1, private.today_ist(), $2, now())", [sharma, JSON.stringify([{ item_id: "potato", name: "Potato", status: "out", for_meals: ["dinner"] }])]);
    expect(await lines("cauliflower")).toEqual([["seen", "family", 250]]);
    expect(await lines("potato")).toEqual([["out", "family", 150]]);
    expect(await lines("salt")).toEqual([]); // nobody is asked about salt
  });

  it("ticked off the list is bought, and unticking takes it back", async () => {
    const id = (await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'potato'", [sharma])).rows[0].id;
    await as(db, priya, "select public.mark_bought($1)", [id]);
    expect((await lines("potato")).map((l: any) => l[0])).toEqual(["out", "bought"]);
    await as(db, priya, "select public.unmark_bought($1)", [id]);
    expect((await lines("potato")).map((l: any) => l[0])).toEqual(["out"]);
    await as(db, priya, "select public.mark_bought($1)", [id]);
  });

  it("cooked: the food is used, for the people eating, and nothing is stored twice", async () => {
    await as(db, priya, "select public.say_cooked($1, private.today_ist(), 'dinner', true)", [sharma]);
    expect(await lines("cauliflower")).toEqual([["seen", "family", 250], ["used", "meal", 250]]);
    expect(await lines("turmeric")).toEqual([]); // jars are only what someone says
    const e = (await facts()).events.find((x: any) => x.item_id === "cauliflower" && x.what === "used");
    expect(e).toMatchObject({ detail: "aloo gobi", by: "Priya" });
    expect((await db.query("select count(*)::int as n from private.kitchen_events where item_id = 'cauliflower'")).rows[0].n).toBe(0);
  });

  it("made less than usual uses less; taking back 'cooked' takes back what it used", async () => {
    await db.query("update public.meal_dishes set made = 'less' where meal_id = $1", [await mealId()]);
    expect((await lines("cauliflower")).at(-1)).toEqual(["used", "meal", 187.5]);
    await as(db, priya, "select public.undo_cooked($1, private.today_ist(), 'dinner')", [sharma]);
    expect((await lines("cauliflower")).map((l: any) => l[0])).toEqual(["seen"]);
  });

  it("someone adding a thing to the list wants more; taking it off the list takes that back", async () => {
    await as(db, priya, "select public.add_to_list($1, $2)", [sharma, JSON.stringify([{ item_id: "rice", name: "Rice" }, { name: "Dog food" }])]);
    expect(await lines("rice")).toEqual([["low", "family", null]]);
    expect((await facts()).events.find((e: any) => e.name === "Dog food")).toMatchObject({ item_id: null, what: "low" });
    const id = (await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'rice'", [sharma])).rows[0].id;
    await as(db, priya, "select public.remove_from_list($1)", [id]);
    expect(await lines("rice")).toEqual([]);
    expect((await db.query("select count(*)::int as n from private.kitchen_events where item_id = 'rice' and undone_at is not null")).rows[0].n).toBe(1); // nothing is deleted
  });

  it("a paid Zepto order adds the weight once, even when it also ticks off a list row", async () => {
    await as(db, priya, "select public.add_to_list($1, $2)", [sharma, JSON.stringify([{ item_id: "okra", name: "Okra" }])]);
    const put = (l: object) => db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [sharma, JSON.stringify(l)]);
    await put({ variant_id: "v1", store_product_id: "s1", product_name: "Fresh Okra (Bhindi) 250 g", pack: "250 g", price_paise: 2900, quantity: 2 });
    await put({ variant_id: "v2", store_product_id: "s2", item_id: "milk", product_name: "Amul Taaza", pack: "2 x 500 ml", price_paise: 5600, quantity: 1 });
    await db.query(`with o as (insert into public.zepto_orders (household_id, zepto_order_id, total_paise) values ($1, 'z-1', 11400) returning id)
      update public.zepto_cart_lines set order_id = (select id from o) where household_id = $1`, [sharma]);
    const order = (await db.query("select id from public.zepto_orders where household_id = $1", [sharma])).rows[0].id;
    await db.query("select public.zepto_srv_order_status($1, 'paid', 'PAID')", [order]);
    expect(await lines("okra")).toEqual([["low", "family", null], ["bought", "zepto", 500]]);
    expect(await lines("milk")).toEqual([["bought", "zepto", 1000]]);
  });

  it("says what the coming meals need, in grams", async () => {
    const f = await facts();
    const n = f.needs.filter((x: any) => x.item_id === "cauliflower");
    expect(n.length).toBe(2); // today's was taken back, tomorrow's is ahead
    expect(Number(n[0].grams)).toBe(187.5);
    expect(f.items.find((i: any) => i.id === "milk")).toMatchObject({ daily_g: 200, keeps_days: 2, track: "amount" });
  });
});

describe("At home: Finished, low, We have it", () => {
  const say = (what: string, item: string | null, name = "", who = priya, home = sharma) => as(db, who, "select public.kitchen_say($1, $2, $3, $4)", [home, item, name, what]);
  const open = async (name: string) => (await db.query("select id, source, status from public.shopping_items where household_id = $1 and name = $2 and bought_at is null and removed_at is null", [sharma, name])).rows;
  const kinds = async (item: string) => (await lines(item)).map((l: any) => l[0]);

  it("Finished saves, and puts it on the list once however often it is tapped", async () => {
    await say("out", "sugar");
    await say("out", "sugar");
    expect(await kinds("sugar")).toEqual(["out"]);
    expect(await open("Sugar")).toMatchObject([{ source: "family", status: "out" }]);
    expect((await facts()).events.find((e: any) => e.item_id === "sugar")).toMatchObject({ how: "family", by: "Priya" });
  });

  it("We have it corrects that, and takes the thing off the list whoever put it there", async () => {
    await say("have", "sugar");
    expect(await kinds("sugar")).toEqual(["out", "seen"]);
    expect(await open("Sugar")).toEqual([]);
    await as(db, priya, "select public.add_to_list($1, $2)", [sharma, JSON.stringify([{ item_id: "tea", name: "Tea" }])]);
    await say("out", "tea");
    expect((await open("Tea")).length).toBe(1);
    await say("have", "tea");
    expect(await open("Tea")).toEqual([]);
    // The cook asked for it: someone at home sees there is some.
    await db.query("insert into public.shopping_items (household_id, item_id, name, for_date, source, status) values ($1, 'ghee', 'Ghee', private.today_ist() + 1, 'cook', 'out')", [sharma]);
    expect(await kinds("ghee")).toEqual(["out"]);
    await say("have", "ghee");
    expect(await open("Ghee")).toEqual([]);
    expect(await kinds("ghee")).toEqual(["seen"]);
  });

  it("bought after Finished is bought", async () => {
    await say("out", "coffee");
    await as(db, priya, "select public.mark_bought($1)", [(await db.query("select id from public.shopping_items where household_id = $1 and item_id = 'coffee'", [sharma])).rows[0].id]);
    expect(await kinds("coffee")).toEqual(["out", "bought"]);
  });

  it("low is only noted; a typed name works too; nonsense is refused", async () => {
    await say("low", "butter");
    expect(await kinds("butter")).toEqual(["low"]);
    expect((await db.query("select count(*)::int as n from public.shopping_items where item_id = 'butter'")).rows[0].n).toBe(0);
    await say("out", null, "Cat litter");
    await say("out", null, "cat litter");
    expect((await facts()).events.filter((e: any) => e.name === "Cat litter").map((e: any) => e.what)).toEqual(["out"]);
    expect((await open("Cat litter")).length).toBe(1);
    await expect(say("maybe", "butter")).rejects.toThrow();
    await expect(say("out", null, " ")).rejects.toThrow();
  });

  it("only people in the home can say it", async () => {
    await refused(db, anil, "select public.kitchen_say($1, 'milk', null, 'out')", [sharma]);
    await refused(db, anon, "select public.kitchen_say($1, 'milk', null, 'out')", [sharma]);
  });
});

describe("it never gets in the way, and stays private", () => {
  it("a broken diary doesn't stop the shopping list", async () => {
    await db.query("alter table private.kitchen_events add constraint broken check (what <> 'low') not valid");
    await as(db, priya, "select public.add_to_list($1, $2)", [sharma, JSON.stringify([{ item_id: "atta", name: "Atta" }])]);
    expect((await db.query("select count(*)::int as n from public.shopping_items where household_id = $1 and item_id = 'atta'", [sharma])).rows[0].n).toBe(1);
    await db.query("alter table private.kitchen_events drop constraint broken");
  });

  it("another home, a signed-out visitor and direct reads are all refused", async () => {
    await refused(db, anil, "select public.kitchen_facts($1)", [sharma]);
    await refused(db, anon, "select public.kitchen_facts($1)", [sharma]);
    for (const who of [priya, anil, anon]) await refused(db, who, "select * from private.kitchen_events");
    expect((await facts(anil, mehta)).events).toEqual([]);
  });

  it("the cook's side is not told", () => {
    const uses = (f: string) => readFileSync(join(ROOT, f), "utf8");
    expect(uses("supabase/functions/_shared/cookApp.ts")).not.toMatch(/kitchen_facts|kitchen_events/);
  });
});

it("the migration loads the same numbers as catalog/kitchen.yaml", () => {
  const sql = readFileSync(join(ROOT, "supabase/migrations/20261225060000_kitchen_diary.sql"), "utf8");
  for (const line of kitchenSql(loadKitchen(), loadCatalog().catalog.items)) expect(sql).toContain(line);
});

it("reads packs the way Zepto words them", async () => {
  const g = async (pack: string, item: string) => { const v = (await db.query("select private.pack_g($1, $2) as g", [pack, item])).rows[0].g; return v === null ? null : Number(v); };
  expect(await g("500 g", "okra")).toBe(500);
  expect(await g("1 kg", "onion")).toBe(1000);
  expect(await g("2 x 200 ml", "milk")).toBe(400);
  expect(await g("1 L", "milk")).toBe(1000);
  expect(await g("1 pack (6 pcs)", "egg")).toBe(300);
  expect(await g("1 bunch", "spinach")).toBe(250);
  expect(await g("Value pack", "spinach")).toBeNull();
});
