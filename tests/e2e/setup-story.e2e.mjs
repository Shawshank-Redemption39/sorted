// Walks a new person through the opening story (21 Dec mockup) and the whole of setup, and saves a
// screenshot of every screen: the chat, the promise, adding the home, the four steps with their
// "what this does" cards, the link, and "You're set".
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/setup-story/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/setup-story";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let n = 0;
const shot = async (name, full = false) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
};
const btn = (name) => page.getByRole("button", { name, exact: false }).first();

await page.goto(APP);
await page.getByText("The daily kitchen chase.").waitFor();
await page.waitForTimeout(4200); // the chat bubbles come in one by one
await shot("story-chat");
await btn("There's an easier way").click();
await shot("story-promise");
await btn("Set up my home").click();

await page.locator("#home").waitFor();
await shot("add-your-home");
await page.locator("#home").fill("Sharma ghar");
await page.locator("#name").fill("Priya");
await btn("Continue").click();

await page.getByText("Who eats at home?").waitFor();
await page.locator("#home").fill("Sharma");
await page.getByRole("button", { name: "+" }).click().catch(() => {});
await shot("step1-who-eats", true);
await btn("Next").click();

await page.getByText("How does your home eat?").waitFor();
await btn("Next").click();

await page.getByText("Which dishes does your cook make often?").waitFor();
const tiles = page.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await page.locator(".why-card").scrollIntoViewIfNeeded();
await shot("step3-dishes");
await btn("Next").click();

await page.locator("#cname").waitFor();
await page.locator("#cname").fill("Rekha");
await page.locator("#cphone").fill("98000 00001");
await page.locator("#carr").fill("10:30");
for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
await page.locator(".why-card").scrollIntoViewIfNeeded();
await shot("step4-cook");
await btn("Next").click();
await btn("Yes, that's right").click();

await page.getByText("Send Rekha the link").waitFor();
await shot("link", true);
await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();

await page.getByText("You're set.").waitFor();
await shot("youre-set");
const t0 = Date.now();
await page.locator(".dock .btn").click();
await page.locator(".next-meal").waitFor();
console.log("planning opened in", Date.now() - t0, "ms");
await shot("planning");
if (errors.length) console.error("page errors:", errors);
await browser.close();
