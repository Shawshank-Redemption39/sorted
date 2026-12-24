// The cook made a later day's dish today: the two meals change places. The dishes, and who
// approved them, move together; the cook's visit stays with the day; open grocery rows follow
// their dish. Only the server can do it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, service } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone();
const anil = newPhone();
let home: string;
let other: string;
const meal = async (day: number, m = "lunch", h = home) =>
  (await db.query(
    `select m.id, m.cooked_at, m.started_at, m.checked_at, m.approved_by, (m.date - private.today_ist())::int as d, m.meal,
            array(select d.dish_id from public.meal_dishes d where d.meal_id = m.id order by d.position) as dishes
     from public.meals m where m.household_id = $1 and m.date = private.today_ist() + ${day} and m.meal = $2`,
    [h, m],
  )).rows[0];

beforeAll(async () => {
  db = await freshDatabase("sorted_swap_meals");
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  other = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  await as(db, priya, `select public.plan_meal($1, private.today_ist(), 'lunch', '[{"dish_id":"rajma"}]')`, [home]);
  await as(db, priya, `select public.plan_meal($1, private.today_ist() + 1, 'lunch', '[{"dish_id":"aloo_gobi"}]')`, [home]);
  await as(db, anil, `select public.plan_meal($1, private.today_ist() + 1, 'lunch', '[{"dish_id":"rajma"}]')`, [other]);
  await db.query("update public.meals set approved_by = (select id from public.members where username = 'Priya'), approved_at = now() where household_id = $1 and date = private.today_ist() + 1", [home]);
  await db.query("update public.meals set cooked_at = now(), started_at = now(), menu_sent_at = now() where household_id = $1 and date = private.today_ist()", [home]);
  await db.query("update public.meals set checked_at = now(), checked_by = 'cook' where household_id = $1 and date = private.today_ist() + 1", [home]);
  await db.query(
    `insert into public.shopping_items (household_id, name, status, for_date, for_meals, needed_by, source, added_by) values
       ($1, 'Rajma', 'out', private.today_ist(), '{lunch}', now(), 'cook', 'Rekha'),
       ($1, 'Gobi', 'out', private.today_ist() + 1, '{lunch}', now() + interval '1 day', 'cook', 'Rekha'),
       ($1, 'Pyaz', 'out', private.today_ist() + 1, '{lunch,dinner}', now() + interval '1 day', 'cook', 'Rekha')`,
    [home],
  );
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("the cook made tomorrow's dish today", () => {
  it("the two meals change places: today shows what was cooked, tomorrow waits for the other dish", async () => {
    const [t, n] = [await meal(0), await meal(1)];
    await as(db, service, "select public.bot_swap_meals($1, $2, $3)", [home, t.id, n.id]);
    const [today, next] = [await meal(0), await meal(1)];
    expect(today.dishes).toEqual(["aloo_gobi"]);
    expect(today.cooked_at).not.toBeNull();
    expect(today.approved_by).not.toBeNull(); // who approved moves with the dish
    expect(next.dishes).toEqual(["rajma"]);
    expect(next.cooked_at).toBeNull();
    expect(next.started_at).toBeNull();
    expect(next.checked_at).toBeNull(); // the cook checks it again for its new day
    expect(next.approved_by).toBeNull();
  });

  it("open grocery rows for one meal follow their dish; a row for both meals stays", async () => {
    const rows = (await db.query("select name, (for_date - private.today_ist())::int as d, for_meals from public.shopping_items where household_id = $1 order by name", [home])).rows;
    expect(rows).toEqual([
      { name: "Gobi", d: 0, for_meals: ["lunch"] },
      { name: "Pyaz", d: 1, for_meals: ["lunch", "dinner"] },
      { name: "Rajma", d: 1, for_meals: ["lunch"] },
    ]);
  });

  it("a second choice first puts back the first; choosing the original only undoes it", async () => {
    await as(db, priya, `select public.plan_meal($1, private.today_ist() + 2, 'lunch', '[{"dish_id":"matar_paneer"}]')`, [home]);
    const [t, later] = [await meal(0), await meal(2)];
    await as(db, service, "select public.bot_swap_meals($1, $2, $3)", [home, t.id, later.id]);
    expect([(await meal(0)).dishes, (await meal(1)).dishes, (await meal(2)).dishes]).toEqual([["matar_paneer"], ["aloo_gobi"], ["rajma"]]);
    // Back to how the first test left it: tomorrow's aloo gobi was what she made.
    const [now, tomorrow] = [await meal(0), await meal(1)];
    await as(db, service, "select public.bot_swap_meals($1, $2, $3)", [home, now.id, tomorrow.id]);
    expect([(await meal(0)).dishes, (await meal(1)).dishes, (await meal(2)).dishes]).toEqual([["aloo_gobi"], ["rajma"], ["matar_paneer"]]);
    expect((await meal(0)).cooked_at).not.toBeNull();
  });

  it("the dish that moved to a later day is confirmed afresh, and facts say which dishes the cook confirmed", async () => {
    const [t, n] = [await meal(0), await meal(1)];
    await as(db, service, "select public.bot_dish_confirmed($1, $2, 0, true)", [home, n.id]);
    const f = (await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f;
    expect(f.meals.find((m: any) => m.id === n.id).dishes[0].confirmed_at).not.toBeNull();
    expect(f.meals.find((m: any) => m.id === t.id).dishes[0].confirmed_at).toBeNull();
    expect(await refused(db, priya, "select public.bot_dish_confirmed($1, $2, 0, true)", [home, n.id])).toBeTruthy();
    await as(db, service, "select public.bot_dish_confirmed($1, $2, null, false)", [home, n.id]);
  });

  it("refuses a meal already cooked, another home's meal, and anyone but the server", async () => {
    const [t, n] = [await meal(0), await meal(1)];
    await db.query("update public.meals set cooked_at = now() where id = $1", [n.id]);
    expect(await refused(db, service, "select public.bot_swap_meals($1, $2, $3)", [home, t.id, n.id])).toMatch(/no longer be moved/);
    await db.query("update public.meals set cooked_at = null where id = $1", [n.id]);
    const theirs = await meal(1, "lunch", other);
    expect(await refused(db, service, "select public.bot_swap_meals($1, $2, $3)", [home, t.id, theirs.id])).toMatch(/not in this home/);
    expect(await refused(db, priya, "select public.bot_swap_meals($1, $2, $3)", [home, t.id, n.id])).toBeTruthy();
    expect((await meal(1, "lunch", other)).dishes).toEqual(["rajma"]);
  });
});
