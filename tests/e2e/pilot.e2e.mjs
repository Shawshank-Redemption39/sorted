// Clicks through the home pilot in a phone-sized browser, with the cook's side faked on the
// local stack. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots";
mkdirSync(OUT, { recursive: true });
const COOK = "+919800000001";
const cook = (...args) => console.log(execFileSync("npx", ["tsx", "tests/e2e/cook-says.ts", ...args], { encoding: "utf8" }));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
};
const click = (text) => page.getByRole("button", { name: text, exact: false }).first().click();

await page.goto(APP);
await page.getByRole("button", { name: "Skip" }).click(); // the opening story
await page.getByText("Set up my home").click();
await page.fill("#home", "Sharma ghar");
await page.fill("#name", "Priya");
await click("Continue");
await page.getByText("Who eats at home?").waitFor();
await shot("setup-who-eats");
await click("Next");
await page.getByText("How does your home eat?").waitFor();
await click("Next");
const tiles = page.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await click("Next");
await page.fill("#cname", "Rekha");
await page.fill("#cphone", "98000 00001");
await page.fill("#carr", "10:30");
await page.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
await shot("setup-cook");
await click("Next");
await shot("setup-confirm-number");
await click("Yes, that's right");
await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await page.getByText("You're set.").waitFor();
await shot("youre-set");
await page.locator(".dock .btn").click(); // "Plan Thu and Fri" opens Today
await page.waitForURL(APP + "/");
// First-day prompts ("Who else is in your home?", "Connect Zepto"): later.
for (let k = 0; k < 4; k++) await page.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});
await page.goto(`${APP}/start-cook`);
await shot("show-cook");
await click("Done");
await page.waitForURL(APP + "/");
await shot("home-day-0");

// Pick: the app opens the day to pick for now
await page.goto(`${APP}/pick`);
await page.waitForURL(/pick\//);
await page.getByText("Matar paneer", { exact: true }).click();
await page.getByText("Roti", { exact: true }).first().click();
await shot("pick-lunch");
const pickDate = page.url().match(/pick\/([\d-]+)\//)[1];
await page.getByRole("button", { name: /^Save / }).click();
// Sorted already filled dinner with its idea, so saving lunch goes to "Approve {Day}?"; change dinner too.
await page.waitForURL((u) => !/\/lunch/.test(u.pathname));
await page.goto(`${APP}/pick/${pickDate}/dinner`);
await page.waitForURL(/dinner/);
await page.fill("input.input", "rajma");
await page.getByText("Rajma", { exact: true }).first().click();
await page.fill("input.input", "jeera rice");
await page.getByText("Jeera rice", { exact: true }).first().click();
await page.getByRole("button", { name: /^Save / }).click();
await page.waitForTimeout(800);
await page.goto(APP + "/");
await shot("home-picked");

// The cook arrives and talks to Sorted
cook(COOK, "Sharma");
cook(COOK, "Haan");
cook(COOK, "paneer nahi hai, rajma thoda hai");
cook(COOK, "Haan");
await page.reload();
await page.waitForTimeout(1200);
await shot("home-after-cook-check");
// Groceries is on More; it opens the shopping list.
await page.getByRole("link", { name: /^More/ }).click();
await page.getByRole("link", { name: "Groceries", exact: true }).click();
await page.waitForURL(/groceries/);
await page.getByRole("link", { name: /^Shopping list/ }).first().click();
await page.waitForURL(/list/);
await shot("list");
await click("Bought");
await page.waitForTimeout(800);
await shot("list-one-bought");

// Late pick: House shows the cook, then a day to check yourself
await page.goto(APP + "/house");
await shot("house");
await browser.close();
console.log("Screenshots in", OUT);
