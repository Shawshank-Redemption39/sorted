// Connect Zepto carries a guide film: it opens by itself the first time someone not yet connected
// lands there, and after it is closed it is a "See how it works" card that opens it again. The
// film is fetched only when opened. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/zepto-guide/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/zepto-guide";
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
const tiles = priya.locator(".dish-tile");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await btn(priya, "Next").click();
await priya.locator("#cname").fill("Rekha");
await priya.locator("#cphone").fill("98000 00001");
await priya.locator("#carr").fill("10:30");
for (const m of ["Lunch", "Dinner"]) await priya.getByRole("button", { name: m, exact: true }).click();
await btn(priya, "Next").click();
await btn(priya, "Yes, that's right").click();
await priya.getByRole("button", { name: "Send link later" }).click();
await priya.getByText("You're set :)").waitFor();
await priya.waitForTimeout(1500); // Sorted fills in its suggestions
await priya.locator(".bottom-bar .btn").click(); // "Plan Tue and Wed" opens Today
// First-day prompts ("Who else is in your home?", "Connect Zepto"): later.
for (let k = 0; k < 4; k++) await priya.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

const media = [];
priya.on("request", (r) => { if (/zepto-guide\.mp4/.test(r.url())) media.push(r.url()); });
await priya.goto(APP + "/");
await priya.getByText("Today's menu").first().waitFor({ timeout: 15000 }).catch(() => {});
ok(media.length === 0, "Today doesn't fetch the film");
await priya.goto(APP + "/zepto");
const film = priya.getByRole("dialog", { name: "How connecting Zepto works" });
await film.waitFor();
await priya.waitForTimeout(2500);
await shot(priya, "first-visit-popup", false);
ok(media.length > 0, "the film loads when the popup opens");
ok(await film.locator("video").evaluate((v) => v.muted && v.readyState >= 1), "the film is muted and loaded");
await film.getByRole("button", { name: "Close" }).click();
await priya.getByText("See how it works").waitFor();
ok(await film.count() === 0, "closing it leaves the Connect screen");
await shot(priya, "closed-shows-card", false);
await priya.reload();
await priya.getByText("See how it works").waitFor();
await priya.waitForTimeout(800);
ok(await film.count() === 0, "it doesn't pop up a second time");
await priya.getByText("See how it works").click();
await film.waitFor();
ok(true, "the card opens it again");
await priya.waitForTimeout(1500);
await shot(priya, "card-opens-it-again", false);
await film.getByRole("button", { name: /Got it/ }).click();
await priya.waitForTimeout(1500);
ok(await film.count() === 0, "Got it closes the film and starts the connect");
await shot(priya, "after-got-it", false);

console.log(errors.length ? `PAGE ERRORS:\n${errors.join("\n")}` : "no page errors");
await browser.close();
await db.end();
