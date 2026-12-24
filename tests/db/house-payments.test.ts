// What the home spent and who paid: Zepto orders paid through Sorted, the cook's pay, and what
// people type in themselves. Another home sees none of it, and can't add to it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";

let db: pg.Client;
const priya = newPhone(); // Sharma ghar, admin
const rohan = newPhone(); // Sharma ghar, member
const anil = newPhone(); // Mehta ghar
let sharma: string;
let mehta: string;
let priyaId: string;
let rohanId: string;

type Spend = {
  month: string;
  total_inr: number;
  by_what: { what: string; total_inr: number }[];
  people: { id: string | null; name: string; total_inr: number }[];
  payments: { id: string; kind: string; what: string; note: string | null; amount_inr: number; paid_by: string | null; paid_by_id: string | null; paid_on: string; removable: boolean }[];
  last_month: { month: string; total_inr: number };
};
const spend = async (who = priya, home = sharma) => (await as(db, who, "select public.home_spend($1) as s", [home]))[0].s as Spend;

beforeAll(async () => {
  db = await freshDatabase("sorted_house_payments");
  const made = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r;
  sharma = made.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  priyaId = (await db.query("select id from public.members where household_id = $1 and username = 'Priya'", [sharma])).rows[0].id;
  // Rohan joins and is let in.
  rohanId = (await db.query("insert into public.members (household_id, username, auth_user_ids, status) values ($1, 'Rohan', array[$2::uuid], 'active') returning id", [sharma, (rohan as any).uid])).rows[0].id;
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("what the home spent, and who paid", () => {
  it("starts at nothing, with everyone in the home listed", async () => {
    const s = await spend();
    expect(s.total_inr).toBe(0);
    expect(s.people.map((p) => [p.name, p.total_inr])).toEqual([["Priya", 0], ["Rohan", 0]]);
    expect(s.payments).toEqual([]);
  });

  it("someone types in what they paid; it counts for them", async () => {
    await as(db, priya, "select public.add_payment($1, 240, 'vegetables')", [sharma]);
    const s = await spend();
    expect(s.total_inr).toBe(240);
    expect(s.people.find((p) => p.name === "Priya")!.total_inr).toBe(240);
    expect(s.payments[0]).toMatchObject({ kind: "typed", what: "vegetables", amount_inr: 240, paid_by: "Priya", removable: true });
  });

  it("it can be added for someone else in the home, and they can remove it", async () => {
    await as(db, priya, "select public.add_payment($1, 96, 'milk', $2, 'two packets')", [sharma, rohanId]);
    let s = await spend(rohan);
    expect(s.total_inr).toBe(336);
    const milk = s.payments.find((p) => p.what === "milk")!;
    expect(milk).toMatchObject({ paid_by: "Rohan", note: "two packets", removable: true });
    // Rohan can't remove Priya's own payment (he neither added it nor paid it, and isn't an admin).
    const veg = s.payments.find((p) => p.what === "vegetables")!;
    expect(veg.removable).toBe(false);
    expect(await refused(db, rohan, "select public.remove_payment($1)", [veg.id])).toMatch(/Only the person who added this/);
    await as(db, rohan, "select public.remove_payment($1)", [milk.id]);
    s = await spend();
    expect(s.total_inr).toBe(240);
  });

  it("a Zepto order paid through Sorted and the cook's pay add themselves", async () => {
    await db.query("insert into public.zepto_orders (household_id, zepto_order_id, status, total_paise, placed_by, placed_by_name, paid_at) values ($1, 'Z1', 'paid', 18250, $2, 'Rohan', now())", [sharma, rohanId]);
    await db.query("insert into public.zepto_orders (household_id, zepto_order_id, status, total_paise, placed_by, placed_by_name) values ($1, 'Z2', 'awaiting_payment', 99900, $2, 'Rohan')", [sharma, rohanId]);
    const cook = (await db.query("insert into public.cooks (name, phone) values ('Rekha', '+919800000111') returning id")).rows[0].id;
    await db.query("insert into public.cook_payments (household_id, cook_id, month, amount_inr, method, paid_at, paid_by) values ($1, $2, date_trunc('month', private.today_ist())::date, 6000, 'upi', now(), $3)", [sharma, cook, priyaId]);
    const s = await spend();
    // 240 typed + 183 Zepto (rounded from 182.50) + 6000 cook; the unpaid order is left out.
    expect(s.total_inr).toBe(240 + 183 + 6000);
    expect(s.people.map((p) => [p.name, p.total_inr])).toEqual([["Priya", 6240], ["Rohan", 183]]);
    expect(s.payments.map((p) => p.kind).sort()).toEqual(["cook", "typed", "zepto"]);
    expect(s.payments.filter((p) => p.kind !== "typed").every((p) => !p.removable)).toBe(true);
    expect(s.by_what[0]).toEqual({ what: "cook", total_inr: 6000 });
  });

  it("someone who left still shows by name for what they paid", async () => {
    await db.query("update public.members set status = 'removed' where id = $1", [rohanId]);
    const s = await spend();
    expect(s.people.map((p) => [p.name, p.total_inr])).toEqual([["Priya", 6240], ["Rohan", 183]]);
    expect(s.people[1]!.id).toBeNull();
    await db.query("update public.members set status = 'active' where id = $1", [rohanId]);
  });

  it("refuses amounts, days and people that make no sense", async () => {
    expect(await refused(db, priya, "select public.add_payment($1, 0, 'milk')", [sharma])).toMatch(/amount/);
    expect(await refused(db, priya, "select public.add_payment($1, 50, 'rent')", [sharma])).toMatch(/what it was for/);
    expect(await refused(db, priya, "select public.add_payment($1, 50, 'milk', null, null, private.today_ist() + 1)", [sharma])).toMatch(/last two months/);
    const anilId = (await db.query("select id from public.members where household_id = $1", [mehta])).rows[0].id;
    expect(await refused(db, priya, "select public.add_payment($1, 50, 'milk', $2)", [sharma, anilId])).toMatch(/someone in this home/);
  });
});

describe("another home", () => {
  it("cannot read this home's payments, in the table or through the read", async () => {
    expect((await as(db, priya, "select count(*)::int as n from public.house_payments")).at(0)!.n).toBe(1);
    expect((await as(db, anil, "select count(*)::int as n from public.house_payments")).at(0)!.n).toBe(0);
    await refused(db, anil, "select public.home_spend($1)", [sharma]);
    expect((await spend(anil, mehta)).total_inr).toBe(0);
  });

  it("cannot add to or remove from it", async () => {
    await refused(db, anil, "select public.add_payment($1, 10, 'milk')", [sharma]);
    const id = (await db.query("select id from public.house_payments limit 1")).rows[0].id;
    await refused(db, anil, "select public.remove_payment($1)", [id]);
    await refused(db, priya, "insert into public.house_payments (household_id, amount_inr, what, paid_by_name, paid_on) values ($1, 5, 'milk', 'x', current_date)", [sharma]);
  });

  it("signed-out visitors get nothing", async () => {
    await refused(db, anon, "select * from public.house_payments");
    await refused(db, anon, "select public.home_spend($1)", [sharma]);
  });
});
