// Today's day cards: after mealtime someone at home says whether the food was cooked, and a list
// row the Zepto cart already covers (even a pack picked by hand) shows as in the cart, then comes
// off the list once the order is paid. Another home sees none of it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // Sharma ghar
const anil = newPhone(); // Mehta ghar
let sharma: string;
let mehta: string;

const facts = async (who = priya, home = sharma) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
const today = async () => (await db.query("select private.today_ist()::text as d")).rows[0].d as string;
const dinner = async () => {
  const d = await today();
  return (await facts()).meals.find((m) => m.meal === "dinner" && m.date === d)! as any;
};
const row = async (name: string) => (await facts()).list.find((r) => r.name === name) as any;

beforeAll(async () => {
  db = await freshDatabase("sorted_cooked_and_cart");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const dish = (await db.query("select id from public.dishes order by id limit 1")).rows[0].id;
  await as(db, priya, "select public.plan_meal($1, private.today_ist(), 'dinner', $2)", [sharma, JSON.stringify([{ dish_id: dish }])]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("was it cooked?", () => {
  it("someone at home says it was cooked; their name and the time are kept", async () => {
    await as(db, priya, "select public.say_cooked($1, private.today_ist(), 'dinner', true)", [sharma]);
    const m = await dinner();
    expect(m.cooked_at).toBeTruthy();
    expect(m.cooked_by).toBe("Priya");
    expect(m.not_cooked_at).toBeNull();
  });

  it("not cooked is kept too, and can be taken back the same day", async () => {
    await as(db, priya, "select public.say_cooked($1, private.today_ist(), 'dinner', false)", [sharma]);
    let m = await dinner();
    expect(m.cooked_at).toBeNull();
    expect(m.not_cooked_by).toBe("Priya");
    await as(db, priya, "select public.undo_cooked($1, private.today_ist(), 'dinner')", [sharma]);
    m = await dinner();
    expect(m.not_cooked_at).toBeNull();
    expect(m.cooked_at).toBeNull();
  });

  it("the cook's own done wins: the home can't mark it not cooked", async () => {
    await db.query("update public.meals set cooked_at = now(), started_at = now() where household_id = $1 and date = private.today_ist() and meal = 'dinner'", [sharma]);
    expect(await refused(db, priya, "select public.say_cooked($1, private.today_ist(), 'dinner', false)", [sharma])).toMatch(/cook already said/);
    await as(db, priya, "select public.undo_cooked($1, private.today_ist(), 'dinner')", [sharma]);
    expect((await dinner()).cooked_at).toBeTruthy();
  });

  it("only for food that was planned, today or before", async () => {
    expect(await refused(db, priya, "select public.say_cooked($1, private.today_ist(), 'lunch', true)", [sharma])).toMatch(/Nothing was planned/);
  });

  it("another home can't answer for this one", async () => {
    expect(await refused(db, anil, "select public.say_cooked($1, private.today_ist(), 'dinner', true)", [sharma])).toBeTruthy();
  });
});

describe("a list row the Zepto cart covers", () => {
  let okra: string;
  beforeAll(async () => {
    okra = (await db.query("insert into public.shopping_items (household_id, name, for_date, for_meals, source, status) values ($1, 'Okra', private.today_ist() + 1, '{dinner}', 'cook', 'out') returning id", [sharma])).rows[0].id;
    // Picked by hand in the cart: not linked to the row, named by Zepto.
    await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [sharma, JSON.stringify({ variant_id: "v-okra", store_product_id: "sp-okra", product_name: "Fresh Okra (Bhindi) 250 g", price_paise: 2900, quantity: 1 })]);
  });

  it("shows as in the cart, not as still to buy", async () => {
    const r = await row("Okra");
    expect(r.in_cart).toBe(true);
    expect(r.ordered).toBe(false);
  });

  it("shows as ordered while waiting for payment, and comes off the list once paid", async () => {
    const oid = (await db.query("select public.zepto_srv_order_placed($1, null, 'Z-1', 'awaiting_payment', 'CREATED', 2900, '[]', null) as id", [sharma])).rows[0].id;
    let r = await row("Okra");
    expect(r.in_cart).toBe(false);
    expect(r.ordered).toBe(true);
    await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [oid]);
    r = await row("Okra");
    expect(r.bought_at).toBeTruthy();
    expect((await db.query("select bought_at from public.shopping_items where id = $1", [okra])).rows[0].bought_at).toBeTruthy();
  });

  it("a different thing in the cart doesn't cover a row", async () => {
    // A name inside another word is not a match ("Oil" in "Boiled").
    await db.query("insert into public.shopping_items (household_id, name, source, status) values ($1, 'Oil', 'family', 'out')", [sharma]);
    await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [sharma, JSON.stringify({ variant_id: "v-boil", store_product_id: "sp-boil", product_name: "Boiled Peanuts", price_paise: 4000, quantity: 1 })]);
    expect((await row("Oil")).in_cart).toBe(false);
  });

  it("comes off the list whatever Zepto calls it: okra bought as bhindi or lady finger", async () => {
    const put = (variant: string, name: string, extra = {}) => db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya') as id", [sharma, JSON.stringify({ variant_id: variant, store_product_id: variant, product_name: name, price_paise: 2900, quantity: 1, ...extra })]);
    for (const [n, name] of ["Bhindi 250 g", "Lady Finger (Local)"].entries()) {
      const id = (await db.query("insert into public.shopping_items (household_id, item_id, name, source, status) values ($1, 'okra', 'Okra', 'cook', 'out') returning id", [sharma])).rows[0].id;
      await put(`v-bhindi-${n}`, name);
      const open = async () => (await facts()).list.find((r) => r.id === id) as any;
      expect((await open()).in_cart).toBe(true);
      const oid = (await db.query("select public.zepto_srv_order_placed($1, null, $2, 'awaiting_payment', 'CREATED', 2900, '[]', null) as id", [sharma, `Z-b${n}`])).rows[0].id;
      expect((await open()).ordered).toBe(true);
      await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [oid]);
      expect((await open()).bought_at).toBeTruthy();
    }
  });

  it("choosing a pack for a list row links it even when the pack was already in the cart", async () => {
    const id = (await db.query("insert into public.shopping_items (household_id, name, source, status) values ($1, 'Something green', 'family', 'out') returning id", [sharma])).rows[0].id;
    const line = { variant_id: "v-green", store_product_id: "v-green", product_name: "Palak 1 bunch", price_paise: 2000, quantity: 1 };
    await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [sharma, JSON.stringify(line)]);
    await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [sharma, JSON.stringify({ ...line, list_row: id })]);
    expect(((await facts()).list.find((r) => r.id === id) as any).in_cart).toBe(true);
  });

  it("another home sees none of it", async () => {
    expect((await facts(anil, mehta)).list).toEqual([]);
  });
});
