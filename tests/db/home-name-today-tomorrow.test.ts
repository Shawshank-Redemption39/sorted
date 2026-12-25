// The person's own test: a number already on the bot for one home is added to a brand new home, food is
// picked for today and tomorrow, and the new home's name on WhatsApp gives both days, every time.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { as, freshDatabase, newPhone, rpcAdapter } from "./helpers.ts";
import { processQueue, saveWebhook, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { addDays, atIst, ist } from "../../packages/engines/src/days/days.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
let deps: BotDeps;
const me = newPhone();
const PHONE = "+919800000042";
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);
let clock = atIst(today, "11:00");
let old: string;
let fresh: string;
let n = 0;
const outbox: { body: string; buttons: string[] | null }[] = [];

async function send(text: string): Promise<string> {
  const before = outbox.length;
  await saveWebhook(deps, { entry: [{ changes: [{ value: { messages: [{ from: PHONE.slice(1), id: `wamid.name.${++n}`, timestamp: "1", type: "text", text: { body: text } }] } }] }] });
  await processQueue(deps);
  return outbox.slice(before).map((o) => o.body).join("\n---\n");
}
const makeHome = async (name: string) => (await as(db, me, "select public.create_household($1, 'Asha') as r", [name]))[0].r.household_id as string;
const cook = (id: string) => as(db, me, "select public.set_cook($1, 'Rekha', $2, '10:30', '{}', '{breakfast,lunch,dinner}')", [id, PHONE]);
const pick = (id: string, date: string, meal: string, ...dishes: string[]) => as(db, me, "select public.plan_meal($1, $2, $3, $4)", [id, date, meal, JSON.stringify(dishes.map((dish_id) => ({ dish_id })))]);
const facts = async (id: string) => (await as(db, me, "select public.home_facts($1) as f", [id]))[0].f as HomeFacts;

beforeAll(async () => {
  db = await freshDatabase("sorted_home_name");
  const items = (await db.query("select id, name, names from public.items")).rows;
  deps = {
    rpc: rpcAdapter(db),
    items: async () => items,
    now: () => clock,
    send: async (_phone, body, buttons) => {
      outbox.push({ body, buttons });
      return { ok: true, wa_id: `wamid.name.out.${++n}` };
    },
  };
  old = await makeHome("3397");
  await cook(old);
  await pick(old, today, "lunch", "chole");
  await send("hi");
  await send("Haan ji");
  fresh = await makeHome("Test 25");
  await cook(fresh);
  await pick(fresh, today, "breakfast", "kanda_poha");
  await pick(fresh, today, "lunch", "aloo_gobi", "roti");
  await pick(fresh, today, "dinner", "rajma");
  await pick(fresh, tomorrow, "lunch", "matar_paneer");
  await pick(fresh, tomorrow, "dinner", "dal_tadka");
}, 60_000);

afterAll(async () => {
  await db?.end();
});

/** Every meal of both days is named, and nothing of the other home. */
function wholePlan(reply: string) {
  for (const x of ["oha", "Aloo gobi", "Rajma", "Matar paneer", "Dal tadka"]) expect(reply).toContain(x);
  for (const x of ["Aaj breakfast", "Aaj lunch", "Aaj dinner", "Kal breakfast", "Kal lunch", "Kal dinner"]) expect(reply).toContain(x);
  expect(reply).not.toContain("Chole");
}

describe("a new home's name on WhatsApp", () => {
  it("the first time it asks for a Haan for this home, then gives today and tomorrow", async () => {
    const ask = await send("Test 25");
    expect(ask).toContain("*Test 25* ne bhi aapko Sorted par joda hai");
    wholePlan(await send("Haan ji"));
  });

  it("sent again without answering, both days are still there", async () => {
    wholePlan(await send("Test 25"));
    wholePlan(await send("test 25"));
  });

  it("in the evening it asks if today's food was cooked, and a yes is saved for the family", async () => {
    clock = atIst(today, "22:00");
    const r = await send("Test 25");
    wholePlan(r);
    expect(r).toContain("Aaj ka breakfast ban gaya?");
    expect(await send("Ban gaya")).toContain("Aaj ka lunch ban gaya?");
    expect(await send("Ban gaya")).toContain("Aaj ka dinner ban gaya?");
    expect(await send("Ban gaya")).toContain("Kal ka sab saamaan ghar mein hai?");
    const f = await facts(fresh);
    expect(f.meals.filter((m) => m.date === today).every((m) => m.cooked_at)).toBe(true);
    expect((await facts(old)).meals.every((m) => !m.cooked_at)).toBe(true);
  });

  it("with today done, it says what today's food was and what tomorrow's is", async () => {
    const r = await send("Test 25");
    wholePlan(r);
    expect(r).toContain("*Aaj lunch* ban gaya hai: Aloo gobi aur Roti.");
    expect(await send("Haan ji")).toContain("bahut accha");
    // Tomorrow is checked now: still named the next time.
    wholePlan(await send("Test 25"));
  });

  it("the other home's name gives only that home", async () => {
    const r = await send("3397");
    expect(r).toContain("Chole");
    expect(r).not.toContain("Rajma");
  });
});
