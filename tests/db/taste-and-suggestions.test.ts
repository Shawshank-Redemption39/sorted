// How a home eats and Sorted's suggestions on a real database: the taste is the home's own,
// a suggestion never overwrites a meal someone picked, "Looks good" makes it the home's, and
// the cook's side never sees the taste.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { CookFacts, HomeFacts } from "../../packages/shared/src/index.ts";
import { addDays, ist } from "../../packages/engines/src/days/days.ts";

let db: pg.Client;
const priya = newPhone();
const rohan = newPhone();
const anil = newPhone();
const rekha = newPhone();
const REKHA = "+919800000081";
let sharma: string;
let mehta: string;
const tomorrow = addDays(ist(new Date()).date, 1);

const facts = async (who = priya, home = sharma) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
const meal = (f: HomeFacts, m: string) => f.meals.find((x) => x.date === tomorrow && x.meal === m);

beforeAll(async () => {
  db = await freshDatabase("sorted_taste");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '11:00', '{}', '{lunch,dinner}')", [sharma, REKHA]);
  await db.query("update public.links set consent_at = now() where cook_id = (select id from public.cooks where phone = $1)", [REKHA]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = $2", [(rekha as { uid: string }).uid, REKHA]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("how the home eats", () => {
  it("starts veg with no regulars, and anyone in the home can set it", async () => {
    expect((await facts()).household).toMatchObject({ diet: "veg", no_onion_garlic: false, regulars: [] });
    await as(db, rohan, "select public.set_home_taste($1, 'jain', true, '{rajma,dal_tadka,aloo_gobi}')", [sharma]);
    expect((await facts()).household).toMatchObject({ diet: "jain", no_onion_garlic: true, regulars: ["rajma", "dal_tadka", "aloo_gobi"] });
  });

  it("refuses unknown diets and dishes", async () => {
    expect(await refused(db, priya, "select public.set_home_taste($1, 'vegan', false, '{}')", [sharma])).toMatch(/Choose veg/);
    expect(await refused(db, priya, "select public.set_home_taste($1, 'veg', false, '{not_a_dish}')", [sharma])).toMatch(/Unknown dish/);
  });

  it("another home and signed-out visitors can't read or set it", async () => {
    expect(await refused(db, anil, "select public.set_home_taste($1, 'veg', false, '{}')", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.set_home_taste($1, 'veg', false, '{}')", [sharma])).toMatch(/permission denied/);
    expect(await as(db, anil, "select diet, regulars from public.households where id = $1", [sharma])).toEqual([]);
  });

  it("the cook's side never sees it", async () => {
    const c = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    expect(JSON.stringify(c)).not.toMatch(/jain|regulars|no_onion_garlic/);
  });
});

describe("Sorted's suggestions", () => {
  it("fills an empty meal as suggested", async () => {
    const r = await as(db, priya, `select public.suggest_meal($1, $2, 'lunch', '[{"dish_id":"rajma"},{"dish_id":"roti"}]') as ok`, [sharma, tomorrow]);
    expect(r[0].ok).toBe(true);
    const m = meal(await facts(), "lunch")!;
    expect(m.suggested).toBe(true);
    expect(m.picked_by).toBeNull();
    expect(m.dishes.map((d) => d.dish_id)).toEqual(["rajma", "roti"]);
  });

  it("never overwrites a meal someone picked", async () => {
    await as(db, rohan, `select public.plan_meal($1, $2, 'dinner', '[{"dish_id":"dal_tadka"}]')`, [sharma, tomorrow]);
    const r = await as(db, priya, `select public.suggest_meal($1, $2, 'dinner', '[{"dish_id":"rajma"}]') as ok`, [sharma, tomorrow]);
    expect(r[0].ok).toBe(false);
    const m = meal(await facts(), "dinner")!;
    expect(m.suggested).toBe(false);
    expect(m.dishes.map((d) => d.dish_id)).toEqual(["dal_tadka"]);
  });

  it("changing a suggested meal by hand makes it the home's", async () => {
    await as(db, rohan, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"aloo_gobi"}]')`, [sharma, tomorrow]);
    expect(meal(await facts(), "lunch")!.suggested).toBe(false);
  });

  it("Looks good confirms the day; another home can't", async () => {
    await db.query("update public.meals set suggested = true where household_id = $1 and date = $2", [sharma, tomorrow]);
    expect(await refused(db, anil, "select public.confirm_day($1, $2)", [sharma, tomorrow])).toBeTruthy();
    await as(db, priya, "select public.confirm_day($1, $2)", [sharma, tomorrow]);
    const f = await facts();
    expect(f.meals.filter((m) => m.date === tomorrow).every((m) => !m.suggested)).toBe(true);
    expect(await refused(db, anil, `select public.suggest_meal($1, $2, 'breakfast', '[]')`, [sharma, tomorrow])).toBeTruthy();
    expect((await facts(anil, mehta)).meals).toEqual([]);
  });
});

describe("what the day needs, after Looks good", () => {
  it("adds what's left after 'We have it' to the list for that day, without counting as the cook's check", async () => {
    const n = await as(db, priya, `select public.add_for_day($1, $2, '[{"item_id":"rajma","name":"Rajma","for_meals":["lunch"]},{"item_id":"onion","name":"Onion","for_meals":["lunch","dinner"]}]', null) as n`, [sharma, tomorrow]);
    expect(n[0].n).toBe(2);
    const f = await facts();
    expect(f.list.map((r) => [r.name, r.for_date, r.source]).sort()).toEqual([["Onion", tomorrow, "family"], ["Rajma", tomorrow, "family"]]);
    expect(meal(f, "lunch")!.checked_at).toBeNull();
  });

  it("another home and signed-out visitors can't add", async () => {
    expect(await refused(db, anil, `select public.add_for_day($1, $2, '[]', null)`, [sharma, tomorrow])).toBeTruthy();
    expect(await refused(db, anon, `select public.add_for_day($1, $2, '[]', null)`, [sharma, tomorrow])).toMatch(/permission denied/);
  });
});
