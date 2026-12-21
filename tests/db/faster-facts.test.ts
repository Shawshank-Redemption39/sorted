// home_facts() and the cook's facts work out each dish once (20261221040000_faster_home_facts.sql).
// They used to run dish_for_meal four times per dish, which made every refresh about five times slower.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone } from "./helpers.ts";
import { addDays, ist } from "../../packages/engines/src/days/days.ts";

let db: pg.Client;
const priya = newPhone();
const rekha = newPhone(); // the cook's phone, signed in to her side
let home: string;
const today = ist(new Date()).date;

/** How many times each function ran while `run` did its work. */
async function callsDuring(run: () => Promise<unknown>): Promise<Record<string, number>> {
  const read = async () => {
    await db.query("select pg_stat_force_next_flush()");
    await db.query("select pg_stat_clear_snapshot()");
    const rows = (await db.query("select funcname, calls from pg_stat_user_functions where schemaname = 'private'")).rows as { funcname: string; calls: string }[];
    return Object.fromEntries(rows.map((r) => [r.funcname, Number(r.calls)]));
  };
  const before = await read();
  await run();
  const after = await read();
  return Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - (before[k] ?? 0)]));
}

beforeAll(async () => {
  db = await freshDatabase("sorted_faster_facts");
  await db.query("set track_functions = 'all'");
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, priya, "select public.set_cook($1, 'Rekha', '+919800000051', '10:30', '{}', '{lunch,dinner}')", [home]);
  await db.query("update public.links set consent_at = now() where household_id = $1", [home]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = '+919800000051'", [(rekha as { uid: string }).uid]);
  for (let i = 0; i < 3; i++) {
    await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"},{"dish_id":"jeera_rice"}]')`, [home, addDays(today, i)]);
    await as(db, priya, `select public.plan_meal($1, $2, 'dinner', '[{"dish_id":"aloo_gobi"},{"dish_id":"roti"}]')`, [home, addDays(today, i)]);
  }
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("each dish is worked out once", () => {
  it("home_facts", async () => {
    let dishes = 0;
    const calls = await callsDuring(async () => {
      const f = (await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f;
      dishes = f.meals.reduce((n: number, m: { dishes: unknown[] }) => n + m.dishes.length, 0);
    });
    expect(dishes).toBe(12);
    // Once per dish each time the long function runs (the thin wrapper may run it more than once).
    expect(calls.home_facts_core).toBeGreaterThan(0);
    expect(calls.dish_for_meal).toBe(dishes * calls.home_facts_core);
  });

  it("the cook's facts", async () => {
    const calls = await callsDuring(() => as(db, rekha, "select public.cook_facts() as f"));
    expect(calls.dish_for_meal).toBe(12);
  });
});
