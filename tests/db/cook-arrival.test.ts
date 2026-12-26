// "Have you reached the home?" on a real database: it goes out once, only to a cook who said Haan and
// wrote in the last 24 hours, and stays quiet otherwise. The quiet cases about food and days off are also
// tested one by one in packages/engines/src/conversation/cook.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { anon, as, freshDatabase, newPhone, refused, rpcAdapter, service } from "./helpers.ts";
import { processQueue, saveWebhook, sweep, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { addDays, atIst, ist } from "../../packages/engines/src/days/days.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone();
const COOK = "+919800000071";
const today = ist(new Date()).date;
let home: string;
let clock = atIst(today, "10:50");
let n = 0;
const outbox: { phone: string; body: string; buttons: string[] | null }[] = [];
let deps: BotDeps;

const sent = async (run: () => Promise<unknown>) => {
  const before = outbox.length;
  await run();
  return outbox.slice(before).map((o) => o.body);
};
const says = (text: string) =>
  sent(async () => {
    await saveWebhook(deps, { entry: [{ changes: [{ value: { contacts: [], messages: [{ from: COOK.slice(1), id: `wamid.arr.${++n}`, timestamp: "1", type: "text", text: { body: text } }] } }] }] });
    await processQueue(deps);
  });
const facts = async () => (await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
/** The cook's last message was this long before the ask, and nothing was asked yet. */
const lastWrote = async (hours: number) => {
  await db.query("update public.messages set created_at = $1", [new Date(clock.getTime() - hours * 3600_000)]);
  await db.query("update public.cooks set open_question = null, last_household_id = null, last_household_at = null");
  await db.query("update public.meals set with_cook_at = null, menu_sent_at = null, check_sent_at = null");
  await db.query("delete from private.bot_asks");
};

beforeAll(async () => {
  db = await freshDatabase("sorted_arrival");
  deps = {
    rpc: rpcAdapter(db),
    items: async () => (await db.query("select id, name, names from public.items")).rows,
    now: () => clock,
    send: async (phone, body, buttons) => (outbox.push({ phone, body, buttons }), { ok: true, wa_id: `wamid.arr.out.${++n}` }),
  };
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '10:30', '{}', '{lunch,dinner}')", [home, COOK]);
  // The day's food is put in directly, so the test gives the same result whatever the hour it runs.
  await as(db, priya, `select public.plan_meal($1, $2, 'lunch', '[{"dish_id":"rajma"}]')`, [home, addDays(today, 1)]);
  await db.query("update public.meals set date = $2 where household_id = $1", [home, today]);
});
afterAll(() => db?.end());
beforeEach(async () => {
  clock = atIst(today, "10:50");
});

describe("have you reached the home?", () => {
  it("a cook who has never written, or never said Haan, is not messaged", async () => {
    expect(await sent(() => sweep(deps))).toEqual([]);
    await says("hello");
    await db.query("update public.messages set created_at = $1", [new Date(clock.getTime() - 20 * 3600_000)]);
    expect(await sent(() => sweep(deps))).toEqual([]);
    expect((await says("Haan ji"))[0]).toContain("Sharma");
  });

  it("goes out once, even with two workers in the same minute", async () => {
    await lastWrote(20);
    const out = await sent(async () => {
      await Promise.all([sweep(deps), sweep(deps)]);
      clock = atIst(today, "10:51");
      await sweep(deps);
    });
    expect(out).toEqual(["*Sharma ghar*: kya aap ghar par hain?"]);
    expect(outbox.at(-1)!.buttons).toEqual(["Haan ji", "Aaj nahi"]);
  });

  it("Haan ji gets the day's food", async () => {
    expect((await says("Haan ji"))[0]).toContain("Rajma");
  });

  it("is not sent after 24 hours, when WhatsApp needs approved wording", async () => {
    await lastWrote(24.5);
    expect(await sent(() => sweep(deps))).toEqual([]);
  });

  it("is not sent too early, too late, when the cook wrote today, or on a day off", async () => {
    await lastWrote(20);
    for (const t of ["10:40", "11:20"]) {
      clock = atIst(today, t);
      expect(await sent(() => sweep(deps)), t).toEqual([]);
    }
    clock = atIst(today, "10:50");
    await lastWrote(0.5);
    expect(await sent(() => sweep(deps))).toEqual([]);
    await lastWrote(20);
    await db.query("update public.links set days_off = '{mon,tue,wed,thu,fri,sat,sun}' where household_id = $1", [home]);
    expect(await sent(() => sweep(deps))).toEqual([]);
    await db.query("update public.links set days_off = '{}' where household_id = $1", [home]);
  });

  it("is not sent while a message from the cook is waiting or being read", async () => {
    for (const status of ["queued", "processing"]) {
      await lastWrote(20);
      await db.query("insert into public.messages (phone, direction, type, body, status, created_at) values ($1, 'in', 'text', 'Sharma', $2, $3)", [COOK, status, clock]);
      expect(await sent(() => sweep(deps)), status).toEqual([]);
      await db.query("delete from public.messages where body = 'Sharma' and direction = 'in'");
    }
  });

  it("when asking fails, the rest of the sweep still runs", async () => {
    await lastWrote(20);
    const broken: BotDeps = { ...deps, rpc: ((fn: string, args: Record<string, unknown>) => (fn === "bot_arrivals_to_ask" ? Promise.reject(new Error("down")) : deps.rpc(fn, args))) as BotDeps["rpc"] };
    await expect(sweep(broken)).resolves.toBe(0);
  });

  it("two workers in the same moment never take the same message", async () => {
    const two = [0, 1].map(() => new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_arrival" }));
    await Promise.all(two.map((c) => c.connect()));
    try {
      for (const [direction, fn] of [["in", "bot_take_incoming"], ["out", "bot_take_outgoing"]] as const) {
        for (let i = 0; i < 25; i++) {
          await db.query("insert into public.messages (phone, direction, type, body, status) values ('+919800000099', $1, 'text', 'x', 'queued')", [direction]);
          const got = await Promise.all(two.map((c) => c.query(`select * from public.${fn}(5)`)));
          expect(got.reduce((n, r) => n + r.rowCount!, 0), `${fn} ${i}`).toBe(1);
          await db.query("delete from public.messages where phone = '+919800000099'");
        }
      }
    } finally {
      await Promise.all(two.map((c) => c.end()));
    }
  });

  it("STOP: the bot answers, and never writes first again", async () => {
    await lastWrote(20);
    expect(await sent(() => sweep(deps))).toHaveLength(1);
    expect((await says("mujhe message mat bhejo"))[0]).toContain("pehle se message nahi aayega");
    await lastWrote(20);
    expect(await sent(() => sweep(deps))).toEqual([]);
    expect((await as(db, service, "select public.bot_claim_ask($1, 'y') as c", [home]))[0].c).toBe(false);
    const toSweep = async () => (await as(db, service, "select * from public.bot_homes_to_sweep()")).length;
    await db.query("insert into public.messages (phone, household_id, direction, type, body, status, created_at) values ($1, $2, 'in', 'text', 'just now', 'done', now())", [COOK, home]);
    expect(await toSweep()).toBe(0);
    expect(await says("start")).toEqual(["*Sharma ghar*: theek hai ji."]);
    expect((await db.query("select started_at from public.meals where started_at is not null")).rowCount).toBe(0);
    expect(await toSweep()).toBe(1);
    await db.query("delete from public.messages where body = 'just now'");
  });

  it("Aaj nahi marks the day off and tells the family", async () => {
    await lastWrote(20);
    expect(await sent(() => sweep(deps))).toHaveLength(1);
    expect(await says("Aaj nahi")).toEqual(["*Sharma ghar*: theek hai ji, ghar walon ko bata diya."]);
    const f = await facts();
    expect(f.schedule!.leave_dates).toEqual([today]);
    expect(f.events[0]!.title).toBe("Rekha isn't coming today");
  });

  it("nobody but the server can see or use what was asked", async () => {
    for (const who of [priya, anon]) {
      expect(await refused(db, who, "select * from private.bot_asks")).toMatch(/permission denied/);
      expect(await refused(db, who, "select public.bot_claim_ask($1, 'x')", [home])).toMatch(/permission denied/);
      expect(await refused(db, who, "select * from public.bot_arrivals_to_ask()")).toMatch(/permission denied/);
      expect(await refused(db, who, "select public.bot_no_asking(gen_random_uuid())")).toMatch(/permission denied/);
      expect(await refused(db, who, "select public.bot_asking_ok(gen_random_uuid())")).toMatch(/permission denied/);
    }
    expect((await as(db, service, "select public.bot_claim_ask($1, 'x') as c", [home]))[0].c).toBe(true);
    expect((await as(db, service, "select public.bot_claim_ask($1, 'x') as c", [home]))[0].c).toBe(false);
  });
});
