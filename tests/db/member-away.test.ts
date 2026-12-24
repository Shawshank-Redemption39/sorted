// Away for a few days: one call marks a person out of every meal the cook makes in a stretch,
// and takes them back in. It only ever writes "out" notes, so the number the cook sees follows.
// Only people of the home can do it, for people of the home.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone(); // Sharma ghar
const rahul = newPhone(); // Sharma ghar
const anil = newPhone(); // Mehta ghar
let sharma: string;
let rid: string;
let pid: string;

const outs = async (member: string) =>
  (await db.query("select (date - private.today_ist())::int as d, meal from public.meal_notes where household_id = $1 and kind = 'out' and member_id = $2 order by date, meal", [sharma, member])).rows.map((r) => `${r.d}${r.meal[0]}`);
const away = async (who: typeof priya, member: string, from: number, back: number) =>
  (await as(db, who, `select public.set_member_away($1, $2, private.today_ist() + ${from}, private.today_ist() + ${back}) as id`, [sharma, member]))[0].id as string;
const end = (who: typeof priya, trip: string) => as(db, who, "select public.end_member_away($1, $2)", [sharma, trip]);
const trips = async (member: string) =>
  ((await as(db, priya, "select public.home_facts($1) as f", [sharma]))[0].f.away as { member_id: string; from: string; back: string; id: string }[]).filter((a) => a.member_id === member);
const day = async (n: number) => (await db.query(`select (private.today_ist() + ${n})::text as d`)).rows[0].d as string;
const people = async (day: number, meal: string) => (await db.query(`select private.people_for($1, private.today_ist() + ${day}, $2) as n`, [sharma, meal])).rows[0].n as number;

beforeAll(async () => {
  db = await freshDatabase("sorted_member_away");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r");
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rahul, "select public.request_join($1, 'Rahul')", [code]);
  rid = (await db.query("select id from public.members where username = 'Rahul'")).rows[0].id;
  pid = (await db.query("select id from public.members where username = 'Priya'")).rows[0].id;
  await as(db, priya, "select public.approve_member($1)", [rid]);
  await db.query("update public.households set eaters = 4 where id = $1", [sharma]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("away for a few days", () => {
  it("marks every lunch and dinner from the first day to the day before they are back, and keeps the trip", async () => {
    const id = await away(priya, rid, 1, 4);
    expect(await outs(rid)).toEqual(["1d", "1l", "2d", "2l", "3d", "3l"]);
    expect(await people(2, "dinner")).toBe(3);
    expect(await people(4, "lunch")).toBe(4); // back for the first meal of that day
    expect(await trips(rid)).toEqual([{ id, member_id: rid, name: "Rahul", from: await day(1), back: await day(4) }]);
  });

  it("one meal tapped back in leaves the trip, and its line, as they are", async () => {
    await as(db, priya, "select public.set_member_out($1, private.today_ist() + 2, 'dinner', $2, false)", [sharma, rid]);
    expect(await people(2, "dinner")).toBe(4);
    expect(await trips(rid)).toHaveLength(1);
  });

  it("ending one trip leaves a later trip, and a single meal out after it, alone", async () => {
    const [first] = await trips(rid);
    const later = await away(priya, rid, 8, 10);
    await as(db, rahul, "select public.set_member_out($1, private.today_ist() + 6, 'dinner', $2, true)", [sharma, rid]);
    await end(rahul, first!.id);
    expect(await outs(rid)).toEqual(["6d", "8d", "8l", "9d", "9l"]);
    expect((await trips(rid)).map((t) => t.id)).toEqual([later]);
    await end(priya, later);
    await as(db, rahul, "select public.set_member_out($1, private.today_ist() + 6, 'dinner', $2, false)", [sharma, rid]);
    expect(await outs(rid)).toEqual([]);
  });

  it("someone already out for one meal is not counted twice, and an overlapping trip joins: the earlier first day, the new back day", async () => {
    await as(db, rahul, "select public.set_member_out($1, private.today_ist() + 5, 'dinner', $2, true)", [sharma, rid]);
    await away(rahul, rid, 5, 7);
    expect(await people(5, "dinner")).toBe(3);
    // A later trip that overlaps makes it longer; the days already marked stay.
    await away(priya, rid, 6, 9);
    let t = await trips(rid);
    expect(t).toHaveLength(1);
    expect([t[0]!.from, t[0]!.back]).toEqual([await day(5), await day(9)]);
    expect(await outs(rid)).toEqual(["5d", "5l", "6d", "6l", "7d", "7l", "8d", "8l"]);
    // Marked again with an earlier back day: the trip is shortened.
    await away(priya, rid, 6, 7);
    t = await trips(rid);
    expect([t[0]!.from, t[0]!.back]).toEqual([await day(5), await day(7)]);
    expect(await outs(rid)).toEqual(["5d", "5l", "6d", "6l"]);
    // A trip that starts the day they are back only touches: both stay as they are.
    await away(priya, rid, 7, 9);
    t = await trips(rid);
    expect(t.map((x) => [x.from, x.back])).toEqual([[await day(5), await day(7)], [await day(7), await day(9)]]);
    expect(await outs(rid)).toEqual(["5d", "5l", "6d", "6l", "7d", "7l", "8d", "8l"]);
    await end(priya, t[1]!.id);
    expect(await outs(rid)).toEqual(["5d", "5l", "6d", "6l"]);
  });

  it("Back now, part way through: today and the rest come back, and the trip ends today", async () => {
    await db.query("update public.member_away set from_date = private.today_ist() - 1 where member_id = $1", [rid]);
    await db.query("insert into public.meal_notes (household_id, date, meal, kind, member_id) values ($1, private.today_ist(), 'dinner', 'out', $2)", [sharma, rid]);
    expect(await trips(rid)).toHaveLength(1); // still shown on a day inside it, the last one too
    await end(priya, (await trips(rid))[0]!.id);
    expect(await outs(rid)).toEqual([]);
    expect(await trips(rid)).toEqual([]);
  });

  it("everyone away still leaves a number the cook can read", async () => {
    const a = await away(priya, rid, 8, 10);
    const b = await away(priya, pid, 8, 10);
    expect(await people(8, "dinner")).toBeGreaterThanOrEqual(1);
    await end(priya, a);
    await end(priya, b);
  });

  it("someone removed from the home is no longer out of coming meals", async () => {
    await away(priya, rid, 3, 5);
    await db.query("update public.members set status = 'removed' where id = $1", [rid]);
    expect(await outs(rid)).toEqual([]);
    expect(await trips(rid)).toEqual([]);
    expect(await people(3, "dinner")).toBe(4);
    await db.query("update public.members set status = 'active' where id = $1", [rid]);
  });

  it("refuses a past day, a backwards stretch, more than a month, and a stranger; another home reads no trips", async () => {
    expect(await refused(db, priya, "select public.set_member_away($1, $2, private.today_ist() - 1, private.today_ist() + 2)", [sharma, rid])).toMatch(/passed/);
    expect(await refused(db, priya, "select public.set_member_away($1, $2, private.today_ist() + 3, private.today_ist() + 3)", [sharma, rid])).toMatch(/Pick the day/);
    expect(await refused(db, priya, "select public.set_member_away($1, $2, private.today_ist(), private.today_ist() + 40)", [sharma, rid])).toMatch(/month/);
    const aid = (await db.query("select id from public.members where username = 'Anil'")).rows[0].id;
    expect(await refused(db, priya, "select public.set_member_away($1, $2, private.today_ist() + 1, private.today_ist() + 3)", [sharma, aid])).toMatch(/not in this home/);
    expect(await refused(db, anil, "select public.set_member_away($1, $2, private.today_ist() + 1, private.today_ist() + 3)", [sharma, rid])).toBeTruthy();
    const id = await away(priya, rid, 1, 3);
    expect(await as(db, anil, "select id from public.member_away")).toEqual([]);
    expect(await as(db, priya, "select id from public.member_away")).toEqual([{ id }]);
    expect(await refused(db, priya, "insert into public.member_away (household_id, member_id, from_date, back_date) values ($1, $2, current_date, current_date + 1)", [sharma, rid])).toBeTruthy();
    await end(anil, id).catch(() => null);
    expect(await trips(rid)).toHaveLength(1);
  });
});
