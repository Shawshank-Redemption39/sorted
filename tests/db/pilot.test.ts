// The home pilot end to end on a real database: the family sets up and picks, the cook
// talks to the bot (WhatsApp faked), the family is told and buys. Plus the privacy rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter, service, anon } from "./helpers.ts";
import { flushOutgoing, processQueue, saveWebhook, sweep, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { addDays, atIst, ist } from "../../packages/engines/src/days/days.ts";
import { homeSummary } from "../../packages/engines/src/meals/meals.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

/** Her morning visit, whatever the hour the tests run at: later in the day the bot asks if lunch is cooked first. Never ahead of the database's clock. */
const morning = () => new Date(Math.min(Date.now(), atIst(ist(new Date()).date, "10:35").getTime()));

let db: pg.Client;
const priya = newPhone();
const rohan = newPhone();
const stranger = newPhone();
const COOK = "+919800000001";
let home: string;
let other: string;
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);

const outbox: { phone: string; body: string; buttons: string[] | null; list?: unknown }[] = [];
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
    now: morning,
    send: async (phone, body, buttons, list) => {
      if (failNextSend) {
        failNextSend = false;
        return { ok: false, error: "Service unavailable" };
      }
      outbox.push({ phone, body, buttons, list });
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
    expect(f.schedule).toEqual({ arrives_at: "10:30", second_arrives_at: null, days_off: [], leave_dates: [], meals: ["lunch", "dinner"] });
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
    // main ingredients, garnish and masalas that run out: never salt, oil or everyday masalas
    expect(lunch.dishes[0]!.ingredients.map((i) => i.item_id).sort()).toEqual(["coriander_leaves", "ginger_garlic_paste", "green_peas", "onion", "paneer", "tomato"]);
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

  it("Haan: one message with today's and tomorrow's food, every ingredient, and one check for both", async () => {
    const r = await cookSays("Haan");
    expect(r).toHaveLength(2);
    expect(r[0]).toContain("dhanyavaad ji");
    expect(r[1]).toMatch(/^Namaste ji! \*Sharma ghar\*\n\n\*Aaj lunch\* \(4 log\):\nAloo gobi: 1 gobi, 2 aloo, 1 tamatar, dhaniya, adrak, hari mirch\n\n\*Aaj dinner\* \(4 log\):\nNani's kadhi: dahi, besan, kadhi patta\n\n\*Kal lunch ke liye\* \(\w+, 4 log\):\nMatar paneer: 250 g paneer, 250 g matar, 2 pyaz, 3 tamatar, dhaniya, ginger garlic paste\nRoti: 12\n/);
    expect(r[1]).toContain("*Kal dinner* abhi tay nahi hua.");
    expect(r[1]).toMatch(/Aaj aur kal ka sab saamaan ghar mein hai\?$/);
    expect(outbox.at(-1)!.buttons).toEqual(["Haan ji", "Kuch kam hai"]);
    const f = await facts();
    expect(f.meals.filter((m) => m.date === today).every((m) => m.with_cook_at)).toBe(true);
    expect(f.meals.find((m) => m.date === tomorrow)!.check_sent_at).not.toBeNull();
    expect(f.events.map((e) => e.title)).toContain("Rekha has today's menu");
    expect(f.cook?.consent_at).not.toBeNull();
  });

  it("'paneer nahi hai': on the list and in the family's updates the same minute, and she is told what was added", async () => {
    expect(await cookSays("paneer nahi hai, tamatar thoda hai")).toEqual(["*Sharma ghar*: Aaj: tamatar kam. Kal ke liye: paneer nahi. Sahi hai ji?"]);
    expect(outbox.at(-1)!.buttons).toEqual(["Haan ji", "Nahi"]);
    expect((await facts()).list).toEqual([]); // nothing goes to the family before her Haan
    // What she told us, then the first dish to confirm by name, the day in front.
    expect(await cookSays("Haan ji")).toEqual(["*Sharma ghar*: paneer aur tamatar (kam) ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!", expect.stringMatching(/^\*Sharma ghar\*: \*AAJ [A-Z]+\*: .+\. Theek hai ji\?$/)]);
    const f = await facts();
    expect(f.list.map((r) => [r.name, r.status, r.for_date, r.for_meals, r.source])).toEqual([
      // Tomato is in today's aloo gobi, so it is needed today; paneer only tomorrow.
      ["Tomato", "low", today, ["lunch"], "cook"],
      ["Paneer", "out", tomorrow, ["lunch"], "cook"],
    ]);
    expect(f.list[1]!.needed_by).not.toBeNull();
    expect(f.events[0]!.title).toMatch(/^Rekha checked today's and \w+'s food$/);
    expect(f.events[0]!.body).toMatch(/^Needed today: Tomato \(running low\)\. Needed for \w+: Paneer\. Buy by \w{3} 10:30 AM\. Approve it in Groceries and it goes into the Zepto cart\.$/);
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
    expect(outbox.slice(before).map((o) => o.body)[0]).toMatch(/^\*Sharma ghar\*\n\n\*Kal dinner ke liye\* \(\w+, 4 log\):\nRajma: 1 cup rajma[^\n]*\n\nKya sab saamaan ghar mein hai\?$/);
    expect(await cookSays("Haan ji")).toEqual(["*Sharma ghar*: bahut accha, shukriya ji!", "*Sharma ghar*: *KAL DINNER*: Rajma. Theek hai ji?"]);
    // Her yes to the dish is kept on the dish, and the family's facts carry it.
    expect(await cookSays("Theek hai")).toEqual(["*Sharma ghar*: sab pakka. Bahut shukriya ji!"]);
    expect((await facts()).meals.find((m) => m.date === tomorrow && m.meal === "dinner")!.dishes[0]!.confirmed_at).toBeTruthy();
    const f = await facts();
    expect(f.meals.find((m) => m.date === tomorrow && m.meal === "dinner")!.checked_at).not.toBeNull();
    // and nothing more is sent on the next sweep
    const again = outbox.length;
    await sweep(deps);
    expect(outbox.length).toBe(again);
  });

  it("a missing thing the cook never confirms is asked about once more, and stays off the list", async () => {
    await cookSays("paneer khatam");
    const list = (await facts()).list.length;
    const events = (await facts()).events.length;
    const later = { ...deps, now: () => new Date(deps.now!().getTime() + 16 * 60_000) };
    const sent = outbox.length;
    await sweep(deps);
    expect(outbox.length).toBe(sent);
    await Promise.all([sweep(later), sweep(later)]);
    await sweep(later);
    expect(outbox.slice(sent).map((o) => o.body)).toEqual([expect.stringMatching(/^\*Sharma ghar\*: bas ek baar bata dijiye ji\. .*paneer nahi.*Sahi hai ji\?$/)]);
    expect((await facts()).list.length).toBe(list);
    expect((await facts()).events.length).toBe(events);
    await cookSays("Nahi");
    await db.query("update public.cooks set open_question = null");
  });

  it("a list Sorted sends ('Saamaan chuniye') is saved with the message and goes out with it", async () => {
    const list = { button: "Saamaan chuniye", sections: [{ title: "Kal: Rajma", rows: [{ id: "sorted:miss:rajma", title: "Rajma" }] }] };
    await as(db, service, "select public.bot_queue_out($1, $2, $3, null, $4)", [COOK, "*Sharma ghar*: kya kam hai?", home, JSON.stringify(list)]);
    const before = outbox.length;
    await flushOutgoing(deps);
    expect(outbox.slice(before)).toMatchObject([{ body: "*Sharma ghar*: kya kam hai?", list }]);
    // and her tap comes back as the row's id
    expect(await cookSays("sorted:miss:rajma")).toEqual(["*Sharma ghar*: Kal ke liye: rajma nahi. Sahi hai ji?"]);
    expect(await cookSays("Haan ji")).toEqual(["*Sharma ghar*: rajma ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!"]);
  });

  it("Shuru locks today's food for the family", async () => {
    expect(await cookSays("Shuru")).toEqual(["*Sharma ghar*: theek hai ji."]);
    const msg = await refused(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [home, today]);
    expect(msg).toBe("Rekha has already started cooking. This meal can't be changed now");
  });

  it("Ho gaya closes it", async () => {
    expect(await cookSays("Ho gaya")).toEqual(["*Sharma ghar*: bahut shukriya ji!"]);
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
    // tried again a minute later, not straight away
    expect(await flushOutgoing(deps)).toBe(0);
    await db.query("update public.messages set taken_at = taken_at - interval '2 minutes' where direction = 'out' and status = 'failed'");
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
    expect(await as(db, stranger, "select id, phone from public.cooks")).toEqual([]);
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

  // Supabase gives the app nothing on a new table unless a migration grants it. A table left out
  // fails live with "permission denied", so every table must be readable by signed-in people
  // (the row rules then decide which rows), and none by signed-out visitors.
  it("every table says who may read it", async () => {
    const tables = (await db.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename as string);
    expect(tables.length).toBeGreaterThan(20);
    for (const t of tables) {
      const can = (await db.query("select has_table_privilege('authenticated', $1, 'select') as whole, has_any_column_privilege('authenticated', $1, 'select') as some, has_table_privilege('anon', $1, 'select') as anon, has_table_privilege('service_role', $1, 'select, insert, update, delete') as server, has_table_privilege('authenticated', $1, 'insert') or has_table_privilege('authenticated', $1, 'update') or has_table_privilege('authenticated', $1, 'delete') as writes", [`public.${t}`])).rows[0];
      expect({ t, ...can }).toEqual({ t, whole: t !== "cooks", some: true, anon: false, server: true, writes: false });
    }
  });

  it("the apps cannot write tables directly, or call the bot's functions", async () => {
    await refused(db, priya, "insert into public.shopping_items (household_id, name, source) values ($1, 'x', 'family')", [home]);
    await refused(db, priya, "update public.meals set started_at = null where household_id = $1 returning id", [home]);
    await refused(db, priya, "select public.bot_cook($1)", [COOK]);
    await refused(db, priya, `select public.bot_add_event($1, 'x', 'Fake', null)`, [home]);
  });

  it("only the admin can change the cook", async () => {
    await refused(db, rohan, "select public.set_cook($1, 'Someone', '9800000009', '09:00', '{}', '{lunch}')", [home]);
  });
});

describe("one message at a time for each cook", () => {
  it("a second worker running at the same time leaves her next message alone", async () => {
    await saveWebhook(deps, waBody(COOK, "menu"));
    await saveWebhook(deps, waBody(COOK, "Sab hai"));
    const first = await deps.rpc<{ body: string }[]>("bot_take_incoming", { p_limit: 10 });
    expect(first.map((m) => m.body)).toEqual(["menu"]);
    // the first is still being handled: nothing else of hers is taken
    expect(await deps.rpc("bot_take_incoming", { p_limit: 10 })).toEqual([]);
    await deps.rpc("bot_finish_incoming", { p_message: (first[0] as any).id, p_status: "done" });
    const second = await deps.rpc<{ body: string }[]>("bot_take_incoming", { p_limit: 10 });
    expect(second.map((m) => m.body)).toEqual(["Sab hai"]);
    await deps.rpc("bot_finish_incoming", { p_message: (second[0] as any).id, p_status: "done" });
  });

  it("replies go out in the order they were written", async () => {
    const before = outbox.length;
    for (const body of ["pehla", "doosra", "teesra"]) await deps.rpc("bot_queue_out", { p_phone: COOK, p_body: body });
    await flushOutgoing(deps);
    expect(outbox.slice(before).map((o) => o.body)).toEqual(["pehla", "doosra", "teesra"]);
  });
});

describe("bot health", () => {
  it("says all is well, then names what failed", async () => {
    await db.query("update public.messages set status = 'done' where status in ('failed', 'queued', 'processing')");
    expect((await db.query("select private.bot_health() as h")).rows[0].h).toMatchObject({ ok: true, problems: [] });
    await db.query("insert into public.messages (phone, direction, type, body, status, error) values ($1, 'out', 'text', 'x', 'failed', 'Recipient not in allowed list')", [COOK]);
    const h = (await db.query("select private.bot_health() as h")).rows[0].h;
    expect(h.ok).toBe(false);
    expect(h.problems[0]).toBe("1 reply(ies) could not be sent on WhatsApp. Last error: Recipient not in allowed list");
    await refused(db, priya, "select private.bot_health()");
    await db.query("update public.messages set status = 'done' where status = 'failed'");
  });
});

describe("bot health: the every-minute run", () => {
  it("tells an error from a run that gave no answer in time", async () => {
    // Supabase's own table of answers; it isn't there in tests.
    await db.query("create schema net; create table net._http_response (status_code int, error_msg text, created timestamptz not null default now())");
    const problems = async () => (await db.query("select private.bot_health() as h")).rows[0].h.problems as string[];
    try {
      await db.query("insert into net._http_response (status_code) values (200)");
      expect(await problems()).toEqual([]);
      await db.query("insert into net._http_response (error_msg) values ('Timeout of 30000 ms reached')");
      expect(await problems()).toEqual([expect.stringContaining("gave no answer 1 time(s)")]);
      await db.query("insert into net._http_response (status_code) values (500), (500)");
      expect(await problems()).toEqual(["The bot worker answered with an error 2 time(s).", expect.stringContaining("gave no answer 1 time(s)")]);
    } finally {
      await db.query("drop schema net cascade");
    }
  });
});

describe("a cook shared by two homes", () => {
  it("each home's name for her stays its own", async () => {
    await as(db, stranger, "select public.set_cook($1, 'Rekha didi', '98000 00001', '16:00', '{}', '{dinner}')", [other]);
    expect((await facts()).cook?.name).toBe("Rekha");
    expect((await facts(stranger, other)).cook?.name).toBe("Rekha didi");
    // The shared row holds no name, and families can't read the bot's notes about her.
    expect((await db.query("select name from public.cooks where phone = $1", [COOK])).rows[0].name).toBeNull();
    await refused(db, stranger, "select open_question from public.cooks");
    await refused(db, stranger, "select last_household_id from public.cooks");
  });

  it("her Haan for one home doesn't count for the new one", async () => {
    expect((await facts(stranger, other)).cook?.consent_at).toBeNull();
    expect((await facts()).cook?.consent_at).not.toBeNull();
    // Her usual home still works, and the new one isn't mentioned.
    const usual = await cookSays("Sharma");
    expect(usual.join(" ")).not.toContain("Mehta");
    const sweepHomes = await deps.rpc<{ household_id: string }[]>("bot_homes_to_sweep", {});
    expect(sweepHomes.map((r) => r.household_id)).not.toContain(other);
    // She names the new home: asked first.
    const ask = await cookSays("Mehta");
    expect(ask).toHaveLength(1);
    expect(ask[0]).toContain("*Mehta ghar* ne bhi aapko Sorted par joda hai");
    await cookSays("Haan");
    expect((await facts(stranger, other)).cook?.consent_at).not.toBeNull();
  });
});
