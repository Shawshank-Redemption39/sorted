// Sets up homes for clicking through the cook's side on the local stack (pnpm dev:stack):
//   npx tsx tests/e2e/cook-seed.ts <number>          two homes that share one cook, with menus and the pay
//   npx tsx tests/e2e/cook-seed.ts <number> another  a third home adds the number (it waits for the Haan)
import pg from "pg";
import { as, newPhone } from "../db/helpers.ts";
import { addDays, ist, weekdayOf } from "../../packages/engines/src/days/days.ts";

const COOK = process.argv[2] ?? "+919800000011";
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: process.env.SORTED_DB ?? "sorted_dev" });
await db.connect();
const today = ist(new Date()).date;
const tomorrow = addDays(today, 1);
// The weekly day off is never today or tomorrow, so this works whichever day it runs.
const OFF = `{${weekdayOf(addDays(today, 3))}}`;
const home = async (name: string, admin: string) => {
  const who = newPhone();
  return { who, id: (await as(db, who, "select public.create_household($1, $2) as r", [name, admin]))[0].r.household_id as string };
};
const plan = (h: { who: ReturnType<typeof newPhone>; id: string }, date: string, meal: string, dishes: string[]) =>
  as(db, h.who, "select public.plan_meal($1, $2, $3, $4)", [h.id, date, meal, JSON.stringify(dishes.map((dish_id) => ({ dish_id })))]);

if (process.argv[3] === "another") {
  const gupta = await home("Gupta ghar", "Neha");
  await as(db, gupta.who, "select public.set_cook($1, 'Rekha ji', $2, '17:00', $3, '{dinner}')", [gupta.id, COOK, OFF]);
  await plan(gupta, today, "dinner", ["chole", "roti"]);
} else {
  const sharma = await home("Sharma ghar", "Priya");
  const mehta = await home("Mehta ghar", "Anil");
  await as(db, sharma.who, "select public.set_cook($1, 'Rekha', $2, '10:30', $3, '{lunch,dinner}')", [sharma.id, COOK, OFF]);
  await as(db, mehta.who, "select public.set_cook($1, 'Rekha didi', $2, '13:00', $3, '{lunch}')", [mehta.id, COOK, OFF]);
  await plan(sharma, today, "lunch", ["aloo_gobi", "dal_tadka", "roti"]);
  await plan(sharma, today, "dinner", ["rajma", "jeera_rice"]);
  await plan(mehta, today, "lunch", ["dal_makhani", "jeera_rice"]);
  await plan(sharma, tomorrow, "lunch", ["matar_paneer", "roti"]);
  await as(db, sharma.who, "select public.set_cook_pay($1, 6000)", [sharma.id]);
  await as(db, mehta.who, "select public.set_cook_pay($1, 4500)", [mehta.id]);
  await as(db, mehta.who, "select public.mark_cook_paid($1, $2, 'upi')", [mehta.id, `${today.slice(0, 7)}-01`]);
}
await db.end();
