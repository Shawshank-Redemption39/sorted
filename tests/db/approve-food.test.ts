// Pick first, then Approve: picking never approves, only the Approve tap does. Anyone in the home
// approves; once approved, only the approver changes it, and anyone else asks them. Another home
// sees none of it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused, service } from "./helpers.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // Sharma ghar, admin
const rahul = newPhone(); // Sharma ghar
const anil = newPhone(); // Mehta ghar
let sharma: string;
let mehta: string;
const D = "private.today_ist() + 2";

const facts = async (who = priya, home = sharma) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts & { change_requests: any[] };
const dinner = async () => (await facts()).meals.find((m) => m.meal === "dinner" && m.dishes.length)!;
const dishes = async () => (await db.query("select id from public.dishes where id is not null order by id limit 3")).rows.map((r) => r.id as string);

beforeAll(async () => {
  db = await freshDatabase("sorted_approve_food");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rahul, "select public.request_join($1, 'Rahul')", [code]);
  const rid = (await db.query("select id from public.members where username = 'Rahul'")).rows[0].id;
  await as(db, priya, "select public.approve_member($1)", [rid]);
  const [a, b] = await dishes();
  await as(db, rahul, `select public.suggest_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: a }])]);
  await as(db, rahul, `select public.suggest_meal($1, ${D}, 'lunch', $2)`, [sharma, JSON.stringify([{ dish_id: b }])]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("approving the food", () => {
  it("home_facts says when the home was made, so its first two-day plan is the same for every member", async () => {
    const made = (await db.query("select created_at from public.households where id = $1", [sharma])).rows[0].created_at as Date;
    const f = await facts();
    expect(new Date(f.household.created_at!).getTime()).toBe(made.getTime());
  });

  it("picking alone never approves", async () => {
    const [a] = await dishes();
    expect((await dinner()).suggested).toBe(true);
    await as(db, rahul, `select public.plan_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: a }])]);
    const m = await dinner();
    expect(m.picked_by).toBe("Rahul");
    expect(m.approved_by_id).toBeNull();
    // Not approved, so anyone can still change it.
    await as(db, priya, `select public.plan_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: a }])]);
  });

  it("anyone in the home can approve; the approver is named", async () => {
    await as(db, priya, `select public.confirm_day($1, ${D})`, [sharma]);
    const m = await dinner();
    expect(m.suggested).toBe(false);
    expect(m.approved_by).toBe("Priya");
    expect(m.approved_at).toBeTruthy();
    expect((await facts()).meals.filter((x) => x.dishes.length).every((x) => x.approved_by === "Priya")).toBe(true);
  });

  it("someone else can't change approved food, only ask", async () => {
    const [, , c] = await dishes();
    const why = await refused(db, rahul, `select public.plan_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: c }])]);
    expect(why).toMatch(/Priya approved this meal/);
    expect(await refused(db, rahul, `select public.set_no_cooking($1, ${D}, null, 'eating_out')`, [sharma])).toMatch(/Priya approved/);
    await as(db, rahul, `select public.ask_meal_change($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: c }])]);
    const asks = (await facts()).change_requests;
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ asked_by: "Rahul", ask_to: "Priya", status: "open", meal: "dinner" });
    expect(asks[0].names).toHaveLength(1);
  });

  it("only the approver answers; allowing makes the change", async () => {
    const [, , c] = await dishes();
    const id = (await facts()).change_requests[0].id;
    expect(await refused(db, rahul, "select public.decide_meal_change($1, true)", [id])).toMatch(/Only Priya/);
    expect(await refused(db, anil, "select public.decide_meal_change($1, true)", [id])).toBeTruthy();
    await as(db, priya, "select public.decide_meal_change($1, true)", [id]);
    const m = await dinner();
    expect(m.dishes.map((d) => d.dish_id)).toEqual([c]);
    expect(m.approved_by).toBe("Priya");
    expect((await facts()).change_requests[0].status).toBe("allowed");
  });

  it("the approver changes it directly, and can take the approval back", async () => {
    const [a] = await dishes();
    await as(db, priya, `select public.plan_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: a }])]);
    expect((await as(db, rahul, `select public.unapprove_day($1, ${D}) as n`, [sharma]))[0].n).toBe(0);
    expect((await dinner()).approved_by).toBe("Priya");
    expect((await as(db, priya, `select public.unapprove_day($1, ${D}) as n`, [sharma]))[0].n).toBe(2);
    expect((await dinner()).approved_by_id).toBeNull();
    // Waiting for an Approve again: anyone can change it.
    await as(db, rahul, `select public.plan_meal($1, ${D}, 'dinner', $2)`, [sharma, JSON.stringify([{ dish_id: a }])]);
    expect((await dinner()).picked_by).toBe("Rahul");
    expect((await dinner()).approved_by_id).toBeNull();
  });

  it("the cook's side and Sorted's jobs are never blocked", async () => {
    const m = await dinner();
    await as(db, service, "update public.meals set no_cooking = 'eating_out' where id = $1", [m.id]);
    await as(db, service, "update public.meals set no_cooking = null where id = $1", [m.id]);
  });

  it("another home, and signed-out visitors, see none of it", async () => {
    expect((await facts(anil, mehta)).change_requests).toEqual([]);
    expect((await as(db, anil, "select count(*)::int as n from public.meal_change_requests"))[0].n).toBe(0);
    expect((await as(db, priya, "select count(*)::int as n from public.meal_change_requests"))[0].n).toBe(1);
    await refused(db, anon, "select * from public.meal_change_requests");
    await refused(db, anil, `select public.ask_meal_change($1, ${D}, 'dinner', '[]')`, [sharma]);
  });
});
