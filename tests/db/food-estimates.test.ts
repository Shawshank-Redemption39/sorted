// Food estimates on a real database: the catalog carries weights and food values, a home's
// weekly budget is set only by its admin, and no other home and not the cook can read it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { CookFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
const rekha = newPhone(); // the cook, signed in to her side
const REKHA = "+919800000051";
let sharma: string;
let mehta: string;

beforeAll(async () => {
  db = await freshDatabase("sorted_food_estimates");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '10:30', '{}', '{lunch,dinner}')", [sharma, REKHA]);
  await db.query("update public.links set consent_at = now() where cook_id = (select id from public.cooks where phone = $1)", [REKHA]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = $2", [(rekha as { uid: string }).uid, REKHA]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("food estimates", () => {
  it("every item a dish is made of has a weight and food values", async () => {
    const rows = await db.query(`
      select distinct i.id from public.recipe_ingredients ri join public.items i on i.id = ri.item_id
      where ri.role <> 'masala' and (i.kcal_100g is null or (ri.amount_kind = 'count' and i.grams_piece is null)
        or (ri.amount_kind = 'lot' and i.grams_lot is null and i.grams_piece is null))`);
    expect(rows.rows).toEqual([]);
  });

  it("a signed-in person can read the food values", async () => {
    const r = await as(db, rohan, "select kcal_100g, grams_lot from public.items where id = 'toor_dal'");
    expect(Number(r[0].kcal_100g)).toBe(335);
    expect(Number(r[0].grams_lot)).toBe(200);
  });

  it("only the home's admin sets the weekly budget", async () => {
    await as(db, priya, "select public.set_food_budget($1, 3000)", [sharma]);
    expect(await refused(db, rohan, "select public.set_food_budget($1, 5000)", [sharma])).toBeTruthy();
    expect(await refused(db, anil, "select public.set_food_budget($1, 5000)", [sharma])).toBeTruthy();
    expect(await refused(db, priya, "select public.set_food_budget($1, 5)", [sharma])).toBeTruthy();
    const r = await as(db, rohan, "select food_budget_week_inr from public.households where id = $1", [sharma]);
    expect(r[0].food_budget_week_inr).toBe(3000);
  });

  it("another home and the cook never see it", async () => {
    expect(await as(db, anil, "select food_budget_week_inr from public.households where id = $1", [sharma])).toEqual([]);
    expect(await as(db, rekha, "select food_budget_week_inr from public.households where id = $1", [sharma])).toEqual([]);
    const f = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    // 3000 on its own: a random home id can have those digits inside it.
    expect(JSON.stringify(f)).not.toMatch(/budget|(?<![\w-])3000(?![\w-])|kcal/);
  });

  it("signed-out visitors can't set it", async () => {
    expect(await refused(db, anon, "select public.set_food_budget($1, 3000)", [mehta])).toMatch(/permission denied/);
  });
});
