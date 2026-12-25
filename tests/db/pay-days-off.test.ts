// The salary's days: a day marked off on which the cook came anyway is a day worked, not also a day off.
import { afterAll, beforeAll, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone } from "./helpers.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone();
let home: string;
const lastMonth = async () => ((await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts).pay!.months[1]!;

beforeAll(async () => {
  db = await freshDatabase("sorted_pay_days_off");
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, priya, "select public.set_cook($1, 'Rekha', '+919800000071', '10:30', '{}', '{lunch,dinner}')", [home]);
  // Last month: the 10th and 11th were marked off.
  await db.query(
    `update public.links set monthly_pay_inr = 6000, created_at = now() - interval '70 days',
       leave_dates = array[private.pay_month(private.today_ist()) - interval '1 month' + interval '9 days', private.pay_month(private.today_ist()) - interval '1 month' + interval '10 days']::date[]
     where household_id = $1`,
    [home],
  );
}, 60_000);

afterAll(async () => {
  await db?.end();
});

it("counts the days marked off", async () => {
  expect(await lastMonth()).toMatchObject({ days_worked: 0, leave_days: 2 });
});

it("a day off the cook came on is a day worked only", async () => {
  const cookedOn = (day: number, meal: string) =>
    db.query("insert into public.meals (household_id, date, meal, picked_at, cooked_at) values ($1, (private.pay_month(private.today_ist()) - interval '1 month' + make_interval(days => $2 - 1))::date, $3, now(), now())", [home, day, meal]);
  await cookedOn(10, "lunch");
  await cookedOn(10, "dinner");
  await cookedOn(12, "lunch");
  expect(await lastMonth()).toMatchObject({ days_worked: 2, leave_days: 1 });
});
