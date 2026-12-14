// Step 5 on a real database: the shopping list, bought things going into the kitchen,
// spending against the budget, alerts, pausing for travel and deleting a home.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter, service } from "./helpers.ts";
import { tick } from "../../supabase/functions/_shared/scheduler.ts";

let db: pg.Client;
const anita = newPhone(); // admin
const rohan = newPhone(); // member
const stranger = newPhone();
let home: { household_id: string; house_code: string };
let otherHome: { household_id: string };
let cookId: string;

const istNow = new Date(Date.now() + 330 * 60_000);
const TODAY = istNow.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

async function list() {
  return as(db, anita, "select id, item_id, custom_name, quantity, source, bought, paid_inr from public.shopping_items where household_id = $1 order by created_at", [home.household_id]);
}
async function stockOf(item: string) {
  const [row] = await as(db, anita, "select count, gauge from public.current_stock where household_id = $1 and item_id = $2", [home.household_id, item]);
  return row;
}
async function alerts(who = anita, id = home.household_id) {
  return as(db, who, "select kind, title, body, link, seen_by from public.alerts where household_id = $1 order by created_at", [id]);
}

beforeAll(async () => {
  db = await freshDatabase("sorted_test_shopping");
  const [{ r }] = await as(db, anita, "select public.create_household('Mehta ghar', 'Anita', 4) as r");
  home = r;
  await as(db, service, "update public.households set setup_step = 6, week_budget_inr = 3000 where id = $1", [home.household_id]);
  const [{ r: join }] = await as(db, rohan, "select public.request_join($1, 'Rohan') as r", [home.house_code]);
  await as(db, anita, "select public.approve_member($1)", [join.member_id]);
  await as(db, anita, "select public.record_stock_changes($1, 'setup', $2)", [
    home.household_id,
    JSON.stringify([
      { item: "tomato", set_count: 6 },
      { item: "toor_dal", set_gauge: 20 },
      { item: "spinach", set_gauge: 85 },
    ]),
  ]);
  const [{ id }] = await as(db, service, "insert into public.cooks (name, phone) values ('Sunita', '+919800000009') returning id");
  cookId = id;
  await as(db, service, "insert into public.links (household_id, cook_id, status, meals) values ($1, $2, 'active', '{lunch,dinner}')", [home.household_id, cookId]);
  const [{ r: other }] = await as(db, stranger, "select public.create_household('Other ghar', 'Ravi', 2) as r");
  otherHome = other;
});

afterAll(async () => {
  await db?.end();
});

describe("the shopping list", () => {
  it("adds catalog items and things typed in, and each item only once", async () => {
    const [{ n }] = await as(db, anita, "select public.add_to_list($1, $2) as n", [
      home.household_id,
      JSON.stringify([{ item: "onion", quantity: 6 }, { item: "onion", quantity: 2 }, { custom_name: "Birthday candles" }, { item: "toor_dal", source: "running_out", why: "Running out" }]),
    ]);
    expect(n).toBe(3);
    const rows = await list();
    expect(rows.map((r) => r.item_id ?? r.custom_name)).toEqual(["onion", "Birthday candles", "toor_dal"]);
  });

  it("ticking bought puts it in the kitchen; unticking takes it back out", async () => {
    const onion = (await list()).find((r) => r.item_id === "onion")!;
    await as(db, rohan, "select public.mark_bought($1, 60)", [onion.id]);
    expect((await stockOf("onion")).count).toBe("6");
    const again = (await list()).find((r) => r.id === onion.id)!;
    expect(again.bought).toBe(true);
    expect(again.paid_inr).toBe("60");

    // Ticked twice by two phones: still only one change.
    await as(db, anita, "select public.mark_bought($1)", [onion.id]);
    expect((await stockOf("onion")).count).toBe("6");

    await as(db, anita, "select public.unmark_bought($1)", [onion.id]);
    expect(Number((await stockOf("onion")).count ?? 0)).toBe(0);
    expect((await list()).find((r) => r.id === onion.id)!.bought).toBe(false);
  });

  it("the price can be added after ticking", async () => {
    const onion = (await list()).find((r) => r.item_id === "onion")!;
    expect(await refused(db, anita, "select public.set_paid($1, 50)", [onion.id])).toMatch(/tick it/i);
    await as(db, anita, "select public.mark_bought($1)", [onion.id]);
    await as(db, rohan, "select public.set_paid($1, 55)", [onion.id]);
    expect((await list()).find((r) => r.id === onion.id)!.paid_inr).toBe("55");
    expect(await refused(db, stranger, "select public.set_paid($1, 1)", [onion.id])).toMatch(/not on your list/i);
  });

  it("a level item bought is back to plenty", async () => {
    const dal = (await list()).find((r) => r.item_id === "toor_dal")!;
    await as(db, anita, "select public.mark_bought($1)", [dal.id]);
    expect((await stockOf("toor_dal")).gauge).toBe(85);
  });

  it("something taken off by hand is not put back by the running-out rule for a few days", async () => {
    await as(db, anita, "select public.add_to_list($1, $2)", [home.household_id, JSON.stringify([{ item: "ghee", source: "running_out" }])]);
    const ghee = (await list()).find((r) => r.item_id === "ghee")!;
    await as(db, anita, "select public.remove_from_list($1)", [ghee.id]);
    const [{ n }] = await as(db, anita, "select public.add_to_list($1, $2) as n", [home.household_id, JSON.stringify([{ item: "ghee", source: "running_out" }])]);
    expect(n).toBe(0);
    // Adding it by hand still works.
    const [{ n: byHand }] = await as(db, anita, "select public.add_to_list($1, $2) as n", [home.household_id, JSON.stringify([{ item: "ghee" }])]);
    expect(byHand).toBe(1);
  });

  it("people outside the home can't see or change the list", async () => {
    const rows = await as(db, stranger, "select * from public.shopping_items where household_id = $1", [home.household_id]);
    expect(rows).toHaveLength(0);
    const dismissed = await as(db, stranger, "select * from public.shopping_dismissed where household_id = $1", [home.household_id]);
    expect(dismissed).toHaveLength(0);
    const row = (await list())[0]!;
    expect(await refused(db, stranger, "select public.mark_bought($1)", [row.id])).toMatch(/not on your list/i);
    expect(await refused(db, stranger, "select public.add_to_list($1, '[]')", [home.household_id])).toMatch(/only people in this home/i);
  });
});

describe("budget and alerts", () => {
  it("logs spending and warns at 80% and again when over", async () => {
    await as(db, anita, "select public.log_spend($1, 1000, 'Zepto')", [home.household_id]);
    expect(await alerts()).toHaveLength(0);
    await as(db, rohan, "select public.log_spend($1, 1500, 'Sabziwala')", [home.household_id]);
    let a = await alerts();
    expect(a.map((x) => x.kind)).toEqual(["budget"]);
    expect(a[0]!.title).toMatch(/most of this week/i);
    expect(a[0]!.body).toBe("₹500 left of ₹3,000.");
    await as(db, anita, "select public.log_spend($1, 100)", [home.household_id]);
    expect(await alerts()).toHaveLength(1); // same week, no second 80% warning
    await as(db, anita, "select public.log_spend($1, 600)", [home.household_id]);
    a = await alerts();
    expect(a.map((x) => x.title)).toEqual(["Most of this week's budget is used", "Over this week's budget"]);
  });

  it("marking alerts seen is per person", async () => {
    await as(db, rohan, "select public.mark_alerts_seen($1)", [home.household_id]);
    const [{ rohan_id }] = await as(db, rohan, "select id as rohan_id from public.members where household_id = $1 and username = 'Rohan'", [home.household_id]);
    const a = await alerts();
    expect(a.every((x) => x.seen_by.includes(rohan_id))).toBe(true);
    expect(a.every((x) => x.seen_by.length === 1)).toBe(true);
  });

  it("other homes can't read the alerts", async () => {
    expect(await alerts(stranger)).toHaveLength(0);
    expect(await refused(db, stranger, "select public.mark_alerts_seen($1)", [home.household_id])).toMatch(/only people in this home/i);
  });

  it("at most 4 everyday alerts a day, but budget and cook leave always come through", async () => {
    const add = (kind: string, key: string) => as(db, service, "select public.sched_add_alert($1, $2, 'x', null, null, $3) as id", [otherHome.household_id, kind, key]);
    for (let i = 0; i < 5; i++) await add("use_soon", `t${i}`);
    await add("budget", "b1");
    const a = await as(db, service, "select kind from public.alerts where household_id = $1", [otherHome.household_id]);
    expect(a.filter((x) => x.kind === "use_soon")).toHaveLength(4);
    expect(a.filter((x) => x.kind === "budget")).toHaveLength(1);
  });

  it("families can't add alerts themselves", async () => {
    expect(await refused(db, anita, "select public.sched_add_alert($1, 'menu', 'x', null, null, null)", [home.household_id])).toMatch(/permission denied/i);
  });
});

describe("the scheduler's nudges", () => {
  it("adds a use-soon alert in the morning when something should be used", async () => {
    // Palak bought 2 days ago should be used soon.
    await as(db, service, "update public.current_stock set bought_on = $2 where household_id = $1 and item_id = 'spinach'", [home.household_id, addDays(TODAY, -2)]);
    await as(db, service, "delete from public.alerts where household_id = $1", [home.household_id]);
    await as(db, service, "update public.due_tasks set state = 'done' where state = 'waiting'");
    await as(db, service, "insert into public.due_tasks (household_id, task, payload, due_at, dedupe_key) values ($1, 'use_soon_nudge', $2, now() - interval '1 minute', 'test-usesoon')", [
      home.household_id,
      JSON.stringify({ date: TODAY }),
    ]);
    await as(db, service, "insert into public.due_tasks (household_id, task, payload, due_at, dedupe_key) values ($1, 'weekly_check', $2, now() - interval '1 minute', 'test-weekly')", [
      home.household_id,
      JSON.stringify({ date: TODAY }),
    ]);
    await tick({ rpc: rpcAdapter(db) });
    const a = await alerts();
    expect(a.map((x) => [x.kind, x.link])).toEqual(
      expect.arrayContaining([
        ["use_soon", "/plan"],
        ["weekly_check", "/check"],
      ]),
    );
    expect(a.find((x) => x.kind === "use_soon")!.title).toMatch(/palak|spinach/i);
  });

  it("the weekly check marks each item as checked", async () => {
    await as(db, service, "update public.current_stock set last_confirmed_at = now() - interval '20 days' where household_id = $1 and item_id = 'tomato'", [home.household_id]);
    await as(db, anita, "select public.record_stock_changes($1, 'weekly_check', $2)", [home.household_id, JSON.stringify([{ item: "tomato", set_count: 3 }])]);
    const [row] = await as(db, anita, "select count, last_confirmed_at > now() - interval '1 minute' as fresh from public.current_stock where household_id = $1 and item_id = 'tomato'", [home.household_id]);
    expect(row.count).toBe("3");
    expect(row.fresh).toBe(true);
  });
});

describe("pausing for travel", () => {
  it("only the admin can pause, and the cook is told", async () => {
    expect(await refused(db, rohan, "select public.pause_home($1, $2)", [home.household_id, addDays(TODAY, 5)])).toMatch(/admin/i);
    await as(db, service, "insert into public.meal_plans (household_id, date, meal, status, eaters, recipe_id) select $1, $2, 'dinner', 'picked', 4, id from public.recipes limit 1", [home.household_id, addDays(TODAY, 1)]);
    await as(db, anita, "select public.pause_home($1, $2)", [home.household_id, addDays(TODAY, 5)]);
    const [h] = await as(db, anita, "select status, paused_until from public.households where id = $1", [home.household_id]);
    expect(h.status).toBe("paused");
    const planned = await as(db, anita, "select status from public.meal_plans where household_id = $1 and date = $2 and meal = 'dinner'", [home.household_id, addDays(TODAY, 1)]);
    expect(planned).toHaveLength(0);
    const msgs = await as(db, service, "select body from public.messages where cook_id = $1 and direction = 'out' order by created_at desc limit 1", [cookId]);
    expect(msgs[0]!.body).toMatch(/bahar hain/);
  });

  it("the scheduler brings the home back after the date", async () => {
    await as(db, service, "update public.households set paused_until = $2 where id = $1", [home.household_id, addDays(TODAY, -1)]);
    await as(db, service, "select public.sched_plan_tasks()");
    const [h] = await as(db, anita, "select status from public.households where id = $1", [home.household_id]);
    expect(h.status).toBe("active");
    const msgs = await as(db, service, "select body from public.messages where cook_id = $1 and direction = 'out' order by created_at desc limit 1", [cookId]);
    expect(msgs[0]!.body).toMatch(/wapas aa gaye/);
  });
});

describe("deleting a home", () => {
  it("needs the admin and the exact name, then removes everything", async () => {
    expect(await refused(db, rohan, "select public.delete_home($1, 'Mehta ghar')", [home.household_id])).toMatch(/admin/i);
    expect(await refused(db, anita, "select public.delete_home($1, 'Mehta')", [home.household_id])).toMatch(/exactly/i);
    await as(db, anita, "select public.delete_home($1, ' mehta GHAR ')", [home.household_id]);
    for (const t of ["households", "members", "current_stock", "stock_changes", "shopping_items", "spend", "alerts", "meal_plans"]) {
      const col = t === "households" ? "id" : "household_id";
      const rows = await as(db, service, `select 1 from public.${t} where ${col} = $1`, [home.household_id]);
      expect(rows, t).toHaveLength(0);
    }
    const msgs = await as(db, service, "select body from public.messages where cook_id = $1 and household_id is null", [cookId]);
    expect(msgs[0]!.body).toMatch(/band kar diya/);
  });
});
