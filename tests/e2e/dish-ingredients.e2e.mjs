// A dish's page shows every ingredient: main, garnish, masalas that run out (ginger garlic paste)
// and the everyday masalas always at home; checking a day asks about ginger garlic paste too.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots: build/e2e-shots/dish-ingredients/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/dish-ingredients";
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
const date = (await db.query("select (private.today_ist() + 1)::text as d")).rows[0].d;
// Tomorrow's dinner: chicken biryani, not yet checked.
const mid = (await db.query(`insert into public.meals (household_id, date, meal, picked_at) values ($1, $2, 'dinner', now())
   on conflict (household_id, date, meal) do update set suggested = false, picked_at = now(), checked_at = null, approved_by = null returning id`, [home, date])).rows[0].id;
await db.query("delete from public.meal_dishes where meal_id = $1", [mid]);
await db.query("insert into public.meal_dishes (meal_id, position, dish_id, name) values ($1, 0, 'chicken_biryani', 'Chicken biryani')", [mid]);

await priya.goto(APP + `/dish/${mid}/0`);
await priya.getByText("What it uses").waitFor();
await shot(priya, "chicken-biryani-dish-page");
for (const t of ["Chicken", "Mint", "Ginger garlic paste", "Whole spices (elaichi, laung, dalchini)", "To garnish", "Masalas and pastes"]) ok(await priya.getByText(t, { exact: true }).count() > 0, `dish page shows ${t}`);
ok(await priya.getByText(/Always at home:.*Salt/).count() > 0, "dish page names the everyday masalas as always at home");

await priya.goto(APP + `/check/${date}`);
await priya.getByText("Ginger garlic paste").first().waitFor();
await shot(priya, "check-asks-ginger-garlic-paste");
ok(await priya.getByText("Salt", { exact: true }).count() === 0, "the check never asks about salt");

console.log(errors.length ? `PAGE ERRORS:\n${errors.join("\n")}` : "no page errors");
await browser.close();
await db.end();
