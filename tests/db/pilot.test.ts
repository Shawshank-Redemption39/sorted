// The home pilot end to end on a real database: the family sets up and picks, the cook
// talks to the bot (WhatsApp faked), the family is told and buys. Plus the privacy rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter, service, anon } from "./helpers.ts";
import { flushOutgoing, processQueue, saveWebhook, sweep, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { addDays, ist } from "../../packages/engines/src/days/days.ts";
import { homeSummary } from "../../packages/engines/src/meals/meals.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone();
const rohan = newPhone();
const stranger = newPhone();
const COOK = "+919800000001";
let home: string;
let other: string;
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);

const outbox: { phone: string; body: string; buttons: string[] | null }[] = [];
let failNextSend = false;
let deps: BotDeps;
let n = 0;

function waBody(phone: string, text: string) {
  return { entry: [{ changes: [{ value: { contacts: [{ wa_id: phone.slice(1), profile: { name: "Rekha" } }], messages: [{ from: phone.slice(1), id: `wamid.in.${++n}`, timestamp: "1", type: "text", text: { body: text } }] } }] }] };
}

/** She sends a message; returns what the bot sent back. */
async function cookSays(text: string, phone = COOK): Promise<string[]> {
  const before = outbox.length;
  await saveWebhook(deps, waBody(phone, text));
  await processQueue(deps);
  return outbox.slice(before).map((o) => o.body);
}

const facts = async (who = priya, id = home) => (await as(db, who, "select public.home_facts($1) as f", [id]))[0].f as HomeFacts;

beforeAll(async () => {
  db = await freshDatabase("sorted_pilot");
  const items = (await db.query("select id, name, names from public.items")).rows;
  deps = {
    rpc: rpcAdapter(db),
    items: async () => items,
    send: async (phone, body, buttons) => {
      if (failNextSend) {
        failNextSend = false;
        return { ok: false, error: "Service unavailable" };
      }
      outbox.push({ phone, body, buttons });
      return { ok: true, wa_id: `wamid.out.${++n}` };
    },
  };
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  other = (await as(db, stranger, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("setup", () => {
  it("who eats, then the cook, whose number can come later", async () => {
    await as(db, priya, "select public.set_home_details($1, null, 4)", [home]);
    // Before they've talked to her: no number yet.
    const first = (await as(db, priya, "select public.set_cook($1, 'Rekha', '', '10:30', '{}', '{lunch,dinner}') as r", [home]))[0].r;
    expect(first.phone).toBeNull();
    expect((await facts()).cook?.phone).toBeNull();
    expect(await refused(db, priya, "select public.set_cook($1, 'Rekha', '12345', '10:30', '{}', '{lunch,dinner}')", [home])).toMatch(/doesn't look right/);
    // She agrees: the number is added to the same cook.
    const r = (await as(db, priya, "select public.set_cook($1, 'Rekha', '98000 00001', '10:30', '{}', '{lunch,dinner}') as r", [home]))[0].r;
    expect(r.phone).toBe(COOK);
    expect(r.cook_id).toBe(first.cook_id);
    const f = await facts();
    expect(f.household.setup_step).toBe(3);
    expect(f.cook?.name).toBe("Rekha");
    expect(f.schedule).toEqual({ arrives_at: "10:30", days_off: [], leave_dates: [], meals: ["lunch", "dinner"] });
  });

  it("a second family member joins with the house code and waits for approval", async () => {
    const code = (await as(db, priya, "select house_code from public.households where id = $1", [home]))[0].house_code;
    const r = (await as(db, rohan, "select public.request_join($1, 'Rohan') as r", [code]))[0].r;
    expect(r.status).toBe("waiting");
    await refused(db, rohan, "select public.home_facts($1)", [home]);
    const id = (await as(db, priya, "select id from public.members where username = 'Rohan'"))[0].id;
    await as(db, priya, "select public.approve_member($1)", [id]);
    expect((await facts(rohan)).household.name).toBe("Sharma ghar");
  });

  it("the family picks today's and tomorrow's food, from the catalog and its own dishes", async () => {
    await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"aloo_gobi"}]')`, [home, today]);
    await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"matar_paneer"},{"dish_id":"roti"}]')`, [home, tomorrow]);
    const kadhi = (await as(db, priya, `select public.add_home_dish($1, 'Nani''s kadhi', '{lunch,dinner}', '[{"item_id":"curd"},{"item_id":"besan"},{"name":"Kadhi patta"}]') as id`, [home]))[0].id;
    await as(db, rohan, `select public.plan_meal($1, $2, 'dinner', $3)`, [home, today, JSON.stringify([{ home_dish_id: kadhi }])]);
    const f = await facts();
    const lunch = f.meals.find((m) => m.date === tomorrow && m.meal === "lunch")!;
    expect(lunch.dishes.map((d) => d.name)).toEqual(["Matar paneer", "Roti"]);
    // main ingredients only: never salt, oil or everyday masalas
    expect(lunch.dishes[0]!.ingredients.map((i) => i.item_id).sort()).toEqual(["green_peas", "onion", "paneer", "tomato"]);
    const dinner = f.meals.find((m) => m.date === today && m.meal === "dinner")!;
    expect(dinner.picked_by).toBe("Rohan");
    expect(dinner.dishes[0]!.ingredients.map((i) => i.item_id ?? i.name)).toEqual(["curd", "besan", "Kadhi patta"]);
  });
});

describe("the cook's visit on WhatsApp", () => {
  it("a number no family added is told how to join, and nothing else happens", async () => {
    const r = await cookSays("hi", "+919811111111");
    expect(r[0]).toContain("abhi kisi ghar se juda nahi hai");
  });

  it("her first message asks for consent in her words", async () => {
    const r = await cookSays("Sharma");
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("sirf khane ke kaam ke liye");
  });

  it("Haan: today's menu, then tomorrow's ingredients to check", async () => {
    const r = await cookSays("Haan");
    expect(r[0]).toContain("Shukriya");
    expect(r[1]).toBe("*Sharma ghar*, aaj:\nLunch, 4 log: aloo gobi.\nDinner, 4 log: nani's kadhi.");
    expect(r[2]).toMatch(/^\*Sharma ghar\*, kal \(\w+\) ke liye check kar lijiye:\nLunch: matar paneer, roti\. Chahiye: /);
    expect(r[2]).toContain("Dinner abhi tay nahi hua.");
    expect(outbox.at(-1)!.buttons).toEqual(["Sab hai", "Kuch kam hai"]);
    const f = await facts();
    expect(f.meals.filter((m) => m.date === today).every((m) => m.with_cook_at)).toBe(true);
    expect(f.meals.find((m) => m.date === tomorrow)!.check_sent_at).not.toBeNull();
    expect(f.events.map((e) => e.title)).toContain("Rekha has today's menu");
    expect(f.cook?.consent_at).not.toBeNull();
  });

  it("'paneer nahi hai' is read back, and nothing is saved until she says Haan", async () => {
    const r = await cookSays("paneer nahi hai, tamatar thoda hai");
    expect(r).toEqual(["*Sharma ghar*, kal ke liye: paneer nahi, tamatar kam. Sahi hai?"]);
    expect((await facts()).list).toEqual([]);
  });

  it("Haan: the family sees it on the list and in updates the same minute", async () => {
    expect(await cookSays("Haan")).toEqual(["*Sharma ghar*: theek hai. Ghar walon ko bata diya."]);
    const f = await facts();
    expect(f.list.map((r) => [r.name, r.status, r.for_date, r.for_meals, r.source])).toEqual([
      ["Paneer", "out", tomorrow, ["lunch"], "cook"],
      ["Tomato", "low", tomorrow, ["lunch"], "cook"],
    ]);
    expect(f.list[0]!.needed_by).not.toBeNull();
    expect(f.events[0]!.title).toMatch(/^Rekha checked \w+'s food$/);
    expect(f.events[0]!.body).toMatch(/^Needed: Paneer and Tomato \(running low\)\. Buy by \w{3} 10:30 AM\. It's on your list\.$/);
    const card = homeSummary(f, new Date()).today; // today's meals are with Rekha
    expect(card.map((c) => c.state)).toEqual(["with_cook", "with_cook"]);
  });

  it("the family buys: the meal is ready", async () => {
    let f = await facts();
    for (const r of f.list) await as(db, priya, "select public.mark_bought($1)", [r.id]);
    f = await facts();
    expect(f.list.every((r) => r.bought_by === "Priya")).toBe(true);
    const lunch = f.meals.find((m) => m.date === tomorrow && m.meal === "lunch")!;
    expect(lunch.checked_by).toBe("cook");
  });

  it("a pick made while she is still here is sent to her within the minute", async () => {
    await as(db, priya, `select public.plan_meal($1, $2, 'dinner', '[{"dish_id":"rajma"}]')`, [home, tomorrow]);
    const before = outbox.length;
    await sweep(deps);
    expect(outbox.slice(before).map((o) => o.body)[0]).toMatch(/kal \(\w+\) ke liye check kar lijiye:\nDinner: rajma\./);
    expect(await cookSays("Sab hai")).toEqual(["*Sharma ghar*: theek hai, shukriya."]);
    const f = await facts();
    expect(f.meals.find((m) => m.date === tomorrow && m.meal === "dinner")!.checked_at).not.toBeNull();
    // and nothing more is sent on the next sweep
    const again = outbox.length;
    await sweep(deps);
    expect(outbox.length).toBe(again);
  });

  it("Shuru locks today's food for the family", async () => {
    expect(await cookSays("Shuru")).toEqual(["*Sharma ghar*: theek hai."]);
    const msg = await refused(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [home, today]);
    expect(msg).toBe("Rekha has already started cooking. This meal can't be changed now");
  });

  it("Ho gaya closes it", async () => {
    expect(await cookSays("Ho gaya")).toEqual(["*Sharma ghar*: shukriya!"]);
    const f = await facts();
    expect(f.meals.filter((m) => m.date === today).every((m) => m.cooked_at)).toBe(true);
  });

  it("'kal chhutti' is confirmed, then the family is told and the day is marked", async () => {
    expect(await cookSays("kal chhutti")).toEqual(["Kal chhutti? Sharma ghar ko bata dein?"]);
    await cookSays("haan");
    const f = await facts();
    expect(f.schedule!.leave_dates).toEqual([tomorrow]);
    expect(f.events[0]!.title).toMatch(/^Rekha won't come on \w+$/);
  });

  it("a message delivered twice is handled once", async () => {
    const body = waBody(COOK, "menu");
    await saveWebhook(deps, body);
    const r = await saveWebhook(deps, body);
    expect(r).toEqual({ saved: 0, duplicates: 1 });
    await processQueue(deps);
  });

  it("a send WhatsApp refuses is retried", async () => {
    failNextSend = true;
    await saveWebhook(deps, waBody(COOK, "Ho gaya"));
    await processQueue(deps);
    const failed = await as(db, service, "select count(*)::int as n from public.messages where direction = 'out' and status = 'failed'");
    expect(failed[0].n).toBe(1);
    await flushOutgoing(deps);
    const left = await as(db, service, "select count(*)::int as n from public.messages where direction = 'out' and status = 'failed'");
    expect(left[0].n).toBe(0);
  });
});

describe("late pick: the family checks it themselves", () => {
  it("ticks what is missing; it goes on the list and the day counts as checked", async () => {
    const day = addDays(today, 3);
    await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"palak_paneer"}]')`, [home, day]);
    await as(db, priya, `select public.family_check($1, $2, '[{"item_id":"spinach","name":"Spinach","status":"out","for_meals":["lunch"]}]', now() + interval '3 days')`, [home, day]);
    const f = await facts();
    const m = f.meals.find((x) => x.date === day)!;
    expect(m.checked_by).toBe("family");
    expect(f.list.find((r) => r.name === "Spinach")).toMatchObject({ source: "family", added_by: "Priya", for_meals: ["lunch"] });
  });

  it("the same thing twice stays one row, with the earliest need", async () => {
    await as(db, priya, `select public.add_to_list($1, '[{"name":"spinach"}]')`, [home]);
    const f = await facts();
    expect(f.list.filter((r) => r.name.toLowerCase() === "spinach")).toHaveLength(1);
  });
});

describe("privacy", () => {
  it("another home sees none of this home", async () => {
    for (const t of ["meals", "meal_dishes", "home_dishes", "shopping_items", "home_events", "messages", "links", "members"]) {
      const rows = await as(db, stranger, `select * from public.${t} where ${t === "meal_dishes" ? "meal_id in (select id from public.meals where household_id = $1)" : "household_id = $1"}`, [home]);
      expect(rows, t).toEqual([]);
    }
    expect(await as(db, stranger, "select * from public.cooks")).toEqual([]);
    await refused(db, stranger, "select public.home_facts($1)", [home]);
    await refused(db, stranger, `select public.plan_meal($1, $2, 'lunch', '[]')`, [home, tomorrow]);
    await refused(db, stranger, `select public.add_to_list($1, '[{"name":"x"}]')`, [home]);
    const row = (await facts()).list[0]!.id;
    await refused(db, stranger, "select public.mark_bought($1)", [row]);
    expect((await facts(stranger, other)).list).toEqual([]);
  });

  it("signed-out visitors get nothing", async () => {
    await refused(db, anon, "select * from public.meals");
  });

  it("the apps cannot write tables directly, or call the bot's functions", async () => {
    await refused(db, priya, "insert into public.shopping_items (household_id, name, source) values ($1, 'x', 'family')", [home]);
    // an update the rules don't allow changes no rows
    expect(await as(db, priya, "update public.meals set started_at = null where household_id = $1 returning id", [home])).toEqual([]);
    await refused(db, priya, "select public.bot_cook($1)", [COOK]);
    await refused(db, priya, `select public.bot_add_event($1, 'x', 'Fake', null)`, [home]);
  });

  it("only the admin can change the cook", async () => {
    await refused(db, rohan, "select public.set_cook($1, 'Someone', '9800000009', '09:00', '{}', '{lunch}')", [home]);
  });
});
