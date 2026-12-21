// The super admin: the person who set up the home removes anyone, admins too. Other admins remove
// only plain members, and nobody removes the super admin. Another home can't remove anyone here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone(); // set up the Sharma home
const rahul = newPhone(); // made admin
const aryan = newPhone(); // made admin
const meera = newPhone(); // member
const anil = newPhone(); // Mehta home
let sharma: string;
const id = async (name: string) => (await db.query("select id from public.members where username = $1", [name])).rows[0].id as string;
const status = async (name: string) => (await db.query("select status from public.members where username = $1", [name])).rows[0].status as string;

beforeAll(async () => {
  db = await freshDatabase("sorted_super_admin");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, anil, "select public.create_household('Mehta ghar', 'Anil')");
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  for (const [who, name] of [[rahul, "Rahul"], [aryan, "Aryan"], [meera, "Meera"]] as const) {
    await as(db, who, "select public.request_join($1, $2)", [code, name]);
    await as(db, priya, "select public.approve_member($1)", [await id(name)]);
  }
  await as(db, priya, "select public.make_admin($1)", [await id("Rahul")]);
  await as(db, priya, "select public.make_admin($1)", [await id("Aryan")]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("the super admin", () => {
  it("is the person who set up the home", async () => {
    expect((await db.query("select private.super_admin($1) as s", [sharma])).rows[0].s).toBe(await id("Priya"));
  });

  it("nobody else removes the super admin, and another admin can't remove an admin", async () => {
    expect(await refused(db, rahul, "select public.remove_member($1)", [await id("Priya")])).toMatch(/Priya set up this home/);
    expect(await refused(db, rahul, "select public.remove_member($1)", [await id("Aryan")])).toMatch(/Only Priya can remove an admin/);
    expect(await refused(db, meera, "select public.remove_member($1)", [await id("Rahul")])).toBeTruthy();
    expect(await refused(db, anil, "select public.remove_member($1)", [await id("Meera")])).toBeTruthy();
    expect(await status("Aryan")).toBe("active");
  });

  it("the super admin removes an admin; other admins still remove plain members", async () => {
    await as(db, priya, "select public.remove_member($1)", [await id("Aryan")]);
    expect(await status("Aryan")).toBe("removed");
    await as(db, rahul, "select public.remove_member($1)", [await id("Meera")]);
    expect(await status("Meera")).toBe("removed");
  });
});
