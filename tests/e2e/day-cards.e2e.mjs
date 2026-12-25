// Today's day cards: each day says who approved it or that it needs an Approve; an item in the
// Zepto cart says so instead of "is needed", and comes off once paid; after mealtime the home is
// asked "Was it cooked?", and the answer shows with who said it and when. Saves a screenshot of
// each. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/day-cards/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/day-cards";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" };
const errors = [];
let n = 0;
const shot = async (page, name, full = true) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
};
const ok = (cond, what) => {
  if (!cond) throw new Error(`Not as expected: ${what}`);
  console.log(`ok: ${what}`);
};

// Priya sets up the Sharma home (the story is skipped here).
const priya = await (await browser.newContext(phone)).newPage();
priya.on("pageerror", (e) => errors.push(e.message));
const btn = (p, name) => p.getByRole("button", { name, exact: false }).first();
await priya.goto(APP);
await btn(priya, "Skip").click();
await priya.getByText("Set up my home").click();
await priya.locator("#home").fill("Sharma ghar");
await priya.locator("#name").fill("Priya");
await btn(priya, "Continue").click();
await priya.getByText("Who eats at home?").waitFor();
await btn(priya, "Next").click();
await priya.getByText("How does your home eat?").waitFor();
await btn(priya, "Next").click();
const tiles = priya.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await btn(priya, "Next").click();
await priya.locator("#cname").fill("Rekha");
await priya.locator("#cphone").fill("98000 00001");
await priya.locator("#carr").fill("10:30");
await priya.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
for (const m of ["Lunch", "Dinner"]) await priya.getByRole("button", { name: m, exact: true }).click();
await btn(priya, "Next").click();
await btn(priya, "Yes, that's right").click();
await priya.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await priya.getByText("You're set.").waitFor();
await priya.waitForTimeout(1500); // Sorted fills in its suggestions
await priya.locator(".dock .btn").click(); // "Plan Tue and Wed" opens Today
// First-day prompts ("Who else is in your home?", "Connect Zepto"): later.
for (let k = 0; k < 4; k++) await priya.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

const home = (await db.query("select id from public.households where name = 'Sharma ghar' order by created_at desc limit 1")).rows[0].id;
const me = (await db.query("select id from public.members where household_id = $1 and username = 'Priya'", [home])).rows[0].id;
const dishes = (await db.query("select id from public.dishes order by id limit 4")).rows.map((r) => r.id);
const today = (await db.query("select private.today_ist()::text as d")).rows[0].d;
const tomorrow = (await db.query("select (private.today_ist() + 1)::text as d")).rows[0].d;
// Today: lunch and dinner planned and approved; the cook said lunch was done at 1:40 PM, dinner started.
for (const [meal, dish] of [["lunch", dishes[0]], ["dinner", dishes[1]]]) {
  const id = (await db.query(`insert into public.meals (household_id, date, meal, picked_at, picked_by, approved_by, approved_at, checked_at, checked_by)
     values ($1, $2, $3, now() - interval '1 day', $4, $4, now() - interval '1 day', now() - interval '20 hours', 'cook')
     on conflict (household_id, date, meal) do update set suggested = false, approved_by = $4, approved_at = now(), checked_at = now() - interval '20 hours', checked_by = 'cook' returning id`, [home, today, meal, me])).rows[0].id;
  await db.query("delete from public.meal_dishes where meal_id = $1", [id]);
  await db.query("insert into public.meal_dishes (meal_id, position, dish_id, name) select $1, 0, d.id, d.name from public.dishes d where d.id = $2", [id, dish]);
}
await db.query(`update public.meals set cooked_at = ($2::date + time '13:40') at time zone 'Asia/Kolkata', started_at = ($2::date + time '12:50') at time zone 'Asia/Kolkata' where household_id = $1 and date = $2 and meal = 'lunch'`, [home, today]);
await db.query(`update public.meals set started_at = ($2::date + time '19:10') at time zone 'Asia/Kolkata' where household_id = $1 and date = $2 and meal = 'dinner'`, [home, today]);
// Tomorrow: approved, checked by the cook, and okra was needed for dinner.
await db.query("update public.meals set suggested = false, approved_by = $2, approved_at = now(), checked_at = now(), checked_by = 'cook' where household_id = $1 and date = $3", [home, me, tomorrow]);
await db.query("update public.meals set approved_by = null, approved_at = null, checked_at = null where household_id = $1 and date > $2", [home, tomorrow]);
await db.query("insert into public.shopping_items (household_id, name, for_date, for_meals, source, status) values ($1, 'Okra', $2, '{dinner}', 'cook', 'out')", [home, tomorrow]);

// It's 10 PM today.
const [y, mo, d] = today.split("-").map(Number);
const ctx = await browser.newContext(phone);
await ctx.addCookies(await priya.context().cookies());
const page = await ctx.newPage();
await page.clock.install({ time: new Date(Date.UTC(y, mo - 1, d, 16, 30)) }); // 22:00 IST
await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, await priya.evaluate(() => Object.fromEntries(Object.entries(localStorage))));
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(APP + "/week"); // each day, with who approved it and how each meal stands
await page.locator(".week-day").first().waitFor();
await shot(page, "okra-needed-before-cart");
ok(await page.getByText(/Okra is needed/).count() > 0, "before the cart: Okra is needed");
ok(await page.getByText(/Approved by Priya/).count() > 0, "each approved day says who approved it");
// The next day waiting for an Approve can fall in next week.
const needsOk = page.getByText(/Needs OK · Approve|Suggested · Check/);
if (!(await needsOk.count())) await page.getByRole("button", { name: "Next week" }).click();
ok(await needsOk.first().waitFor({ timeout: 5000 }).then(() => true, () => false), "a day not approved says it needs an Approve");
await page.getByRole("button", { name: "This week", exact: true }).click();
await page.getByText("Was dinner cooked?").waitFor();
ok(await page.getByText("Was dinner cooked?").count() === 1, "after mealtime: Was dinner cooked?");
ok(await page.getByText(/Cooked · Rekha said done at 1:40 PM/).count() === 1, "lunch: the cook said done");

// Okra picked by hand in the Zepto cart.
await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [home, JSON.stringify({ variant_id: "v-okra-e2e", store_product_id: "sp-okra", product_name: "Fresh Okra (Bhindi) 250 g", price_paise: 2900, quantity: 1 })]);
await page.reload();
await page.getByText(/Okra is in your Zepto cart/).waitFor();
await shot(page, "okra-in-cart");
ok(await page.getByText(/Okra is needed/).count() === 0, "in the cart: no longer 'is needed'");
// Ordered, then paid.
const oid = (await db.query("select public.zepto_srv_order_placed($1, $2, 'Z-E2E', 'awaiting_payment', 'CREATED', 2900, '[]', null) as id", [home, me])).rows[0].id;
await page.reload();
await page.getByText(/Okra is ordered on Zepto, waiting for payment/).waitFor();
await shot(page, "okra-ordered");
await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [oid]);
await page.reload();
await page.getByText(/Okra is bought/).waitFor();
ok(await page.getByText(/Okra is needed/).count() === 0, "paid: okra comes off the list");

// Was dinner cooked? Yes.
await page.getByRole("button", { name: "Yes", exact: true }).click();
await page.getByText(/Cooked · Priya said so at/).waitFor();
await shot(page, "dinner-cooked-yes");
const row = (await db.query("select cooked_at is not null as c, cooked_by = $3 as by from public.meals where household_id = $1 and date = $2 and meal = 'dinner'", [home, today, me])).rows[0];
ok(row.c && row.by, "saved on the meal with who said it");
await page.getByRole("button", { name: "Undo" }).click();
await page.getByText("Was dinner cooked?").waitFor();
await page.getByRole("button", { name: "No", exact: true }).click();
await page.getByText(/Not cooked · Priya said so at/).waitFor();
await shot(page, "dinner-not-cooked");
ok((await db.query("select not_cooked_at is not null as n from public.meals where household_id = $1 and date = $2 and meal = 'dinner'", [home, today])).rows[0].n, "not cooked is saved");

console.log(errors.length ? `PAGE ERRORS:\n${errors.join("\n")}` : "no page errors");
await browser.close();
await db.end();
