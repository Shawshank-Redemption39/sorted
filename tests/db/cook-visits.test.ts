// The cook's visit on a real database: a second visit time for a cook who comes twice a day,
// and rough amounts on each dish so the visit message can say how much to make. Another home
// can't read or set either.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { CookFacts, HomeFacts } from "../../packages/shared/src/index.ts";
import { dishWithAmounts } from "../../packages/engines/src/meals/amounts.ts";
import { spokenName } from "../../packages/engines/src/conversation/cook.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
const rekha = newPhone(); // the cook, signed in to the cook's side
const REKHA = "+919800000071";
let sharma: string;
let mehta: string;
let today: string;

const facts = async (who: typeof priya, home: string) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_visits");
  today = (await db.query("select private.today_ist()::text as d")).rows[0].d;
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '11:00', '{}', '{lunch,dinner}')", [sharma, REKHA]);
  await db.query("update public.links set consent_at = now() where cook_id = (select id from public.cooks where phone = $1)", [REKHA]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = $2", [(rekha as { uid: string }).uid, REKHA]);
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"},{"dish_id":"roti"}]')`, [sharma, today]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("a cook who comes twice a day", () => {
  it("one visit a day until the home sets a second", async () => {
    expect((await facts(priya, sharma)).schedule).toMatchObject({ arrives_at: "11:00", second_arrives_at: null });
  });

  it("anyone in the home can set the second visit, only after the first", async () => {
    expect(await refused(db, rohan, "select public.set_cook_second_visit($1, '10:00')", [sharma])).toMatch(/after the first/);
    await as(db, rohan, "select public.set_cook_second_visit($1, '18:30')", [sharma]);
    expect((await facts(priya, sharma)).schedule).toMatchObject({ second_arrives_at: "18:30" });
    const c = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    expect(c.homes[0]!.schedule.second_arrives_at).toBe("18:30");
  });

  it("another home and signed-out visitors can't set it or see it", async () => {
    expect(await refused(db, anil, "select public.set_cook_second_visit($1, '19:00')", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.set_cook_second_visit($1, '19:00')", [sharma])).toMatch(/permission denied/);
    expect(await as(db, anil, "select second_arrives_at from public.links where household_id = $1", [sharma])).toEqual([]);
    expect(await refused(db, anil, "select public.set_cook_second_visit($1, '19:00')", [mehta])).toMatch(/Add your cook first/);
  });

  it("clearing it goes back to one visit", async () => {
    await as(db, priya, "select public.set_cook_second_visit($1, null)", [sharma]);
    expect((await facts(priya, sharma)).schedule!.second_arrives_at).toBeNull();
    await as(db, priya, "select public.set_cook_second_visit($1, '18:30')", [sharma]);
  });
});

describe("how much to make", () => {
  it("each dish's ingredients carry rough amounts for 4, and the visit says them for the number eating", async () => {
    const c = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    const lunch = c.homes[0]!.meals.find((m) => m.date === today && m.meal === "lunch")!;
    const rajma = lunch.dishes.find((d) => d.dish_id === "rajma")!;
    const r = rajma.ingredients.find((i) => i.item_id === "rajma")!;
    expect(r.shelf).toBe("dals");
    expect(Number(r.grams4)).toBeGreaterThan(0);
    const roti = lunch.dishes.find((d) => d.dish_id === "roti")!;
    expect(dishWithAmounts(roti, 6, spokenName)).toMatch(/^Roti: \d+$/);
    expect(dishWithAmounts(rajma, 4, spokenName)).toMatch(/cup rajma/);
  });

  it("the cook's side still never sees money or the list", async () => {
    const c = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    expect(JSON.stringify(c)).not.toMatch(/house_code|budget|kcal|price/);
  });
});
