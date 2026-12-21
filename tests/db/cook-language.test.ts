// The cook's WhatsApp language on a real database: Hinglish by default, set by a member of a
// home she works in or by the bot when she asks, and the same in every home she works in.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar (a different home)
const PHONE = "+919800000071";
let sharma: string;
let mehta: string;

const facts = async (who: typeof priya, home: string) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_language");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Kushbu', $2, '10:30', '{}', '{dinner}')", [sharma, PHONE]);
  await as(db, anil, "select public.set_cook($1, 'Kushbu didi', $2, '12:00', '{}', '{lunch}')", [mehta, PHONE]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("the cook's WhatsApp language", () => {
  it("is Hinglish until someone picks another", async () => {
    expect((await facts(priya, sharma)).cook!.language).toBe("hinglish");
  });

  it("any member of her home can set it; another home or a stranger cannot", async () => {
    expect(await refused(db, anil, "select public.set_cook_language($1, 'en')", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.set_cook_language($1, 'en')", [sharma])).toBeTruthy();
    expect(await refused(db, priya, "select public.set_cook_language($1, 'fr')", [sharma])).toMatch(/Choose a language/);
    await as(db, rohan, "select public.set_cook_language($1, 'en')", [sharma]);
    expect((await facts(priya, sharma)).cook!.language).toBe("en");
    // It is her own setting, so the other home she works in sees it too.
    expect((await facts(anil, mehta)).cook!.language).toBe("en");
  });

  it("the bot can change it when she asks; the app cannot call the bot's step", async () => {
    const id = (await db.query("select id from public.cooks where phone = $1", [PHONE])).rows[0].id;
    expect(await refused(db, priya, "select public.bot_set_language($1, 'hinglish')", [id])).toBeTruthy();
    await db.query("set role service_role; select public.bot_set_language($1, 'hinglish'); reset role;".replace("$1", `'${id}'`));
    expect((await facts(priya, sharma)).cook!.language).toBe("hinglish");
  });

  it("a home with no cook gets a clear refusal", async () => {
    const lone = newPhone();
    const home = (await as(db, lone, "select public.create_household('Khan ghar', 'Sana') as r"))[0].r.household_id;
    expect(await refused(db, lone, "select public.set_cook_language($1, 'en')", [home])).toMatch(/Add your cook first/);
  });
});
