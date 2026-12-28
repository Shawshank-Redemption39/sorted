// The cook comes on a day that is off every week: the home says so, the day counts as a cooking day, and
// the cook who asks is told that day's food, on WhatsApp and in the cook's app.
import { afterAll, beforeAll, expect, it } from "vitest";
import pg from "pg";
import { as, freshDatabase, newPhone, refused, rpcAdapter } from "./helpers.ts";
import { processQueue, saveWebhook, type BotDeps } from "../../supabase/functions/_shared/bot.ts";
import { addDays, atIst, isCookDay, ist } from "../../packages/engines/src/days/days.ts";
import type { HomeFacts } from "../../packages/shared/src/index.ts";

let db: pg.Client;
const priya = newPhone();
const stranger = newPhone();
const COOK = "+919800000078";
const today = ist(new Date()).date;
const weekday = ist(new Date()).weekday;
const nextWeek = addDays(today, 7);
let home: string;
let n = 0;
const outbox: string[] = [];
let deps: BotDeps;

const says = async (text: string) => {
  const before = outbox.length;
  await saveWebhook(deps, { entry: [{ changes: [{ value: { contacts: [], messages: [{ from: COOK.slice(1), id: `wamid.extra.${++n}`, timestamp: "1", type: "text", text: { body: text } }] } }] }] });
  await processQueue(deps);
  return outbox.slice(before).join("\n");
};
const facts = async () => (await as(db, priya, "select public.home_facts($1) as f", [home]))[0].f as HomeFacts;
const leave = (date: string, on: boolean, who = priya) => as(db, who, "select public.set_cook_leave($1, $2, $3)", [home, date, on]);

beforeAll(async () => {
  db = await freshDatabase("sorted_extra_day");
  deps = {
    rpc: rpcAdapter(db),
    items: async () => (await db.query("select id, name, names from public.items")).rows,
    now: () => atIst(today, "10:40"),
    send: async (_phone: string, body: string) => {
      outbox.push(body);
      return { ok: true, wa_id: `wamid.extra.out.${outbox.length}` };
    },
  } as unknown as BotDeps;
  home = (await as(db, priya, "select public.create_household('Sharma ghar', 'Priya') as r"))[0].r.household_id;
  // Off every week on the weekday it is today.
  await as(db, priya, "select public.set_cook($1, 'Rekha', $2, '10:30', $3, '{lunch,dinner}')", [home, COOK, `{${weekday}}`]);
  await db.query("update public.links set consent_at = now() where household_id = $1", [home]);
}, 60_000);

afterAll(async () => {
  await db?.end();
});

it("the home says the cook is coming on some of the weekly days off", async () => {
  expect((await facts()).schedule!.extra_dates).toEqual([]);
  expect(isCookDay(today, (await facts()).schedule!)).toBe(false);
  await leave(today, false);
  await leave(nextWeek, false);
  const s = (await facts()).schedule!;
  expect(s.extra_dates).toEqual([today, nextWeek]);
  expect(s.leave_dates).toEqual([]);
  expect([today, nextWeek, addDays(today, 14)].map((d) => isCookDay(d, s))).toEqual([true, true, false]);
});

it("the cook is told that day's food", async () => {
  await as(db, priya, "select public.plan_meal($1, $2, 'lunch', $3)", [home, today, JSON.stringify([{ dish_id: "rajma" }])]);
  expect(await says("aaj kya banana hai")).toMatch(/Rajma/);
});

it("undone, it is the usual day off again, and not a day of leave", async () => {
  await leave(nextWeek, true);
  const s = (await facts()).schedule!;
  expect(s.extra_dates).toEqual([today]);
  expect(s.leave_dates).toEqual([]);
});

it("the cook's own day off wins, and the home can take it back", async () => {
  await db.query("select public.bot_leave((select cook_id from public.links where household_id = $1), array[$1]::uuid[], $2)", [home, today]);
  expect(isCookDay(today, (await facts()).schedule!)).toBe(false);
  await leave(today, false);
  expect(isCookDay(today, (await facts()).schedule!)).toBe(true);
});

it("a usual day is marked off and back as before", async () => {
  const other = addDays(today, 1);
  await leave(other, true);
  expect((await facts()).schedule!.leave_dates).toEqual([other]);
  await leave(other, false);
  expect((await facts()).schedule).toMatchObject({ leave_dates: [], extra_dates: [today] });
});

it("the cook's app has the date too", async () => {
  const cook = newPhone();
  await db.query("update public.cooks set auth_user_ids = array[$2]::uuid[] where phone = $1", [COOK, (cook as { uid: string }).uid]);
  const f = (await as(db, cook, "select public.cook_facts() as f"))[0].f;
  expect(f.homes[0].schedule.extra_dates).toEqual([today]);
});

it("another home can't change it", async () => {
  await as(db, stranger, "select public.create_household('Mehta ghar', 'Anu')");
  await refused(db, stranger, "select public.set_cook_leave($1, $2, true)", [home, today]);
  expect((await facts()).schedule!.extra_dates).toEqual([today]);
});
