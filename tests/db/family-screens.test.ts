// The family's side, part 2, on a real database: dish changes reach the cook, feedback reaches
// her only as kind counts, the Table, notes that change how many eat, thank-yous, paying her,
// and the privacy rule that no home ever reads another home's rows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { anon, as, freshDatabase, newPhone, refused } from "./helpers.ts";
import { addDays, ist } from "../../packages/engines/src/days/days.ts";
import { weekStart } from "../../packages/engines/src/family/week.ts";
import { menuLine } from "../../packages/engines/src/conversation/cook.ts";
import type { CookFacts, FamilyDish, HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
const rekha = newPhone(); // the cook's phone, signed in to her side
const REKHA = "+919800000031";
let sharma: string;
let mehta: string;
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);
const dayAfter = addDays(today, 2);

const facts = async (who = priya, id = sharma) => (await as(db, who, "select public.home_facts($1) as f", [id]))[0].f as HomeFacts;
const cookFacts = async () => (await as(db, rekha, "select public.cook_facts() as f"))[0].f as CookFacts;
const mealOf = (f: HomeFacts, date: string, meal: string) => f.meals.find((m) => m.date === date && m.meal === meal)!;

beforeAll(async () => {
  db = await freshDatabase("sorted_family_screens");
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  const code = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [code]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '10:30', '{}', '{lunch,dinner}')", [sharma, REKHA]);
  await as(db, anil, "select public.set_cook($1, 'Rekha', $2, '13:00', '{}', '{lunch}')", [mehta, REKHA]);
  // She said Haan for both homes and signed in to her side of the app.
  await db.query("update public.links set consent_at = now() where cook_id = (select id from public.cooks where phone = $1)", [REKHA]);
  await db.query("update public.cooks set auth_user_ids = array[$1::uuid] where phone = $2", [(rekha as { uid: string }).uid, REKHA]);
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"},{"dish_id":"jeera_rice"}]')`, [sharma, tomorrow]);
  await as(db, priya, `select public.plan_meal($1, $2, 'dinner', '[{"dish_id":"rajma"}]')`, [sharma, dayAfter]);
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"aloo_gobi"},{"dish_id":"roti"}]')`, [sharma, today]);
  await as(db, anil, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"dal_tadka"}]')`, [mehta, today]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("changing a dish", () => {
  it("this meal only: the onion leaves the list and the cook is told to leave it out", async () => {
    const before = mealOf(await facts(), tomorrow, "lunch");
    await as(db, priya, "select public.save_dish_change($1, $2, 0, 'rajma', null, '{onion}', '[]', false)", [sharma, before.id]);
    const m = mealOf(await facts(), tomorrow, "lunch");
    const rajma = m.dishes[0] as FamilyDish;
    expect(rajma.ingredients.map((i) => i.item_id)).not.toContain("onion");
    expect(rajma.left_out!.map((i) => i.item_id)).toEqual(["onion"]);
    expect(rajma.base!.map((i) => i.item_id)).toContain("onion");
    expect(rajma.this_meal_only).toBe(true);
    expect(Date.parse(m.picked_at!)).toBeGreaterThan(Date.parse(before.picked_at!)); // a change: the cook hears of it
    // The other rajma, the day after, is untouched.
    expect(mealOf(await facts(), dayAfter, "dinner").dishes[0]!.ingredients.map((i) => i.item_id)).toContain("onion");
    // Her side and her WhatsApp menu line say so.
    const cm = (await cookFacts()).homes.find((h) => h.household.id === sharma)!.meals.find((x) => x.id === m.id)!;
    expect(cm.dishes[0]!.left_out!.map((i) => i.item_id)).toEqual(["onion"]);
    expect(menuLine(await facts(), m)).toMatch(/rajma \(.+ nahi\)/);
  });

  it("adding a dish to that meal keeps the onion out; taking the dish off the meal forgets it", async () => {
    const lunch = async () => mealOf(await facts(), tomorrow, "lunch");
    const plan = (ids: string[]) => as(db, priya, "select public.plan_meal($1, $2, 'lunch', $3)", [sharma, tomorrow, JSON.stringify(ids.map((dish_id) => ({ dish_id })))]);
    const before = (await lunch()).dishes.map((d) => d.dish_id!);
    await plan(["roti", ...before]);
    const m = await lunch();
    const rajma = m.dishes.find((d) => d.dish_id === "rajma") as FamilyDish;
    expect(rajma.left_out!.map((i) => i.item_id)).toEqual(["onion"]);
    expect(rajma.this_meal_only).toBe(true);
    expect((m.dishes.find((d) => d.dish_id === "roti") as FamilyDish).this_meal_only).toBeFalsy();
    await plan(["roti"]);
    await plan(before);
    expect((await lunch()).dishes[0]!.ingredients.map((i) => i.item_id)).toContain("onion");
    await as(db, priya, "select public.save_dish_change($1, $2, 0, 'rajma', null, '{onion}', '[]', false)", [sharma, (await lunch()).id]); // as the tests below expect
  });

  it("always for this home: every rajma ahead follows, and an added item is checked too", async () => {
    await as(db, priya, `select public.save_dish_change($1, null, null, 'rajma', null, '{tomato}', '[{"item_id":"green_chilli"}]', true)`, [sharma]);
    const f = await facts();
    for (const m of [mealOf(f, tomorrow, "lunch"), mealOf(f, dayAfter, "dinner")]) {
      const ids = m.dishes[0]!.ingredients.map((i) => i.item_id);
      expect(ids).not.toContain("tomato");
      expect(ids).toContain("green_chilli");
    }
    expect(f.dish_changes).toEqual([{ dish_key: "d:rajma", left_out: ["tomato"], added: [{ item_id: "green_chilli", name: expect.any(String) }] }]);
  });

  it("refuses unknown ingredients and dishes, and other homes", async () => {
    const m = mealOf(await facts(), tomorrow, "lunch");
    expect(await refused(db, priya, `select public.save_dish_change($1, $2, 0, 'rajma', null, '{}', '[{"item_id":"no_such"}]', false)`, [sharma, m.id])).toMatch(/Unknown ingredient/);
    expect(await refused(db, priya, "select public.save_dish_change($1, $2, 0, 'chole', null, '{}', '[]', false)", [sharma, m.id])).toMatch(/no longer in this meal/);
    expect(await refused(db, anil, "select public.save_dish_change($1, $2, 0, 'rajma', null, '{}', '[]', false)", [sharma, m.id])).toMatch(/Only people in this home/);
  });

  it("can't be changed once she has started", async () => {
    const m = mealOf(await facts(), today, "lunch");
    await db.query("update public.meals set started_at = now() where id = $1", [m.id]);
    expect(await refused(db, priya, "select public.save_dish_change($1, $2, 0, 'aloo_gobi', null, '{potato}', '[]', false)", [sharma, m.id])).toMatch(/already started cooking/);
  });
});

describe("after the meal", () => {
  it("can't rate before it's cooked", async () => {
    const m = mealOf(await facts(), tomorrow, "lunch");
    expect(await refused(db, priya, "select public.rate_dish($1, 0, 'loved')", [m.id])).toMatch(/once it's cooked/);
  });

  it("the cook sees only how many loved a dish, never who and never the rest", async () => {
    const m = mealOf(await facts(), today, "lunch");
    await db.query("update public.meals set cooked_at = now() where id = $1", [m.id]);
    await as(db, priya, "select public.rate_dish($1, 0, 'loved')", [m.id]);
    await as(db, rohan, "select public.rate_dish($1, 0, 'loved')", [m.id]);
    await as(db, rohan, "select public.rate_dish($1, 1, 'not_again')", [m.id]);
    const f = await facts();
    expect(f.feedback).toHaveLength(3);
    expect(f.not_again).toEqual(["d:roti"]);
    const home = (await cookFacts()).homes.find((h) => h.household.id === sharma)!;
    expect(home.kind_words!.loved).toEqual([{ name: "Aloo gobi", name_hi: expect.any(String), count: 2 }]);
    const text = JSON.stringify(await cookFacts());
    expect(text).not.toMatch(/not_again|"fine"|Priya|Rohan/);
    // Taking a tap back.
    await as(db, rohan, "select public.rate_dish($1, 1, null)", [m.id]);
    expect((await facts()).not_again).toEqual([]);
  });
});

describe("the Table", () => {
  it("anyone suggests, comments and adds to the plan", async () => {
    const id = (await as(db, rohan, `select public.suggest_dish($1, $2, 'dinner', '{"dish_id":"chole"}') as id`, [sharma, tomorrow]))[0].id;
    await as(db, priya, "select public.comment_suggestion($1, 'yes, but less oil')", [id]);
    expect(await refused(db, anil, "select public.comment_suggestion($1, 'hi')", [id])).toMatch(/Only people in this home/);
    let s = (await facts()).suggestions!.find((x) => x.id === id)!;
    expect(s).toMatchObject({ name: "Chole", by: "Rohan", status: "open" });
    expect(s.comments.map((c) => [c.by, c.body])).toEqual([["Priya", "yes, but less oil"]]);
    await as(db, priya, "select public.add_suggestion_to_plan($1)", [id]);
    const f = await facts();
    s = f.suggestions!.find((x) => x.id === id)!;
    expect(s).toMatchObject({ status: "added", decided_by: "Priya" });
    expect(mealOf(f, tomorrow, "dinner").dishes.map((d) => d.name)).toEqual(["Chole"]);
    expect(await refused(db, priya, "select public.add_suggestion_to_plan($1)", [id])).toMatch(/already decided/);
  });

  it("only the person who suggested it, or an admin, takes it back", async () => {
    const id = (await as(db, priya, `select public.suggest_dish($1, $2, 'lunch', '{"dish_id":"dal_fry"}') as id`, [sharma, dayAfter]))[0].id;
    expect(await refused(db, rohan, "select public.drop_suggestion($1)", [id])).toMatch(/Only the person who suggested/);
    await as(db, priya, "select public.drop_suggestion($1)", [id]);
    expect((await facts()).suggestions!.some((x) => x.id === id)).toBe(false);
  });

  it("anyone approves a week, which must start on a Monday", async () => {
    const monday = weekStart(today);
    await as(db, rohan, "select public.approve_week($1, $2)", [sharma, monday]);
    expect((await facts()).approvals).toEqual([{ week_start: monday, by: "Rohan", at: expect.any(String) }]);
    expect(await refused(db, priya, "select public.approve_week($1, $2)", [sharma, addDays(monday, 1)])).toMatch(/Monday/);
    await as(db, priya, "select public.approve_week($1, $2, false)", [sharma, monday]);
    expect((await facts()).approvals).toEqual([]);
  });

  it("notes change how many eat, for the family and for the cook", async () => {
    await as(db, rohan, "select public.set_meal_note($1, $2, 'lunch', 'out')", [sharma, tomorrow]);
    await as(db, priya, "select public.set_meal_note($1, $2, 'lunch', 'guest', 3)", [sharma, tomorrow]);
    await as(db, priya, "select public.set_meal_note($1, $2, 'lunch', 'late')", [sharma, tomorrow]);
    const m = mealOf(await facts(), tomorrow, "lunch");
    expect(m.people).toBe(4 - 1 + 3);
    expect(m.keep_food).toBe(1);
    const cm = (await cookFacts()).homes.find((h) => h.household.id === sharma)!.meals.find((x) => x.id === m.id)!;
    expect(cm.people).toBe(6);
    expect(JSON.stringify(cm)).not.toMatch(/Rohan|Priya/);
    await as(db, rohan, "select public.set_meal_note($1, $2, 'lunch', 'out', 0)", [sharma, tomorrow]);
    expect(mealOf(await facts(), tomorrow, "lunch").people).toBe(7);
  });

  it("anyone in the home can tap a member off for a meal, and only in their own home", async () => {
    const f = await facts();
    expect(f.members?.map((m) => m.name)).toEqual(["Priya", "Rohan"]);
    const rohanId = f.members!.find((m) => m.name === "Rohan")!.id;
    const before = mealOf(f, tomorrow, "lunch").people!;
    await as(db, priya, "select public.set_member_out($1, $2, 'lunch', $3, true)", [sharma, tomorrow, rohanId]);
    await as(db, priya, "select public.set_member_out($1, $2, 'lunch', $3, true)", [sharma, tomorrow, rohanId]); // twice is once
    const after = await facts();
    expect(mealOf(after, tomorrow, "lunch").people).toBe(before - 1);
    expect(after.notes?.some((n) => n.kind === "out" && n.member_id === rohanId && n.date === tomorrow)).toBe(true);
    await as(db, rohan, "select public.set_member_out($1, $2, 'lunch', $3, false)", [sharma, tomorrow, rohanId]);
    expect(mealOf(await facts(), tomorrow, "lunch").people).toBe(before);
    // Another home cannot touch this home, and a home cannot mark someone who is not theirs.
    expect(await refused(db, anil, "select public.set_member_out($1, $2, 'lunch', $3, true)", [sharma, tomorrow, rohanId])).toBeTruthy();
    expect(await refused(db, anil, "select public.set_member_out($1, $2, 'lunch', $3, true)", [mehta, tomorrow, rohanId])).toMatch(/not in this home/);
    expect(await refused(db, anon, "select public.set_member_out($1, $2, 'lunch', $3, true)", [sharma, tomorrow, rohanId])).toBeTruthy();
    expect(await refused(db, priya, "select public.set_member_out($1, $2, 'lunch', $3, true)", [sharma, addDays(today, -1), rohanId])).toMatch(/passed/);
  });

  it("spice is saved with the meal and the cook sees it, in her app and her WhatsApp menu", async () => {
    const m = mealOf(await facts(), tomorrow, "lunch");
    expect(m.spice).toBeNull();
    await as(db, rohan, "select public.set_meal_spice($1, $2, 'lunch', 'mild')", [sharma, tomorrow]);
    const f = await facts();
    expect(mealOf(f, tomorrow, "lunch").spice).toBe("mild");
    expect(menuLine(f, mealOf(f, tomorrow, "lunch"))).toMatch(/log, kam teekha: /);
    const cm = (await cookFacts()).homes.find((h) => h.household.id === sharma)!.meals.find((x) => x.id === m.id)!;
    expect(cm.spice).toBe("mild");
    expect(await refused(db, priya, "select public.set_meal_spice($1, $2, 'lunch', 'fiery')", [sharma, tomorrow])).toMatch(/spice/);
    expect(await refused(db, priya, "select public.set_meal_spice($1, $2, 'breakfast', 'hot')", [sharma, addDays(today, 9)])).toMatch(/Pick the food first/);
    expect(await refused(db, anil, "select public.set_meal_spice($1, $2, 'lunch', 'hot')", [sharma, tomorrow])).toBeTruthy();
    expect(await refused(db, anon, "select public.set_meal_spice($1, $2, 'lunch', 'hot')", [sharma, tomorrow])).toBeTruthy();
    await as(db, priya, "select public.set_meal_spice($1, $2, 'lunch', null)", [sharma, tomorrow]);
    expect(mealOf(await facts(), tomorrow, "lunch").spice).toBeNull();
  });

  it("a thank-you counts once a day per person, and she sees the count", async () => {
    expect((await as(db, priya, "select public.thank_cook($1) as ok", [sharma]))[0].ok).toBe(true);
    expect((await as(db, priya, "select public.thank_cook($1) as ok", [sharma]))[0].ok).toBe(false);
    await as(db, rohan, "select public.thank_cook($1)", [sharma]);
    expect((await facts()).thanks).toEqual({ this_month: 2, mine_today: true });
    const homes = (await cookFacts()).homes;
    expect(homes.find((h) => h.household.id === sharma)!.kind_words!.thanks).toBe(2);
    expect(homes.find((h) => h.household.id === mehta)!.kind_words!.thanks).toBe(0);
  });
});

describe("paying the cook", () => {
  it("each home sees only its own line; she confirms with Mil gaya", async () => {
    await db.query("update public.cooks set upi_id = 'rekha@okaxis' where phone = $1", [REKHA]);
    await as(db, priya, "select public.set_cook_pay($1, 6000)", [sharma]);
    await as(db, anil, "select public.set_cook_pay($1, 4500)", [mehta]);
    const month = `${today.slice(0, 7)}-01`;
    await as(db, rohan, "select public.mark_cook_paid($1, $2, 'upi')", [sharma, month]);
    const f = await facts();
    expect(f.pay!.upi_id).toBe("rekha@okaxis");
    expect(f.pay!.monthly_inr).toBe(6000);
    expect(f.pay!.months[0]).toMatchObject({ month, method: "upi", amount_inr: 6000, received_at: null });
    const m = await facts(anil, mehta);
    expect(m.pay!.monthly_inr).toBe(4500);
    expect(JSON.stringify(m)).not.toContain("6000");
    await as(db, rekha, "select public.cook_pay_received($1, $2)", [sharma, month]);
    expect((await facts()).pay!.months[0]!.received_at).not.toBeNull();
  });
});

describe("privacy", () => {
  const tables = ["dish_changes", "dish_feedback", "suggestions", "suggestion_comments", "week_approvals", "meal_notes", "cook_thanks", "cook_payments"];

  it("another home reads none of these rows, and the cook reads them only through her own view", async () => {
    await as(db, rohan, "select public.approve_week($1, $2)", [sharma, weekStart(today)]);
    for (const t of tables) {
      expect((await as(db, priya, `select * from public.${t}`)).length, `${t}: Sharma reads its own`).toBeGreaterThan(0);
      expect(await as(db, anil, `select * from public.${t} where household_id = $1`, [sharma]), `${t}: Mehta reads Sharma's`).toHaveLength(0);
      expect(await as(db, rekha, `select * from public.${t}`), `${t}: the cook reads the table`).toHaveLength(0);
      expect(await refused(db, anon, `select * from public.${t}`)).toMatch(/permission denied/);
    }
  });

  it("nobody writes these tables directly", async () => {
    for (const t of tables) {
      if (t === "cook_payments") continue; // part 1: writes there are blocked by its privacy rule instead
      expect(await refused(db, priya, `delete from public.${t}`)).toMatch(/permission denied/);
    }
  });

  it("signed-out visitors can call none of the new functions", async () => {
    expect(await refused(db, anon, "select public.thank_cook($1)", [sharma])).toMatch(/permission denied/);
    expect(await refused(db, anon, "select public.rate_dish($1, 0, 'loved')", [sharma])).toMatch(/permission denied/);
  });
});
