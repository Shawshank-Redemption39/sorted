// Planning meals on a real database: picking, the shopping list, telling the cook,
// the cut-off and her 1/2/3 answer, closing meals and thumbs up or down.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter, service } from "./helpers.ts";
import { flushOutgoing, processQueue, saveWebhook, type BotDeps, type CatalogItem } from "../../supabase/functions/_shared/bot.ts";
import { tick, quietUntil } from "../../supabase/functions/_shared/scheduler.ts";
import { cookedChangesFor, suggestMeals, toBuyFor, type PlanningFacts } from "../../packages/engines/src/suggest/index.ts";

let db: pg.Client;
const anita = newPhone();
const stranger = newPhone();
let home: { household_id: string; house_code: string };
let cookId: string;
const SUNITA = "+919800000002";
const sent: { phone: string; body: string }[] = [];
let deps: BotDeps;
let waSeq = 0;

// Today in India, and a time in the middle of the day so quiet hours never get in the way.
const istNow = new Date(Date.now() + 330 * 60_000);
const TODAY = istNow.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const NOON = new Date(Date.parse(TODAY + "T06:30:00Z")); // 12:00 in India

async function facts(): Promise<PlanningFacts> {
  const [{ f }] = await as(db, anita, "select public.planning_facts($1, $2) as f", [home.household_id, TODAY]);
  return f;
}

async function say(text: string): Promise<string[]> {
  const before = sent.length;
  const from = SUNITA.slice(1);
  await saveWebhook(deps, {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: from, profile: { name: "Sunita" } }], messages: [{ from, id: `wamid.p${++waSeq}`, timestamp: "1765700000", type: "text", text: { body: text } }] } }] }],
  });
  await processQueue(deps);
  return sent.slice(before).map((s) => s.body);
}

async function outgoing(): Promise<string[]> {
  const before = sent.length;
  await flushOutgoing(deps);
  return sent.slice(before).map((s) => s.body);
}

beforeAll(async () => {
  db = await freshDatabase("sorted_test_planning");
  const [{ r }] = await as(db, anita, "select public.create_household('Mehta ghar', 'Anita', 4) as r");
  home = r;
  await as(db, service, "update public.households set setup_step = 6, cuisines = '{north_indian}', usual_dishes = '{palak_paneer,aloo_gobi}' where id = $1", [home.household_id]);
  const stock = [
    { item: "spinach", set_gauge: 85 },
    { item: "paneer", set_gauge: 85 },
    { item: "moong_dal", set_gauge: 85 },
    { item: "toor_dal", set_gauge: 85 },
    { item: "atta", set_gauge: 85 },
    { item: "rice", set_gauge: 85 },
    { item: "tomato", set_count: 10 },
    { item: "onion", set_count: 10 },
    { item: "potato", set_count: 10 },
    { item: "cauliflower", set_count: 2 },
  ];
  await as(db, anita, "select public.record_stock_changes($1, 'setup', $2)", [home.household_id, JSON.stringify(stock)]);
  // Palak lasts about 3 days; bought 2 days ago, it should be used first.
  await as(db, service, "update public.current_stock set bought_on = $2 where household_id = $1 and item_id = 'spinach'", [home.household_id, addDays(TODAY, -2)]);
  const [{ id }] = await as(db, service, "insert into public.cooks (name, phone) values ('Sunita', $1) returning id", [SUNITA]);
  cookId = id;
  await as(db, service, "insert into public.links (household_id, cook_id, status, meals, slot_start, slot_end) values ($1, $2, 'active', '{lunch,dinner}', '10:00', '11:30')", [home.household_id, cookId]);
  await as(db, stranger, "select public.create_household('Other ghar', 'Ravi', 2)");

  const items = (await as(db, service, "select id, name, names, tracked_as from public.items")) as CatalogItem[];
  deps = {
    rpc: rpcAdapter(db),
    items: async () => items,
    send: async (phone, body) => {
      sent.push({ phone, body });
      return { ok: true, wa_id: `out.${sent.length}` };
    },
    appUrl: "https://sorted.example",
    now: () => NOON,
  };
});
afterAll(() => db.end());

describe("planning a meal", () => {
  it("gives the suggestion engine everything it needs, to this home only", async () => {
    const f = await facts();
    expect(f.home.cuisines).toEqual(["north_indian"]);
    expect(f.dishes.length).toBeGreaterThan(100);
    expect(f.stock.find((s) => s.item_id === "tomato")?.count).toBe(10);
    expect(await refused(db, stranger, "select public.planning_facts($1)", [home.household_id])).toMatch(/Only people in this home/);
  });

  it("suggests palak first on the real catalog, because it was bought 2 days ago and spoils soon", async () => {
    const s = suggestMeals(await facts(), { date: TODAY, meal: "dinner", now: NOON });
    expect(s.length).toBe(5);
    expect(s[0]!.uses_soon).toContain("spinach");
  });

  it("saves the dishes, what was shown, and the shopping list", async () => {
    const f = await facts();
    const shown = suggestMeals(f, { date: TODAY, meal: "lunch", now: NOON });
    const [{ id: shownId }] = await as(db, anita, "insert into public.suggestions_shown (household_id, for_date, meal, shown_to, options) values ($1, $2, 'lunch', 'family', $3) returning id", [home.household_id, TODAY, JSON.stringify(shown)]);
    const dal = f.recipes.find((r) => r.catalog_key === "dal_tadka")!;
    const roti = f.recipes.find((r) => r.catalog_key === "roti")!;
    const toBuy = toBuyFor(f, [dal.id, roti.id], 4, "today lunch", NOON).map((t) => ({ item: t.item_id, quantity: t.quantity, why: t.why }));
    await as(db, anita, "select public.plan_meal($1, $2, 'lunch', $3::uuid[], 4, 0, $4, $5)", [home.household_id, TODAY, [dal.id, roti.id], shownId, JSON.stringify(toBuy)]);

    const [plan] = await as(db, anita, "select status, eaters, picked_by_kind from public.meal_plans where meal = 'lunch'");
    expect(plan).toEqual({ status: "picked", eaters: 4, picked_by_kind: "family" });
    expect((await as(db, anita, "select count(*)::int as n from public.meal_plan_dishes"))[0].n).toBe(2);
    const [s] = await as(db, anita, "select picked_recipe_id from public.suggestions_shown where id = $1", [shownId]);
    expect(s.picked_recipe_id).toBe(dal.id);
    const [taste] = await as(db, anita, "select favourites from public.taste_profile");
    expect(taste.favourites.map((x: { dish_id: string }) => x.dish_id).sort()).toEqual(["dal_tadka", "roti"]);
  });

  it("refuses other homes and days that have passed", async () => {
    const f = await facts();
    const dal = f.recipes.find((r) => r.catalog_key === "dal_tadka")!;
    expect(await refused(db, stranger, "select public.plan_meal($1, $2, 'dinner', $3::uuid[], 4)", [home.household_id, TODAY, [dal.id]])).toMatch(/Only people in this home/);
    expect(await refused(db, anita, "select public.plan_meal($1, $2, 'dinner', $3::uuid[], 4)", [home.household_id, addDays(TODAY, -1), [dal.id]])).toMatch(/from today/);
    expect(await as(db, stranger, "select * from public.meal_plan_dishes")).toHaveLength(0);
  });

  it("sends the decided meals to the cook with the home's name", async () => {
    const [{ n }] = await as(db, anita, "select public.send_menu_to_cook($1, $2) as n", [home.household_id, TODAY]);
    expect(n).toBe(1);
    expect(await outgoing()).toEqual(["*Mehta ghar* · aaj ka menu\nDopahar (4 log): Dal tadka, Roti"]);
    const [plan] = await as(db, anita, "select status from public.meal_plans where meal = 'lunch'");
    expect(plan.status).toBe("sent_to_cook");
  });

  it("the cook can see the dishes, and asking for the menu shows them", async () => {
    expect((await say("menu"))[0]).toBe("*Aaj ka menu*\n*1. Mehta ghar*\nDopahar (4 log): Dal tadka, Roti\nRaat: abhi tay nahi");
  });
});

describe("the cut-off", () => {
  it("puts the day's cut-offs and the morning message on the list once", async () => {
    await tick(deps);
    await tick(deps);
    const tasks = await as(db, service, "select task, payload from public.due_tasks where dedupe_key like 'cutoff:%' or dedupe_key like 'morning:%'");
    const tomorrow = tasks.filter((t) => t.payload.date === addDays(TODAY, 1));
    expect(tomorrow.map((t) => t.task).sort()).toEqual(["menu_cutoff", "menu_cutoff", "morning_menu"]);
  });

  it("asks the cook to choose from what is at home when nobody picked dinner", async () => {
    await as(db, service, "update public.due_tasks set due_at = now() - interval '1 minute', state = 'waiting' where dedupe_key = $1", [`cutoff:${home.household_id}:${TODAY}:dinner`]);
    await tick(deps);
    const [ask] = await outgoing();
    expect(ask).toMatch(/^\*Mehta ghar\*: aaj raat ka khana abhi tay nahi hua \(4 log\)\.\nGhar mein jo saamaan hai, usse yeh ban sakta hai:\n1 /);
    expect(ask).toMatch(/\n3 .+\nNumber bhejiye\.$/);

    const reply = await say("2");
    expect(reply[0]).toMatch(/^Theek hai\. \*Mehta ghar\*: aaj raat mein \*.+\*\. Ghar walon ko bata diya\.$/);
    const [plan] = await as(db, anita, "select status, picked_by_kind from public.meal_plans where meal = 'dinner'");
    expect(plan).toEqual({ status: "sent_to_cook", picked_by_kind: "cook" });
    const [note] = await as(db, anita, "select body from public.messages where type = 'system' order by created_at desc limit 1");
    expect(note.body).toMatch(/^Sunita chose .+ for dinner today\.$/);
    const [shown] = await as(db, anita, "select shown_to, picked_recipe_id is not null as picked from public.suggestions_shown where shown_to = 'cook'");
    expect(shown).toEqual({ shown_to: "cook", picked: true });
  });

  it("a family pick already sent is left alone at the cut-off", async () => {
    await as(db, service, "update public.due_tasks set due_at = now() - interval '1 minute', state = 'waiting' where dedupe_key = $1", [`cutoff:${home.household_id}:${TODAY}:lunch`]);
    await tick(deps);
    expect(await outgoing()).toEqual([]);
  });

  it("the morning message covers every home in visit order", async () => {
    // Late in the day the scheduler no longer creates this morning's task, so put it on the list here.
    await as(
      db,
      service,
      `insert into public.due_tasks (cook_id, task, payload, due_at, dedupe_key) values ($1, 'morning_menu', $2, now() - interval '1 minute', $3)
       on conflict (dedupe_key) do update set due_at = excluded.due_at, state = 'waiting'`,
      [cookId, JSON.stringify({ date: TODAY }), `morning:${cookId}:${TODAY}`],
    );
    await tick(deps);
    const [msg] = await outgoing();
    expect(msg).toMatch(/^Namaste Sunita ji\. Aaj ka menu:\n\n\*1\. Mehta ghar\* \(10:00\)\nDopahar \(4 log\): Dal tadka, Roti\nRaat \(4 log\): .+\n\nKuch khatam ho to yahin bata dijiye\.$/);
  });

  it("keeps quiet late at night", () => {
    expect(quietUntil(new Date("2026-12-14T18:00:00Z"))?.toISOString()).toBe("2026-12-15T01:00:00.000Z"); // 11:30 PM → 6:30 AM
    expect(quietUntil(new Date("2026-12-14T20:00:00Z"))?.toISOString()).toBe("2026-12-15T01:00:00.000Z"); // 1:30 AM → 6:30 AM
    expect(quietUntil(new Date("2026-12-14T06:30:00Z"))).toBeNull();
  });
});

describe("after the meal", () => {
  it("a rating needs the meal cooked first", async () => {
    const [plan] = await as(db, anita, "select id from public.meal_plans where meal = 'lunch'");
    expect(await refused(db, anita, "select public.rate_meal($1, 'up')", [plan.id])).toMatch(/once it has been cooked/);
  });

  it("marking it cooked takes the ingredients out of stock, once", async () => {
    const f = await facts();
    const lunch = f.meals.find((m) => m.meal === "lunch" && m.date === TODAY)!;
    const changes = cookedChangesFor(f, lunch.recipe_ids, 4);
    const [{ ok }] = await as(db, anita, "select public.mark_meal_cooked($1, $2) as ok", [lunch.id, JSON.stringify(changes)]);
    expect(ok).toBe(true);
    const [{ again }] = await as(db, anita, "select public.mark_meal_cooked($1, $2) as again", [lunch.id, JSON.stringify(changes)]);
    expect(again).toBe(false);
    const [tomato] = await as(db, anita, "select count from public.current_stock where item_id = 'tomato'");
    expect(Number(tomato.count)).toBe(9); // dal tadka for 4 uses one
    const cooked = await as(db, anita, "select distinct reason, meal_plan_id from public.stock_changes where reason = 'cooked'");
    expect(cooked).toEqual([{ reason: "cooked", meal_plan_id: lunch.id }]);
  });

  it("thumbs up and down feed the taste profile, and two downs stop a dish", async () => {
    const [plan] = await as(db, anita, "select id from public.meal_plans where meal = 'lunch'");
    await as(db, anita, "select public.rate_meal($1, 'down')", [plan.id]);
    const [t] = await as(db, anita, "select favourites, recipe_scores from public.taste_profile");
    expect(t.favourites.find((x: { dish_id: string }) => x.dish_id === "dal_tadka")).toMatchObject({ picks: 1, downs: 1 });
    expect(Object.values(t.recipe_scores)).toContain(-1);
    expect(await refused(db, stranger, "select public.rate_meal($1, 'up')", [plan.id])).toMatch(/not found/);

    // A second thumbs down on another day: dal tadka is no longer suggested.
    const [{ id: other }] = await as(db, service, "insert into public.meal_plans (household_id, date, meal, recipe_id, eaters, status, picked_by_kind) select $1, $2, 'lunch', recipe_id, 4, 'cooked', 'family' from public.meal_plans where id = $3 returning id", [home.household_id, addDays(TODAY, -5), plan.id]);
    await as(db, service, "insert into public.meal_plan_dishes (meal_plan_id, household_id, recipe_id) select $1, household_id, recipe_id from public.meal_plans where id = $1", [other]);
    await as(db, anita, "select public.rate_meal($1, 'down')", [other]);
    const [t2] = await as(db, anita, "select stop_suggesting from public.taste_profile");
    expect(t2.stop_suggesting).toEqual([{ dish_id: "dal_tadka", why: "thumbs down 2 times" }]);
  });

  it("meals whose time has passed are closed by the scheduler", async () => {
    const f = await facts();
    const palak = f.recipes.find((r) => r.catalog_key === "palak_paneer")!;
    const [{ id }] = await as(db, service, "insert into public.meal_plans (household_id, date, meal, recipe_id, eaters, status, picked_by_kind) values ($1, $2, 'dinner', $3, 4, 'sent_to_cook', 'family') returning id", [home.household_id, addDays(TODAY, -1), palak.id]);
    await as(db, service, "insert into public.meal_plan_dishes (meal_plan_id, household_id, recipe_id) values ($1, $2, $3)", [id, home.household_id, palak.id]);
    const before = await as(db, anita, "select gauge from public.current_stock where item_id = 'paneer'");
    const r = await tick(deps);
    expect(r.closed).toBeGreaterThanOrEqual(1);
    const [plan] = await as(db, anita, "select status from public.meal_plans where id = $1", [id]);
    expect(plan.status).toBe("cooked");
    const after = await as(db, anita, "select gauge from public.current_stock where item_id = 'paneer'");
    expect(after[0].gauge).toBeLessThan(before[0].gauge);
  });

  it("'no cooking' takes a meal off the plan and the cook is not asked", async () => {
    await as(db, anita, "select public.clear_meal($1, $2, 'lunch', true)", [home.household_id, addDays(TODAY, 1)]);
    const [plan] = await as(db, anita, "select status, eaters from public.meal_plans where date = $1 and meal = 'lunch'", [addDays(TODAY, 1)]);
    expect(plan).toEqual({ status: "skipped", eaters: 0 });
  });
});
