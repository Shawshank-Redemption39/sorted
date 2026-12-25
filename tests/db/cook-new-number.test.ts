// The cook gets a new phone number: this home's salary, days worked and off, and payments stay.
// The new number says Haan for itself, the old phone stops seeing the home, and other homes the cook
// works in are untouched. A different cook still starts from zero.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused } from "./helpers.ts";
import type { CookFacts, HomeFacts } from "../../packages/shared/src/index.ts";

const OLD = "+919800000071";
const NEW = "+919800000072";
let db: pg.Client;
let priya = newPhone(); // admin, Sharma ghar
let anil = newPhone(); // admin, Mehta ghar, where the same cook works
let rekha = newPhone() as { kind: "user"; uid: string }; // the cook's old phone, signed in to the cook's side
let sharma: string;
let mehta: string;

const newHome = async (who: typeof priya, name: string) => (await as(db, who, "select public.create_household($1, 'Admin') as r", [name]))[0].r.household_id as string;
const setCook = (who: typeof priya, home: string, name: string, phone: string) =>
  as(db, who, "select public.set_cook($1, $2, $3, '10:30', '{}', '{lunch,dinner}')", [home, name, phone]);
const facts = async (who = priya, home = sharma) => (await as(db, who, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
const link = async (home = sharma) =>
  (await db.query("select l.*, c.phone, c.language from public.links l join public.cooks c on c.id = l.cook_id where l.household_id = $1 and l.status = 'active'", [home])).rows[0];

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_new_number");
}, 60_000);
afterAll(async () => {
  await db?.end();
});

beforeEach(async () => {
  await db.query("delete from public.households");
  await db.query("delete from public.cooks");
  [priya, anil, rekha] = [newPhone(), newPhone(), newPhone() as typeof rekha];
  sharma = await newHome(priya, "Sharma ghar");
  mehta = await newHome(anil, "Mehta ghar");
  await setCook(priya, sharma, "Rekha", OLD);
  await setCook(anil, mehta, "Rekha didi", OLD);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid], language = 'kn' where phone = $2", [rekha.uid, OLD]);
  // Two months in: a salary, three days cooked and one off last month, and that month paid.
  await db.query(
    `update public.links set consent_at = now(), monthly_pay_inr = 6000, created_at = now() - interval '70 days',
       leave_dates = array[(private.pay_month(private.today_ist()) - interval '1 month' + interval '4 days')::date]`,
  );
  await db.query(
    `insert into public.meals (household_id, date, meal, picked_at, cooked_at)
     select $1, (private.pay_month(private.today_ist()) - interval '1 month' + make_interval(days => d))::date, 'lunch', now(), now() from generate_series(0, 2) d`,
    [sharma],
  );
  await as(db, priya, "select public.mark_cook_paid($1, (private.pay_month(private.today_ist()) - interval '1 month')::date, 'upi')", [sharma]);
  await as(db, priya, "select public.thank_cook($1)", [sharma]);
});

describe("the same cook, a new number", () => {
  it("keeps the salary, the days and what was paid", async () => {
    const before = (await facts()).pay!;
    expect(before.months[1]).toMatchObject({ days_worked: 3, leave_days: 1, amount_inr: 6000, method: "upi" });
    await setCook(priya, sharma, " rekha ", NEW);
    expect((await facts()).cook).toMatchObject({ phone: NEW });
    expect((await facts()).pay).toEqual(before);
    expect((await db.query("select count(*)::int as n from public.cook_thanks t join public.cooks c on c.id = t.cook_id where c.phone = $1", [NEW])).rows[0].n).toBe(1);
    expect((await link()).language).toBe("kn");
  });

  it("the new number must say Haan itself, and the old phone stops seeing this home", async () => {
    await setCook(priya, sharma, "Rekha", NEW);
    expect((await link()).consent_at).toBeNull();
    const c = (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
    expect(c.homes.map((h) => h.household.name)).toEqual(["Mehta ghar"]);
    // Nothing the cook typed or signed in with goes to the new number.
    expect((await db.query("select auth_user_ids, upi_id from public.cooks where phone = $1", [NEW])).rows[0]).toEqual({ auth_user_ids: [], upi_id: null });
  });

  it("the cook's other home is untouched", async () => {
    const before = await link(mehta);
    await setCook(priya, sharma, "Rekha", NEW);
    expect(await link(mehta)).toEqual(before);
  });

  it("works when the new number already cooks for another home", async () => {
    await setCook(anil, mehta, "Sunita", NEW);
    const before = await link(mehta);
    await setCook(priya, sharma, "Rekha", NEW);
    expect((await facts()).pay!.months[1]).toMatchObject({ days_worked: 3, amount_inr: 6000 });
    expect(await link(mehta)).toEqual(before);
  });

  it("emptying the number, then adding a new one, keeps everything", async () => {
    const before = (await facts()).pay;
    await setCook(priya, sharma, "Rekha", "");
    expect((await facts()).pay).toEqual(before);
    await setCook(priya, sharma, "Rekha", NEW);
    expect((await facts()).pay).toEqual(before);
  });

  it("there and back again keeps everything", async () => {
    const before = (await facts()).pay;
    await setCook(priya, sharma, "Rekha", NEW);
    expect((await link()).consent_at).toBeNull();
    await setCook(priya, sharma, "Rekha", OLD);
    expect((await facts()).pay).toEqual(before);
    expect((await link()).consent_at).not.toBeNull(); // the old number had said Haan for this home
  });

  it("a STOP the cook sent still holds on the new number", async () => {
    await db.query("update public.cooks set no_asking_at = now() where phone = $1", [OLD]);
    await setCook(priya, sharma, "Rekha", NEW);
    expect((await db.query("select no_asking_at from public.cooks where phone = $1", [NEW])).rows[0].no_asking_at).not.toBeNull();
  });

  it("a home already hit gets its record back by going back to the old number, keeping newer entries", async () => {
    // As the old version left it: the old link removed, a fresh one for the new number.
    const fresh = (await db.query("insert into public.cooks (phone) values ($1) returning id", [NEW])).rows[0].id;
    await db.query("update public.links set status = 'removed' where household_id = $1", [sharma]);
    await db.query("insert into public.links (household_id, cook_id, cook_name, monthly_pay_inr) values ($1, $2, 'Rekha', 7000)", [sharma, fresh]);
    expect((await facts()).pay!.months.at(-1)!.days_worked).toBe(0);
    await setCook(priya, sharma, "Rekha", OLD);
    const pay = (await facts()).pay!;
    expect(pay.monthly_inr).toBe(7000);
    expect(pay.months[1]).toMatchObject({ days_worked: 3, leave_days: 1, amount_inr: 6000, method: "upi" });
  });
});

describe("what stays as it was", () => {
  it("a different cook starts from zero, and the first one's record waits", async () => {
    await setCook(priya, sharma, "Sunita", NEW);
    const pay = (await facts()).pay!;
    expect(pay.monthly_inr).toBeNull();
    expect(pay.months.every((m) => m.days_worked === 0 && !m.paid_at)).toBe(true);
    await setCook(priya, sharma, "Rekha", OLD);
    expect((await facts()).pay!.months[1]).toMatchObject({ days_worked: 3, amount_inr: 6000 });
  });

  it("a new name on the same number is the same cook, Haan and all", async () => {
    const before = await facts();
    await setCook(priya, sharma, "Rekha aunty", OLD);
    expect((await facts()).pay).toEqual(before.pay);
    expect((await link()).consent_at).not.toBeNull();
  });

  it("another home can't change this one's cook", async () => {
    expect(await refused(db, anil, "select public.set_cook($1, 'Rekha', $2, '10:30', '{}', '{lunch}')", [sharma, NEW])).toMatch(/admin/);
    expect((await link()).phone).toBe(OLD);
  });
});
