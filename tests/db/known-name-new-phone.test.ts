// Being let in is for the first time only: the house code and the name of someone in the home open it at
// once, on any phone. A new name, or someone who left or was removed, waits for the admin.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

type Phone = { kind: "user"; uid: string };
const phone = () => newPhone() as Phone;
let db: pg.Client;
let priya: Phone; // admin
let rohan: Phone; // member
let stranger: Phone; // has the house code
let anil: Phone; // another home's admin
let home: string;
let code: string;

const join = async (who: Phone, name: string) => (await as(db, who, "select public.request_join($1, $2) as r", [code, name]))[0].r as { status: string; member_id?: string; back?: boolean };
const sees = async (who: Phone) => (await as(db, who, "select id from public.households where id = $1", [home])).length === 1;
const me = async (who: Phone) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f.me as { id: string; username: string; role: string };
const letIn = (who: Phone, id: string) => as(db, who, "select public.approve_member($1)", [id]);
const sayNo = (who: Phone, id: string) => as(db, who, "select public.remove_member($1)", [id]);

beforeAll(async () => {
  db = await freshDatabase("sorted_known_name");
}, 60_000);
afterAll(async () => {
  await db?.end();
});
beforeEach(async () => {
  [priya, rohan, stranger, anil] = [phone(), phone(), phone(), phone()];
  const r = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r;
  [home, code] = [r.household_id, r.house_code];
  await letIn(priya, (await join(rohan, "Rohan")).member_id!);
  await as(db, anil, "select public.create_household('Mehta ghar', 'Anil')");
});

describe("a new name", () => {
  it("waits, sees nothing of the home, and can't let itself in", async () => {
    const { status, member_id } = await join(stranger, "Neha");
    expect(status).toBe("waiting");
    expect(await sees(stranger)).toBe(false);
    expect(await refused(db, stranger, "select public.home_facts($1)", [home])).toBeTruthy();
    for (const who of [stranger, anil, anon]) expect(await refused(db, who, "select public.approve_member($1)", [member_id])).toMatch(/admin/);
  });

  it("isn't let in along with a new person whose name it typed", async () => {
    const neha = phone();
    const { member_id } = await join(neha, "Neha");
    expect(await join(stranger, "Neha")).toEqual({ status: "name_waiting" });
    await letIn(priya, member_id!);
    expect(await sees(neha)).toBe(true);
    expect(await sees(stranger)).toBe(false);
  });

  it("taking a removed person's name waits for the admin, on its own", async () => {
    await sayNo(priya, (await me(rohan)).id);
    expect(await sees(rohan)).toBe(false);
    const r = await join(stranger, "Rohan");
    expect(r).toMatchObject({ status: "waiting" });
    expect(r.back).toBeUndefined();
    expect(await sees(stranger)).toBe(false);
  });
});

describe("someone who lives there, on a new phone", () => {
  it("comes straight back in as themselves, and the old phone stays in", async () => {
    for (const [who, name] of [[priya, " priya "], [rohan, "Rohan"]] as const) {
      const before = await me(who);
      const fresh = phone();
      expect(await join(fresh, name)).toMatchObject({ status: "signed_in", household_id: home, member_id: before.id });
      expect(await me(fresh)).toEqual(before);
      expect(await me(who)).toEqual(before);
      expect(await join(fresh, name)).toMatchObject({ status: "signed_in" });
    }
    expect((await db.query("select count(*)::int as n from public.members where household_id = $1", [home])).rows[0].n).toBe(2);
  });

  it("finds Zepto still connected", async () => {
    await as(db, { kind: "service" } as any, "select public.zepto_srv_connect($1, $2, 'sealed')", [home, (await me(priya)).id]);
    const fresh = phone();
    await join(fresh, "Priya");
    expect((await as(db, fresh, "select public.zepto_facts($1) as z", [home]))[0].z).toMatchObject({ connected: true, needs_signin: false });
  });

  it("a phone already in the home stays who it is, whatever name it types", async () => {
    expect(await join(rohan, "Priya")).toMatchObject({ status: "signed_in", member_id: (await me(rohan)).id });
    expect(await me(rohan)).toMatchObject({ username: "Rohan", role: "member" });
  });
});

it("after leaving, the name waits for the admin again", async () => {
  await as(db, rohan, "select public.leave_home($1)", [home]);
  expect(await join(rohan, "Rohan")).toMatchObject({ status: "waiting" });
  expect(await sees(rohan)).toBe(false);
});

it("only the admin lets a new person in, as before", async () => {
  const { member_id } = await join(stranger, "Neha");
  expect(await refused(db, rohan, "select public.approve_member($1)", [member_id])).toMatch(/admin/);
  await letIn(priya, member_id!);
  expect(await sees(stranger)).toBe(true);
});

it("what the update does to phones that were waiting to come back: they are in, as that person", async () => {
  const { id } = await me(rohan);
  await db.query("insert into public.members (household_id, username, auth_user_ids, role, status, return_of) values ($1, 'Rohan', array[$2::uuid], 'member', 'waiting', $3)", [home, stranger.uid, id]);
  const sql = readFileSync(new URL("../../supabase/migrations/20261227140000_let_in_once.sql", import.meta.url), "utf8");
  await db.query(sql.slice(sql.indexOf("-- Phones waiting to come back")));
  expect(await me(stranger)).toMatchObject({ id, username: "Rohan" });
  expect(await me(rohan)).toMatchObject({ id });
  expect((await db.query("select 1 from public.members where return_of is not null")).rows).toEqual([]);
});
