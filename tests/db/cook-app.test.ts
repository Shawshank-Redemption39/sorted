// The cook's side of the app on a real database: WhatsApp se login, what she can and cannot
// read, her taps (which run the bot's own steps), her pay record, and the privacy rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter, anon } from "./helpers.ts";
import { processQueue, saveWebhook, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { handleCookTap, type CookTap } from "../../supabase/functions/_shared/cookApp.ts";
import { addDays, atIst, ist } from "../../packages/engines/src/days/days.ts";
import type { CookFacts, HomeFacts } from "../../packages/shared/src/index.ts";

/** Her morning visit, whatever the hour the tests run at: later in the day the bot asks if lunch is cooked first. Never ahead of the database's clock. */
const morning = () => new Date(Math.min(Date.now(), atIst(ist(new Date()).date, "10:35").getTime()));

let db: pg.Client;
const priya = newPhone(); // admin, Sharma ghar
const rohan = newPhone(); // member, Sharma ghar
const anil = newPhone(); // admin, Mehta ghar
const neha = newPhone(); // admin, Gupta ghar, who has another cook
const rekhaPhone = newPhone(); // Rekha's phone session in the app
const thief = newPhone(); // someone who got hold of a used link
const sunitaPhone = newPhone(); // the Gupta home's cook
const REKHA = "+919800000011";
const SUNITA = "+919800000022";
let sharma: string;
let mehta: string;
let gupta: string;
let sharmaCode: string;
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);
const month = `${today.slice(0, 7)}-01`;

const outbox: { phone: string; body: string }[] = [];
let deps: BotDeps;
let n = 0;

async function cookSays(text: string, phone = REKHA): Promise<string[]> {
  const before = outbox.length;
  await saveWebhook(deps, { entry: [{ changes: [{ value: { messages: [{ from: phone.slice(1), id: `wamid.in.${++n}`, timestamp: "1", type: "text", text: { body: text } }] } }] }] });
  await processQueue(deps);
  return outbox.slice(before).map((o) => o.body);
}
const tokenIn = (replies: string[]) => replies.join("\n").match(/#cook-login=([0-9a-f]+)/)?.[1] ?? null;
const login = async (who: typeof priya, token: string | null) => (await as(db, who, "select public.cook_login($1) as r", [token]))[0].r.status as string;
const cookFacts = async (who = rekhaPhone) => (await as(db, who, "select public.cook_facts() as f"))[0].f as CookFacts | null;
const homeFacts = async (who: typeof priya, id: string) => (await as(db, who, "select public.home_facts($1) as f", [id]))[0].f as HomeFacts;
const tap = (t: CookTap, who = rekhaPhone) => handleCookTap(deps, (who as { uid: string }).uid, t);

beforeAll(async () => {
  db = await freshDatabase("sorted_cook_app");
  const items = (await db.query("select id, name, names from public.items")).rows;
  deps = {
    rpc: rpcAdapter(db),
    items: async () => items,
    now: morning,
    send: async (phone, body) => {
      outbox.push({ phone, body });
      return { ok: true, wa_id: `wamid.out.${++n}` };
    },
    appUrl: "https://example.test/sorted/",
  };
  sharma = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  mehta = (await as(db, anil, "select public.create_household('Mehta ghar', 'Anil') as r"))[0].r.household_id;
  gupta = (await as(db, neha, "select public.create_household('Gupta ghar', 'Neha') as r"))[0].r.household_id;
  sharmaCode = (await as(db, priya, "select house_code from public.households where id = $1", [sharma]))[0].house_code;
  await as(db, rohan, "select public.request_join($1, 'Rohan')", [sharmaCode]);
  await as(db, priya, "select public.approve_member((select id from public.members where username = 'Rohan'))");
  await as(db, priya, "select public.set_cook($1, 'Rekha didi', $2, '10:30', '{}', '{lunch,dinner}')", [sharma, REKHA]);
  await as(db, neha, "select public.set_cook($1, 'Sunita', $2, '08:00', '{}', '{lunch}')", [gupta, SUNITA]);
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"aloo_gobi"},{"dish_id":"roti"}]')`, [sharma, today]);
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"matar_paneer"}]')`, [sharma, tomorrow]);
  await as(db, priya, `select public.add_to_list($1, '[{"name":"Dish soap"}]')`, [sharma]);
  await as(db, neha, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [gupta, today]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

describe("WhatsApp se login", () => {
  it("before she has said Haan, Login gets the consent question, not a link", async () => {
    const r = await cookSays("Login");
    expect(r.join("\n")).toContain("Theek hai ji?");
    expect(tokenIn(r)).toBeNull();
    expect(await cookFacts()).toBeNull();
  });

  it("after Haan, Login is answered with a link to the app that names her homes", async () => {
    await cookSays("Haan");
    const r = await cookSays("login");
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("Sharma ghar");
    expect(r[0]).toContain("https://example.test/sorted/#cook-login=");
    expect(r[0]).not.toContain("{{");
    // No home can read the message that carries the link.
    expect(await as(db, priya, "select body from public.messages where body like '%cook-login%'")).toHaveLength(0);
  });

  it("a wrong link is refused, and five wrong tries lock that phone out for an hour", async () => {
    expect(await login(thief, "not-a-real-link")).toBe("wrong");
    expect(await refused(db, anon, "select public.cook_login('x')")).toMatch(/permission denied/);
    for (let i = 0; i < 4; i++) await login(thief, `guess-${i}`);
    expect(await login(thief, "guess-again")).toBe("too_many_tries");
  });

  it("a new link stops the old one; the link works once, on one phone", async () => {
    const old = tokenIn(await cookSays("Login"));
    const fresh = tokenIn(await cookSays("app"));
    expect(old && fresh && old !== fresh).toBe(true);
    expect(await login(rekhaPhone, old)).toBe("wrong");
    expect(await login(rekhaPhone, fresh)).toBe("ok");
    expect(await login(rekhaPhone, fresh)).toBe("ok"); // her own phone reloading the page
    expect(await login(sunitaPhone, fresh)).toBe("used"); // anyone else with the same link
    expect((await cookFacts())?.homes.map((h) => h.household.name)).toEqual(["Sharma ghar"]);
  });

  it("a link older than 15 minutes is refused", async () => {
    const t = tokenIn(await cookSays("Login", SUNITA)); // Sunita hasn't said Haan yet
    expect(t).toBeNull();
    await cookSays("Haan", SUNITA);
    const token = tokenIn(await cookSays("Login", SUNITA));
    await db.query("update private.cook_logins set expires_at = now() - interval '1 minute' where used_at is null");
    expect(await login(sunitaPhone, token)).toBe("expired");
    expect(await login(sunitaPhone, tokenIn(await cookSays("Login", SUNITA)))).toBe("ok");
    expect((await cookFacts(sunitaPhone))?.homes.map((h) => h.household.name)).toEqual(["Gupta ghar"]);
  });

  it("only the hash of a link is kept, and no app can read the table", async () => {
    expect(await refused(db, rekhaPhone, "select * from private.cook_logins")).toMatch(/permission denied/);
    expect(await refused(db, priya, "select * from private.cook_logins")).toMatch(/permission denied/);
    const rows = (await db.query("select octet_length(token_hash) as len from private.cook_logins")).rows;
    expect(rows.every((r) => r.len === 32)).toBe(true);
  });
});

describe("what the cook can read", () => {
  it("her homes' menus and ingredients, in visit order, with what this home calls her", async () => {
    const f = (await cookFacts())!;
    const h = f.homes[0]!;
    expect(h.cook.name).toBe("Rekha didi");
    expect(h.household).toEqual({ id: sharma, name: "Sharma ghar", eaters: 4 });
    expect(h.schedule.arrives_at).toBe("10:30");
    const lunch = h.meals.find((m) => m.date === today && m.meal === "lunch")!;
    expect(lunch.dishes.map((d) => d.name)).toEqual(["Aloo gobi", "Roti"]);
    expect(lunch.dishes[0]!.name_hi).toBeTruthy();
    expect(lunch.dishes[0]!.ingredients.map((i) => i.item_id)).toContain("potato");
    expect(f.cook.phone_tail).toBe("011");
  });

  it("never the house code, the shopping list, the family's updates or who picked", async () => {
    const f = (await cookFacts())!;
    const text = JSON.stringify(f);
    expect(text).not.toContain(sharmaCode);
    expect(text).not.toContain("Dish soap");
    expect(text).not.toContain("Priya");
    const h = f.homes[0] as unknown as Record<string, unknown>;
    expect(Object.keys(h).sort()).toEqual(["cook", "household", "kind_words", "meals", "pay", "schedule"]);
    expect(Object.keys(h.household as object).sort()).toEqual(["eaters", "id", "name"]);
    // Nothing through the tables or the family's own read either.
    for (const t of ["households", "members", "links", "meals", "meal_dishes", "shopping_items", "home_events", "messages", "home_dishes", "cook_payments", "dish_changes", "dish_feedback", "suggestions", "suggestion_comments", "week_approvals", "meal_notes", "cook_thanks"]) {
      expect(await as(db, rekhaPhone, `select * from public.${t}`), t).toHaveLength(0);
    }
    expect(await refused(db, rekhaPhone, "select public.home_facts($1)", [sharma])).toMatch(/Only people in this home/);
  });

  it("another home's cook, a family member and a stranger see none of it", async () => {
    const sunita = (await cookFacts(sunitaPhone))!;
    expect(JSON.stringify(sunita)).not.toContain("Sharma");
    expect(await cookFacts(priya)).toBeNull();
    expect(await cookFacts(thief)).toBeNull();
    expect(await refused(db, anon, "select public.cook_facts()")).toMatch(/permission denied/);
  });

  it("a home that adds her later shows only its name until she says Haan for it", async () => {
    await as(db, anil, "select public.set_cook($1, 'Rekha', $2, '13:00', '{}', '{lunch}')", [mehta, REKHA]);
    await as(db, anil, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"dal_makhani"}]')`, [mehta, today]);
    const f = (await cookFacts())!;
    expect(f.homes.map((h) => h.household.name)).toEqual(["Sharma ghar"]);
    expect(f.pending).toEqual([{ household_id: mehta, name: "Mehta ghar" }]);
    expect(JSON.stringify(f)).not.toContain("Dal makhani");
    expect(await tap({ type: "started", household_id: mehta })).toEqual({ ok: false, error: "not_your_home" });
  });

  it("her Haan in the app is the same Haan the bot records", async () => {
    expect((await tap({ type: "consent", household_id: mehta })).ok).toBe(true);
    const f = (await cookFacts())!;
    expect(f.homes.map((h) => h.household.name)).toEqual(["Sharma ghar", "Mehta ghar"]);
    expect(f.pending).toEqual([]);
    expect((await homeFacts(anil, mehta)).cook?.consent_at).toBeTruthy();
    expect((await homeFacts(anil, mehta)).cook?.uses_app).toBe(true);
  });
});

describe("her taps run the bot's own steps", () => {
  it("only a signed-in cook can tap, and only for her own homes", async () => {
    expect(await tap({ type: "started", household_id: sharma }, thief)).toEqual({ ok: false, error: "not_cook" });
    expect(await tap({ type: "started", household_id: sharma }, priya)).toEqual({ ok: false, error: "not_cook" });
    expect(await tap({ type: "started", household_id: gupta })).toEqual({ ok: false, error: "not_your_home" });
    expect(await tap({ type: "leave", date: tomorrow, household_ids: [sharma, gupta] })).toEqual({ ok: false, error: "not_your_home" });
    expect(await tap({ nonsense: true } as unknown as CookTap)).toEqual({ ok: false, error: "bad_request" });
  });

  it("the check: what she marks missing goes on the family's list, and the day counts as checked", async () => {
    const meal = (await cookFacts())!.homes[0]!.meals.find((m) => m.date === tomorrow)!;
    const picked = { [meal.id]: meal.picked_at };
    expect(await tap({ type: "check", household_id: sharma, date: tomorrow, picked, missing: [{ item_id: "not_an_item", status: "out" }] })).toEqual({ ok: false, error: "bad_request" });
    const r = await tap({ type: "check", household_id: sharma, date: tomorrow, picked, missing: [{ item_id: "paneer", status: "out" }, { item_id: "tomato", status: "low" }] });
    expect(r).toMatchObject({ ok: true });
    const f = await homeFacts(priya, sharma);
    const paneer = f.list.find((x) => x.item_id === "paneer")!;
    expect(paneer).toMatchObject({ source: "cook", added_by: "Rekha didi", for_date: tomorrow, status: "out" });
    expect(f.list.find((x) => x.item_id === "tomato")?.status).toBe("low");
    expect(f.meals.find((m) => m.date === tomorrow)?.checked_by).toBe("cook");
    expect(f.events[0]!.title).toMatch(/Rekha didi checked .*'s food/);
    // She sees only what is on the list for that meal.
    const mine = (await cookFacts())!.homes[0]!.meals.find((m) => m.date === tomorrow)!;
    expect(mine.supplies.map((s) => [s.name, s.status, s.bought])).toEqual([["Paneer", "out", false], ["Tomato", "low", false]]);
  });

  it("a menu the family changed while she was looking is not marked checked", async () => {
    const before = (await cookFacts())!.homes[0]!.meals.find((m) => m.date === tomorrow)!;
    await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [sharma, tomorrow]);
    const r = await tap({ type: "check", household_id: sharma, date: tomorrow, picked: { [before.id]: before.picked_at }, missing: [] });
    expect(r).toEqual({ ok: false, error: "menu_changed" });
    const after = (await cookFacts())!.homes[0]!.meals.find((m) => m.date === tomorrow)!;
    expect((await tap({ type: "check", household_id: sharma, date: tomorrow, picked: { [after.id]: after.picked_at }, missing: [] })).ok).toBe(true);
    expect((await homeFacts(priya, sharma)).events[0]!.body).toBe("Everything is at home.");
  });

  it("each dish is confirmed by name: Theek hai is kept on the dish, Samajh nahi aaya tells the family", async () => {
    const lunch = async () => (await cookFacts())!.homes.find((h) => h.household.id === sharma)!.meals.find((m) => m.date === today && m.meal === "lunch")!;
    expect((await lunch()).dishes[0]!.confirmed_at ?? null).toBeNull();
    expect(await tap({ type: "dish", household_id: sharma, date: today, meal: "lunch", position: 0, name: "Aloo gobi", ok: true })).toEqual({ ok: true, said: [] });
    expect((await lunch()).dishes[0]!.confirmed_at).toBeTruthy();
    expect((await homeFacts(priya, sharma)).meals.find((m) => m.date === today && m.meal === "lunch")!.dishes[0]!.confirmed_at).toBeTruthy();
    expect((await tap({ type: "dish", household_id: sharma, date: today, meal: "lunch", position: 1, name: "Roti", ok: false })).ok).toBe(true);
    expect((await lunch()).dishes[1]!.confirmed_at ?? null).toBeNull();
    expect((await homeFacts(priya, sharma)).events[0]).toMatchObject({ kind: "cook_unsure", title: expect.stringMatching(/^Rekha didi wasn't sure about /) });
    // The family changed that dish while her screen was open: her yes was for the old one, so it isn't saved.
    expect(await tap({ type: "dish", household_id: sharma, date: today, meal: "lunch", position: 1, name: "Chole", ok: true })).toEqual({ ok: false, error: "menu_changed" });
    // A dish that isn't there, another cook's home, a day long gone: nothing is saved.
    expect(await tap({ type: "dish", household_id: sharma, date: today, meal: "lunch", position: 9, name: "Aloo gobi", ok: true })).toEqual({ ok: false, error: "menu_changed" });
    expect(await tap({ type: "dish", household_id: gupta, date: today, meal: "lunch", position: 0, name: "Aloo gobi", ok: true })).toEqual({ ok: false, error: "not_your_home" });
    expect(await tap({ type: "dish", household_id: sharma, date: addDays(today, -2), meal: "lunch", position: 0, name: "Aloo gobi", ok: true })).toEqual({ ok: false, error: "bad_date" });
  });

  it("Shuru locks the meal for the family", async () => {
    expect((await tap({ type: "started", household_id: sharma, meal: "lunch" })).ok).toBe(true);
    const f = await homeFacts(priya, sharma);
    expect(f.meals.find((m) => m.date === today && m.meal === "lunch")?.started_at).toBeTruthy();
    expect(f.events[0]!.title).toBe("Rekha didi started cooking");
    expect(await refused(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [sharma, today])).toMatch(/already started cooking/);
  });

  it("Kuch khatam goes on the list as needed now", async () => {
    expect(await tap({ type: "ran_out", household_id: sharma, missing: [] })).toEqual({ ok: false, error: "nothing_to_report" });
    expect((await tap({ type: "ran_out", household_id: sharma, missing: [{ item_id: "curd", status: "out" }] })).ok).toBe(true);
    const f = await homeFacts(priya, sharma);
    expect(f.list.find((x) => x.item_id === "curd")?.source).toBe("cook");
    expect(f.events[0]!.title).toBe("Rekha didi added to your shopping list");
  });

  it("Ban gaya closes the meal, with how much she made", async () => {
    const r = await tap({ type: "cooked", household_id: sharma, meal: "lunch", made: [{ meal: "lunch", position: 0, made: "less" }, { meal: "lunch", position: 1, made: "same" }] });
    expect(r).toMatchObject({ ok: true });
    const f = await homeFacts(priya, sharma);
    const lunch = f.meals.find((m) => m.date === today && m.meal === "lunch")!;
    expect(lunch.cooked_at).toBeTruthy();
    expect(lunch.dishes.map((d) => d.made)).toEqual(["less", "same"]);
    expect(f.events[0]).toMatchObject({ title: "Rekha didi is done cooking", body: "Lunch cooked. Less than usual: aloo gobi." });
  });

  it("Kuch aur banaya swaps today's cooked meal with the later one she picks, and tells the family", async () => {
    const before = await homeFacts(priya, sharma);
    const lunch = before.meals.find((m) => m.date === today && m.meal === "lunch")!;
    const later = before.meals.find((m) => m.date > today && m.dishes.length && !m.cooked_at)!;
    expect(await tap({ type: "swap", household_id: sharma, meal: "dinner", other_id: later.id! })).toEqual({ ok: false, error: "menu_changed" }); // dinner isn't cooked
    expect(await tap({ type: "swap", household_id: sharma, meal: "lunch", other_id: lunch.id! })).toEqual({ ok: false, error: "menu_changed" }); // not a later meal
    expect((await tap({ type: "swap", household_id: sharma, meal: "lunch", other_id: later.id! })).ok).toBe(true);
    const f = await homeFacts(priya, sharma);
    expect(f.meals.find((m) => m.date === today && m.meal === "lunch")!.dishes.map((d) => d.name)).toEqual(later.dishes.map((d) => d.name));
    expect(f.meals.find((m) => m.date === later.date && m.meal === later.meal)!.dishes.map((d) => d.name)).toEqual(lunch.dishes.map((d) => d.name));
    expect(f.events[0]!.kind).toBe("meals_swapped");
    // Tapping the original puts both back.
    const orig = f.meals.find((m) => m.date === later.date && m.meal === later.meal)!;
    expect((await tap({ type: "swap", household_id: sharma, meal: "lunch", other_id: orig.id! })).ok).toBe(true);
    expect((await homeFacts(priya, sharma)).meals.find((m) => m.date === today && m.meal === "lunch")!.dishes.map((d) => d.name)).toEqual(lunch.dishes.map((d) => d.name));
  });

  it("chhutti tells each home she picked, and says it came from the app", async () => {
    expect(await tap({ type: "leave", date: addDays(today, -1), household_ids: [sharma] })).toEqual({ ok: false, error: "bad_date" });
    expect((await tap({ type: "leave", date: tomorrow, household_ids: [sharma] })).ok).toBe(true);
    const f = await homeFacts(priya, sharma);
    expect(f.schedule?.leave_dates).toEqual([tomorrow]);
    expect(f.events[0]!.body).toContain("They said so in the app.");
    expect((await homeFacts(anil, mehta)).schedule?.leave_dates).toEqual([]);
  });

  it("the app's taps never queue a WhatsApp message to her", async () => {
    const queued = (await db.query("select count(*)::int as n from public.messages where direction = 'out' and status in ('queued', 'failed')")).rows[0].n;
    expect(queued).toBe(0);
  });
});

describe("Hisaab: her pay, home by home", () => {
  it("only the admin sets what the home pays her", async () => {
    expect(await refused(db, rohan, "select public.set_cook_pay($1, 6000)", [sharma])).toMatch(/Only the home's admin/);
    expect(await refused(db, anil, "select public.set_cook_pay($1, 1)", [sharma])).toMatch(/Only the home's admin/);
    await as(db, priya, "select public.set_cook_pay($1, 6000)", [sharma]);
    await as(db, anil, "select public.set_cook_pay($1, 4500)", [mehta]);
    const f = (await cookFacts())!;
    expect(f.homes.map((h) => h.pay.monthly_inr)).toEqual([6000, 4500]);
    const thisMonth = f.homes[0]!.pay.months[0]!;
    expect(thisMonth).toMatchObject({ month, days_worked: 1, amount_inr: 6000, paid_at: null, received_at: null });
  });

  it("the family marks it paid, she confirms it, and both sides see the same record", async () => {
    expect(await refused(db, anil, "select public.mark_cook_paid($1, $2, 'upi')", [sharma, month])).toMatch(/Only people in this home/);
    expect(await refused(db, priya, "select public.mark_cook_paid($1, $2, 'cheque')", [sharma, month])).toMatch(/UPI or cash/);
    await as(db, rohan, "select public.mark_cook_paid($1, $2, 'cash')", [sharma, month]);
    expect((await cookFacts())!.homes[0]!.pay.months[0]).toMatchObject({ method: "cash", amount_inr: 6000, received_at: null });
    await as(db, rekhaPhone, "select public.cook_pay_received($1, $2)", [sharma, month]);
    const mine = (await homeFacts(priya, sharma)).pay!;
    expect(mine.months[0]!.received_at).toBeTruthy();
    expect(mine.months[0]!.paid_at).toBeTruthy();
    // Once she has confirmed, the family can't quietly undo it.
    await as(db, priya, "select public.unmark_cook_paid($1, $2)", [sharma, month]);
    expect((await homeFacts(priya, sharma)).pay!.months[0]!.paid_at).toBeTruthy();
  });

  it("she can tick Mil gaya for cash the family forgot to mark, and take it back", async () => {
    await as(db, rekhaPhone, "select public.cook_pay_received($1, $2)", [mehta, month]);
    expect((await homeFacts(anil, mehta)).pay!.months[0]).toMatchObject({ amount_inr: 4500, paid_at: null });
    expect((await homeFacts(anil, mehta)).pay!.months[0]!.received_at).toBeTruthy();
    await as(db, rekhaPhone, "select public.cook_pay_received($1, $2, false)", [mehta, month]);
    expect((await homeFacts(anil, mehta)).pay!.months[0]!.received_at).toBeNull();
  });

  it("one home never sees what another home pays her", async () => {
    expect(await as(db, anil, "select * from public.cook_payments")).toHaveLength(0);
    expect(await as(db, priya, "select amount_inr from public.cook_payments")).toEqual([{ amount_inr: 6000 }]);
    expect(await as(db, neha, "select * from public.cook_payments")).toHaveLength(0);
    expect(JSON.stringify(await homeFacts(anil, mehta))).not.toContain("6000");
    expect(await as(db, anil, "select monthly_pay_inr from public.links")).toEqual([{ monthly_pay_inr: 4500 }]);
    // The apps cannot write the record directly, and another cook cannot confirm it.
    await refused(db, priya, "insert into public.cook_payments (household_id, cook_id, month, amount_inr, paid_at) select household_id, cook_id, '2020-01-01', 1, now() from public.links limit 1");
    await refused(db, rekhaPhone, "update public.cook_payments set amount_inr = 99999");
    await refused(db, priya, "update public.cook_payments set amount_inr = 1, received_at = null");
    expect((await db.query("select amount_inr, received_at is not null as got from public.cook_payments where household_id = $1", [sharma])).rows).toEqual([{ amount_inr: 6000, got: true }]);
    expect(await refused(db, sunitaPhone, "select public.cook_pay_received($1, $2)", [sharma, month])).toMatch(/juda nahi/);
    expect(await refused(db, priya, "select public.cook_pay_received($1, $2)", [sharma, month])).toMatch(/juda nahi/);
  });
});

describe("her settings", () => {
  it("language, read aloud and her UPI ID follow her", async () => {
    await as(db, rekhaPhone, "select public.cook_save_settings('kn', true, null)");
    await as(db, rekhaPhone, "select public.cook_save_settings(null, null, ' Rekha@OkAxis ')");
    expect((await cookFacts())!.cook).toMatchObject({ language: "kn", read_aloud: true, upi_id: "rekha@okaxis" });
    expect(await refused(db, rekhaPhone, "select public.cook_save_settings(null, null, 'not a upi id')")).toMatch(/naam@bank/);
    expect(await refused(db, rekhaPhone, "select public.cook_save_settings('fr', null, null)")).toMatch(/check/);
    expect(await refused(db, priya, "select public.cook_save_settings('en', null, null)")).toMatch(/login/);
  });

  it("only her own homes see her UPI ID, and no family can read her settings row", async () => {
    expect((await homeFacts(priya, sharma)).pay!.upi_id).toBe("rekha@okaxis");
    expect(JSON.stringify(await homeFacts(neha, gupta))).not.toContain("okaxis");
    expect(await refused(db, priya, "select upi_id, language, auth_user_ids from public.cooks")).toMatch(/permission denied/);
  });

  it("signing out unties the phone", async () => {
    await as(db, rekhaPhone, "select public.cook_sign_out()");
    expect(await cookFacts()).toBeNull();
    expect(await tap({ type: "started", household_id: sharma })).toEqual({ ok: false, error: "not_cook" });
  });
});
