// The cook's gender on a real database: not said by default, set only by the home's admin,
// kept per home, and never shown to another home or to the cook.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { CookFacts, HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
const cook = newPhone(); // the cook, signed in to the cook's side
const PHONE = "+919800000061";
let sharma: string;
let mehta: string;

const facts = async (who: typeof priya, home: string) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_gender");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  // The same cook works in both homes.
  await as(db, priya, "select public.set_cook($1, 'Raju', $2, '10:30', '{}', '{lunch,dinner}')", [sharma, PHONE]);
  await as(db, anil, "select public.set_cook($1, 'Raju bhaiya', $2, '12:00', '{}', '{lunch}')", [mehta, PHONE]);
  await db.query("update public.links set consent_at = now() where cook_id = (select id from public.cooks where phone = $1)", [PHONE]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = $2", [(cook as { uid: string }).uid, PHONE]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("the cook's gender", () => {
  it("is not said until the home says it", async () => {
    const f = await facts(priya, sharma);
    expect(f.cook).toMatchObject({ name: "Raju", gender: null });
  });

  it("a home with no cook still gets its facts", async () => {
    const lone = newPhone();
    const home = (await as(db, lone, "select public.create_household('Khan ghar', 'Sana') as r"))[0].r.household_id;
    const f = await facts(lone, home);
    expect(f.cook).toBeNull();
    expect(f.household.name).toBe("Khan ghar");
    expect(await refused(db, lone, "select public.set_cook_gender($1, 'male')", [home])).toMatch(/Add your cook first/);
  });

  it("only the home's admin can set it, to woman, man or not said", async () => {
    expect(await refused(db, rohan, "select public.set_cook_gender($1, 'male')", [sharma])).toBeTruthy();
    expect(await refused(db, anil, "select public.set_cook_gender($1, 'male')", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.set_cook_gender($1, 'male')", [sharma])).toBeTruthy();
    expect(await refused(db, priya, "select public.set_cook_gender($1, 'other')", [sharma])).toMatch(/Choose woman, man/);
    await as(db, priya, "select public.set_cook_gender($1, 'male')", [sharma]);
    expect((await facts(priya, sharma)).cook!.gender).toBe("male");
    expect((await facts(rohan, sharma)).cook!.gender).toBe("male"); // everyone in the home sees the same words
  });

  it("another home never sees it, and keeps its own", async () => {
    expect((await facts(anil, mehta)).cook!.gender).toBeNull();
    expect(await refused(db, anil, "select public.home_facts($1)", [sharma])).toBeTruthy();
    expect(await as(db, anil, "select cook_gender from public.links where household_id = $1", [sharma])).toEqual([]);
  });

  it("the cook's side is never told what a home said", async () => {
    const f = (await as(db, cook, "select public.cook_facts() as f"))[0].f as CookFacts;
    expect(f.homes.length).toBe(2);
    expect(JSON.stringify(f)).not.toMatch(/gender|"male"|"female"/);
  });

  it("setting it back to not said works, and saving the cook again keeps it", async () => {
    await as(db, priya, "select public.set_cook($1, 'Raju', $2, '11:00', '{}', '{lunch,dinner}')", [sharma, PHONE]);
    expect((await facts(priya, sharma)).cook!.gender).toBe("male");
    await as(db, priya, "select public.set_cook_gender($1, null)", [sharma]);
    expect((await facts(priya, sharma)).cook!.gender).toBeNull();
  });

  it("the app can't call the inner facts function, and nobody signed out can call anything", async () => {
    expect(await refused(db, priya, "select private.home_facts_core($1)", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.home_facts($1)", [sharma])).toBeTruthy();
  });
});
