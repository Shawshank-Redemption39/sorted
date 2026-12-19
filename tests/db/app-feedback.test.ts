// Feedback about the app on a real database: a member's note is saved with their home and the
// screen, they can read it back, and no other home, signed-out visitor or cook can read it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
let sharma: string;
let mehta: string;

beforeAll(async () => {
  db = await freshDatabase("sorted_app_feedback");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("app feedback", () => {
  it("a member's note is saved with the home, the person and the screen", async () => {
    await as(db, priya, "select public.send_app_feedback($1, '/pick', '  The save button is hard to find  ')", [sharma]);
    const rows = (await db.query("select f.screen, f.message, m.username from public.app_feedback f join public.members m on m.id = f.member_id where f.household_id = $1", [sharma])).rows;
    expect(rows).toEqual([{ screen: "/pick", message: "The save button is hard to find", username: "Priya" }]);
  });

  it("the person who sent it can read it back", async () => {
    const mine = await as(db, priya, "select message from public.app_feedback");
    expect(mine.map((r) => r.message)).toEqual(["The save button is hard to find"]);
  });

  it("another home cannot read it, and neither can someone else at the same home", async () => {
    expect(await as(db, anil, "select * from public.app_feedback")).toEqual([]);
    expect(await as(db, rohan, "select * from public.app_feedback")).toEqual([]);
  });

  it("signed-out visitors get nothing", async () => {
    await refused(db, anon, "select * from public.app_feedback");
    await refused(db, anon, "select public.send_app_feedback($1, '/', 'hello')", [sharma]);
  });

  it("nobody can send feedback as another home, or write the table directly", async () => {
    await refused(db, anil, "select public.send_app_feedback($1, '/', 'hello')", [sharma]);
    await refused(db, priya, "insert into public.app_feedback (household_id, screen, message) values ($1, '/', 'x')", [sharma]);
    expect(mehta).toBeTruthy();
  });

  it("an empty note is refused", async () => {
    await refused(db, priya, "select public.send_app_feedback($1, '/', '   ')", [sharma]);
  });
});
