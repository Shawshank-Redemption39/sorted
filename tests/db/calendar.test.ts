// The calendar on Meals goes five weeks ahead: food and guests on its last day reach the home's facts, and no other home's.
import { afterAll, beforeAll, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone();
const anil = newPhone();
let sharma: string;

beforeAll(async () => {
  db = await freshDatabase("sorted_calendar");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r");
}, 60_000);
afterAll(async () => {
  await db?.end();
});

it("reads food and guests up to 34 days ahead, and nothing after", async () => {
  for (const n of [34, 35]) {
    await as(db, priya, `select public.plan_meal($1, private.today_ist() + ${n}, 'dinner', '[{"dish_id":"rajma"}]')`, [sharma]);
    await as(db, priya, `select public.set_meal_note($1, private.today_ist() + ${n}, 'dinner', 'guest', 3)`, [sharma]);
  }
  const last = (await db.query("select (private.today_ist() + 34)::text as d")).rows[0].d;
  const f = (await as(db, priya, "select public.home_facts($1) as f", [sharma]))[0].f;
  expect(f.meals.map((m: { date: string }) => m.date)).toEqual([last]);
  expect(f.meals[0]).toMatchObject({ meal: "dinner", people: f.household.eaters + 3 });
  expect(f.notes.map((n: { date: string; count: number }) => [n.date, n.count])).toEqual([[last, 3]]);
});

it("and never for someone of another home", async () => {
  expect(await refused(db, anil, "select public.home_facts($1)", [sharma])).toBeTruthy();
});
