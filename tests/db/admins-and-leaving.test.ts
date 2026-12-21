// Profile and home on a real database: admins let people in and make admins; only the super admin
// (who set up the home) removes an admin, and nobody removes them (tests/db/super-admin.test.ts);
// anyone can leave; the only admin hands over first, so a home always has an admin.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone();
const rohan = newPhone();
const neha = newPhone();
const anil = newPhone();
let sharma: string;
const id = async (name: string) => (await db.query("select id from public.members where username = $1", [name])).rows[0].id as string;
const row = async (name: string) => (await db.query("select role, status from public.members where username = $1", [name])).rows[0];

beforeAll(async () => {
  db = await freshDatabase("sorted_admins");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await db.query("update public.households set setup_step = 3 where id = $1", [sharma]);
  await as(db, anil, "select public.create_household('Mehta ghar', 'Anil')");
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, neha, "select public.request_join($1, 'Neha')", [code]);
  await as(db, priya, "select public.approve_member($1)", [await id("Rohan")]);
  await as(db, priya, "select public.approve_member($1)", [await id("Neha")]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("admins", () => {
  it("only an admin removes people, and not themselves", async () => {
    expect(await refused(db, rohan, "select public.remove_member($1)", [await id("Neha")])).toMatch(/Only the home's admin/);
    expect(await refused(db, priya, "select public.remove_member($1)", [await id("Priya")])).toMatch(/leave the home/);
  });

  it("another admin can't remove the person who set up the home", async () => {
    await as(db, priya, "select public.make_admin($1)", [await id("Rohan")]);
    expect(await refused(db, rohan, "select public.remove_member($1)", [await id("Priya")])).toMatch(/Priya set up this home/);
    expect(await row("Priya")).toEqual({ role: "admin", status: "active" });
  });

  it("an admin removes a member", async () => {
    await as(db, rohan, "select public.remove_member($1)", [await id("Neha")]);
    expect(await row("Neha")).toEqual({ role: "member", status: "removed" });
  });

  it("another home and signed-out visitors can't remove or make admins", async () => {
    expect(await refused(db, anil, "select public.make_admin($1)", [await id("Rohan")])).toBeTruthy();
    expect(await refused(db, anon, "select public.leave_home($1)", [sharma])).toMatch(/permission denied/);
    expect(await refused(db, anil, "select public.leave_home($1)", [sharma])).toMatch(/not in this home/);
  });
});

describe("leaving", () => {
  it("an admin can leave while another admin stays", async () => {
    await as(db, priya, "select public.leave_home($1)", [sharma]);
    expect(await row("Priya")).toEqual({ role: "member", status: "removed" });
  });

  it("the only admin hands over before leaving a home with others in it", async () => {
    const code = (await db.query("select house_code from public.households where id = $1", [sharma])).rows[0].house_code;
    const sam = newPhone();
    await as(db, sam, "select public.request_join($1, 'Sam')", [code]);
    await as(db, rohan, "select public.approve_member($1)", [await id("Sam")]);
    expect(await refused(db, rohan, "select public.leave_home($1)", [sharma])).toMatch(/Make someone else an admin/);
    await as(db, sam, "select public.leave_home($1)", [sharma]);
    expect(await row("Sam")).toEqual({ role: "member", status: "removed" });
    await as(db, rohan, "select public.leave_home($1)", [sharma]);
    expect(await row("Rohan")).toEqual({ role: "member", status: "removed" });
  });
});

describe("starting over in setup", () => {
  it("going back from the first setup screen deletes a home still in setup with nobody else in it", async () => {
    const kiran = newPhone();
    const home = (await as(db, kiran, "select public.create_household('Kiran ghar', 'Kiran') as r"))[0].r.household_id;
    await as(db, kiran, "select public.leave_home($1)", [home]);
    expect((await db.query("select count(*)::int as n from public.households where id = $1", [home])).rows[0].n).toBe(0);
  });

  it("a home that finished setup stays when its last person leaves", async () => {
    expect((await db.query("select count(*)::int as n from public.households where id = $1", [sharma])).rows[0].n).toBe(1);
  });
});
