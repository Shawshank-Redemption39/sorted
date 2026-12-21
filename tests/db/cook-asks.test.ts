// What the cook asks for waits for the family's OK: it shows as waiting, stays out of the 7 pm
// Zepto fill, and only a member of that home can approve it. The family's own adds need no OK.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused, service } from "./helpers.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // Sharma ghar
const anil = newPhone(); // Mehta ghar
const PHONE = "+919800000081";
let sharma: string;
let mehta: string;

const facts = async (home: string) => (await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
const due = async (home: string) => ((await as(db, service, "select public.zepto_srv_list_due($1, true) as d", [home]))[0].d as { name: string }[]).map((r) => r.name).sort();

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_asks");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  await as(db, priya, "select public.set_cook($1, 'Kushbu', $2, '10:30', '{}', '{dinner}')", [sharma, PHONE]);
  await as(db, priya, `select public.add_to_list($1, '[{"name":"Spinach"}]')`, [sharma]);
  await as(db, service, `select public.bot_report_missing($1, private.today_ist() + 1, '[{"item_id":null,"name":"Paneer","status":"out","for_meals":["dinner"]},{"item_id":null,"name":"Tomato","status":"low","for_meals":["dinner"]}]')`, [sharma]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("the cook's asks", () => {
  it("wait for the family's OK; the family's own adds don't", async () => {
    const list = (await facts(sharma)).list;
    expect(list.filter((r) => r.waiting).map((r) => r.name).sort()).toEqual(["Paneer", "Tomato"]);
    expect(list.find((r) => r.name === "Spinach")!.waiting).toBe(false);
  });

  it("stay out of the Zepto fill until approved", async () => {
    expect(await due(sharma)).toEqual(["Spinach"]);
  });

  it("only a member of the home can approve them", async () => {
    expect(await refused(db, anil, "select public.approve_cook_items($1, null)", [sharma])).toBeTruthy();
    expect(await refused(db, anon, "select public.approve_cook_items($1, null)", [sharma])).toBeTruthy();
    // Approving in your own home never touches another home's rows.
    expect((await as(db, anil, "select public.approve_cook_items($1, null) as n", [mehta]))[0].n).toBe(0);
    const paneer = (await facts(sharma)).list.find((r) => r.name === "Paneer")!.id;
    expect((await as(db, priya, "select public.approve_cook_items($1, $2) as n", [sharma, [paneer]]))[0].n).toBe(1);
    expect(await due(sharma)).toEqual(["Paneer", "Spinach"]);
    expect((await as(db, priya, "select public.approve_cook_items($1, null) as n", [sharma]))[0].n).toBe(1);
    expect((await facts(sharma)).list.some((r) => r.waiting)).toBe(false);
    expect(await due(sharma)).toEqual(["Paneer", "Spinach", "Tomato"]);
  });
});
