// Pick first, then Approve: Priya sets up a home, picks Tuesday then approves it, approves
// Wednesday the short way (Sorted's idea as it is),
// Rahul joins and asks to change a meal Priya approved, and Priya allows it. Saves a screenshot
// of every step. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/approve-food/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/approve-food";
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

// Priya sets up the Sharma home (the story is skipped here).
const priya = await (await browser.newContext(phone)).newPage();
priya.on("pageerror", (e) => errors.push(e.message));
const btn = (p, name) => p.getByRole("button", { name, exact: false }).first();
await priya.goto(APP);
await priya.getByText("Set up my home").click();
await priya.locator("#home").fill("Sharma ghar");
await priya.locator("#name").fill("Priya");
await btn(priya, "Continue").click();
await btn(priya, "Skip").click();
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
for (const m of ["Lunch", "Dinner"]) await priya.getByRole("button", { name: m, exact: true }).click();
await btn(priya, "Next").click();
await btn(priya, "Yes, that's right").click();
await priya.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await priya.getByText("You're set.").waitFor();
await priya.waitForTimeout(1500); // Sorted fills in its suggestions
await priya.locator(".dock .btn").click(); // "Plan Tue and Wed" opens Today
// First-day prompts ("Who else is in your home?", "Connect Zepto"): later.
for (let k = 0; k < 4; k++) await priya.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

// Day 1 on Today: pick Tuesday (lunch, then dinner), then approve it; it's yours to check.
await priya.getByText(/Your first two days/).waitFor();
await shot(priya, "day1-today-pick-first");
await priya.locator(".dock .btn").click(); // Today's main button: "Start with lunch" (picks Tuesday's food)
await priya.waitForURL(/\/pick\/.*lunch\?flow=1/);
await shot(priya, "day1-pick-lunch", false);
await priya.locator(".dock .btn").click(); // Next: Tuesday dinner (Sorted's idea kept)
await priya.waitForURL(/\/pick\/.*dinner\?flow=1/);
await shot(priya, "day1-pick-dinner", false);
await priya.locator(".dock .btn").click(); // Next: approve Tuesday
await priya.waitForURL(/\/tomorrow\/[\d-]+$/);
await priya.getByText(/Approve Tuesday\?|Approve \w+\?/).waitFor();
await shot(priya, "day1-approve-after-picking");
await priya.locator(".dock .btn").first().click(); // Approve Tuesday
// A day the cook still checks before its deadline goes back to Today; a day the home checks itself
// goes on to "what's at home". Which one depends on the time of day the test runs.
await priya.waitForURL((u) => /\/needs$/.test(u.pathname) || u.pathname === "/");
if (priya.url().endsWith("/needs")) {
  await shot(priya, "day1-tuesday-whats-at-home");
  await priya.locator(".dock .btn").first().click();
} else console.log("Tuesday approved: the cook checks it, back on Today");
// Wednesday the short way: approve Sorted's idea as it is.
await priya.goto(APP + "/");
await priya.locator(".approve-card").first().waitFor();
await shot(priya, "day1-wednesday-to-pick");
await priya.getByText(/^(Or approve|Approve) Sorted's idea as it is$/).click();
await priya.waitForURL(/\/tomorrow\/[\d-]+$/);
await shot(priya, "day1-wednesday-short-way");
await priya.locator(".dock .btn").first().click(); // Approve Wednesday
await priya.waitForURL(APP + "/");
await priya.locator(".card.approved").waitFor();
await shot(priya, "day1-approved");

// Rahul joins with the house code; Priya lets him in.
const home = (await db.query("select id, house_code from public.households where name = 'Sharma ghar' order by created_at desc limit 1")).rows[0];
const rahul = await (await browser.newContext(phone)).newPage();
rahul.on("pageerror", (e) => errors.push(e.message));
await rahul.goto(APP + "/join");
await rahul.locator("#code").fill(home.house_code);
await rahul.locator("#name").fill("Rahul");
await btn(rahul, "Ask to join").click();
await rahul.waitForTimeout(1200);
await db.query("update public.members set status = 'active' where username = 'Rahul' and household_id = $1", [home.id]);
await db.query("update public.members set tour_seen_at = now() where username = 'Rahul' and household_id = $1", [home.id]).catch(() => {});
const wed = (await db.query("select (private.today_ist() + 2)::text as d")).rows[0].d;
await rahul.goto(`${APP}/pick/${wed}/dinner`);
await rahul.getByText(/Priya approved this meal/).waitFor();
const choice = rahul.locator(".dish-option, .option, .dish-row").first();
await rahul.getByRole("button", { name: /Rajma/ }).first().click().catch(async () => choice.click());
await shot(rahul, "rahul-asks-priya", false);
await btn(rahul, "Ask Priya").click();
await rahul.waitForURL(APP + "/");
await rahul.getByText(/Waiting for Priya/).waitFor();
await shot(rahul, "rahul-waiting");

// Priya sees the request and allows it.
await priya.reload();
await priya.getByText("Rahul wants a change").waitFor();
await shot(priya, "priya-change-request");
await btn(priya, "Allow the change").click();
await priya.getByText(/Changed/).waitFor();
await shot(priya, "priya-allowed");
if (errors.length) console.error("page errors:", errors);
console.log("done");
await db.end();
await browser.close();
