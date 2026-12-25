// A house code and the name of someone in the home don't open it: the new phone waits until someone at
// home lets it in. Phones already in stay in, and a person alone in their home can still come back.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

type Phone = { kind: "user"; uid: string };
const phone = () => newPhone() as Phone;
let db: pg.Client;
let priya: Phone; // admin
let rohan: Phone; // member
let stranger: Phone; // has the house code, knows the names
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

describe("a stranger with the house code and a name", () => {
  it("waits, and sees and changes nothing of the home", async () => {
    for (const name of ["Priya", " priya ", "Rohan"]) {
      const who = phone();
      expect(await join(who, name)).toMatchObject({ status: "waiting", back: true });
      expect(await sees(who)).toBe(false);
      expect(await refused(db, who, "select public.home_facts($1)", [home])).toBeTruthy();
      expect(await refused(db, who, "select public.reset_house_code($1)", [home])).toMatch(/admin/);
      const rows = await as(db, who, "select username, status from public.members where household_id = $1", [home]);
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe("waiting");
    }
  });

  it("can't let itself in, and neither can another home or a signed-out visitor", async () => {
    const { member_id } = await join(stranger, "Priya");
    for (const who of [stranger, anil]) {
      expect(await refused(db, who, "select public.approve_member($1)", [member_id])).toMatch(/Only people in this home/);
      expect(await refused(db, who, "select public.remove_member($1)", [member_id])).toMatch(/Only people in this home/);
    }
    expect(await refused(db, anon, "select public.approve_member($1)", [member_id])).toMatch(/Only people in this home/);
  });

  it("asking again and again leaves one request, and No ends it without touching the person", async () => {
    const a = await join(stranger, "Priya");
    expect((await join(stranger, "Priya")).member_id).toBe(a.member_id);
    await sayNo(rohan, a.member_id!);
    expect(await as(db, stranger, "select id from public.members")).toEqual([]);
    expect(await me(priya)).toMatchObject({ username: "Priya", role: "admin" });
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
  it("is let back in by anyone at home, as themselves, and the old phone stays in", async () => {
    const before = await me(priya);
    const fresh = phone();
    const { member_id } = await join(fresh, "Priya");
    await letIn(rohan, member_id!);
    expect(await me(fresh)).toEqual(before);
    expect(await me(priya)).toEqual(before);
    expect((await db.query("select count(*)::int as n from public.members where household_id = $1", [home])).rows[0].n).toBe(2);
    expect(await join(fresh, "Priya")).toMatchObject({ status: "signed_in" });
  });

  it("can let themselves in from the phone they still have", async () => {
    const fresh = phone();
    await letIn(rohan, (await join(fresh, "Rohan")).member_id!);
    expect(await me(fresh)).toMatchObject({ username: "Rohan", role: "member" });
  });

  it("alone in the home, comes straight back in as before", async () => {
    await as(db, rohan, "select public.leave_home($1)", [home]);
    const fresh = phone();
    expect(await join(fresh, "Priya")).toMatchObject({ status: "signed_in", household_id: home });
    expect(await me(fresh)).toMatchObject({ role: "admin" });
  });

  it("a phone already in the home stays who it is, whatever name it types", async () => {
    expect(await join(rohan, "Priya")).toMatchObject({ status: "signed_in", member_id: (await me(rohan)).id });
    expect(await me(rohan)).toMatchObject({ username: "Rohan", role: "member" });
  });
});

it("a person who leaves takes the phones waiting as them along", async () => {
  await join(stranger, "Rohan");
  await as(db, rohan, "select public.leave_home($1)", [home]);
  expect(await as(db, stranger, "select id from public.members")).toEqual([]);
});

it("only the admin lets a new person in, as before", async () => {
  const { member_id } = await join(stranger, "Neha");
  expect(await refused(db, rohan, "select public.approve_member($1)", [member_id])).toMatch(/admin/);
  await letIn(priya, member_id!);
  expect(await sees(stranger)).toBe(true);
});

it("what the update does to phones already there: people in stay in, a second phone on a waiting name goes", async () => {
  // Same statement as in the migration, on rows the old version could have made.
  const neha = phone();
  await join(neha, "Neha");
  await db.query("update public.members set auth_user_ids = auth_user_ids || $1::uuid where username = 'Neha' and household_id = $2", [stranger.uid, home]);
  await db.query("update public.members set auth_user_ids = auth_user_ids || $1::uuid where username = 'Rohan' and household_id = $2", [anil.uid, home]);
  await db.query("update public.members set auth_user_ids = auth_user_ids[1:1] where status = 'waiting' and cardinality(auth_user_ids) > 1");
  expect(await as(db, stranger, "select id from public.members")).toEqual([]);
  expect(await as(db, neha, "select status from public.members")).toEqual([{ status: "waiting" }]);
  expect(await sees(anil)).toBe(true); // two phones on one person in the home both stay
});
