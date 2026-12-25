// Buttons and back lead where a person expects: the phone's back after setup, with a pop-up open,
// the shopping list's ‹, and everything started in Week ending in Week. Dish names open themselves.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots: build/e2e-shots/back/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/back";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-IN", timezoneId: "Asia/Kolkata" })).newPage();
page.setDefaultTimeout(10_000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const btn = (name) => page.getByRole("button", { name }).first();
const link = (name) => page.getByRole("link", { name }).first();
const at = () => new URL(page.url()).pathname + new URL(page.url()).search;
const settle = () => page.waitForTimeout(900);
const says = async (text) => (await page.locator("body").innerText()).includes(text);
const popups = () => page.locator(".sheet").count();
const appBack = async () => (await page.getByRole("button", { name: "Back", exact: true }).click(), settle());
const phoneBack = async () => (await page.goBack(), settle());
const save = async () => (await page.locator(".dock .btn").first().click(), settle());
const ok = async (cond, what) => {
  if (!cond) {
    await page.screenshot({ path: `${OUT}/failed.png` });
    throw new Error(`Not as expected: ${what} (at ${at()})`);
  }
  console.log(`ok: ${what}`);
};

// A new home, up to Today.
await page.goto(APP);
await btn("Skip").click();
await page.getByText("Set up my home").click();
await page.locator("#home").fill("Back ghar");
await page.locator("#name").fill("Asha");
await btn("Continue").click();
await page.getByText("Who eats at home?").waitFor();
await btn("Next").click();
await page.getByText("How does your home eat?").waitFor();
await page.goto(APP);
await settle();
await ok(at() === "/setup/taste", "reopening the app in setup goes on from the same step");
await btn("Next").click();
await page.locator(".plate-pick .pp").first().waitFor();
await page.locator(".search").fill("zzzz");
await settle();
await ok((await page.locator(".plate-pick .pp").count()) === 0 && (await says("No dish matches")), "a search for nonsense finds no dish");
await page.locator(".search").fill("");
for (let k = 0; k < 4; k++) await page.locator(".plate-pick .pp").nth(k).click();
await page.reload();
await page.locator(".plate-pick .pp").first().waitFor();
await ok(await says("4 of 5 picked"), "ticked dishes survive a reload before they are saved");
await btn("Next").click();
await page.locator("#cname").waitFor();
await page.goto(`${APP}/setup/dishes`);
await page.locator(".plate-pick .pp").first().waitFor();
await settle();
await ok(await says("4 of 5 picked"), "and saved ones show when the step is opened again");
await btn("Next").click();
await page.locator("#cname").fill("Rekha");
for (const meal of ["Lunch", "Dinner"]) await page.getByRole("button", { name: meal, exact: true }).click();
await page.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day
await btn("Next").click();
await btn("Send link later").click();
await page.getByText("You're set.").waitFor();
await page.waitForTimeout(1500); // Sorted fills in its suggestions
await save();
await page.locator(".today").waitFor();
for (let k = 0; k < 4; k++) await page.getByRole("button", { name: "Later", exact: true }).click({ timeout: 1500 }).catch(() => {});

await phoneBack();
await ok(!at().includes("setup"), "the phone's back after setup doesn't reopen setup");
await page.goto(APP);
await link(/^More/).click();
await link("House").click();
await btn("All payments").click();
await settle();
await phoneBack();
await ok(at() === "/house" && !(await popups()), "the phone's back closes a pop-up and stays on the page");
await phoneBack();
await phoneBack();
await ok(at() === "/", "two more backs: More, then Today");

// Week: what starts here ends here.
await link(/^More/).click();
await link("This week").click();
await page.locator(".dish-link").first().waitFor();
const covered = await page.evaluate(() =>
  [...document.querySelectorAll(".dish-link")].flatMap((a) => {
    a.scrollIntoView({ block: "center" });
    return [...a.getClientRects()].flatMap((r) => [0.15, 0.5, 0.85].map((y) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height * y))).filter((e) => e !== a).map(() => a.textContent);
  }),
);
await ok(!covered.length, "no dish name is covered by the one below it");
await link(/Suggested|Needs OK/).click();
await settle();
await appBack();
await ok(at() === "/week", "‹ on Approve returns to Week");
await link(/Suggested|Needs OK/).click();
await btn(/^Approve/).click();
await btn(/^Done/).click();
await settle();
await ok(at() === "/week" && (await says("added to your list")), "approving from Week ends in Week and says what was added");
await btn("Next week").click();
await page.locator(".week-day:not(.wk-off)").nth(1).locator("a.wk-pv, a.wk-change").last().click();
await page.locator(".ptile").nth(1).click();
await save();
await ok(at() === "/week?w=next" && (await says("saved")), "saving a meal next week returns to next week and says so");
await page.screenshot({ path: `${OUT}/week-saved.png` });

// The shopping list, from Today and back.
await page.goto(APP);
await page.locator(".today").waitFor();
await link(/^More/).click();
await link("Shopping list").click();
await settle();
await appBack();
await ok(at() === "/more", "‹ on the shopping list returns to More");
await appBack();
await ok(at() === "/", "and ‹ there returns to Today");

await browser.close();
if (errors.length) throw new Error(`Page errors: ${errors.join("; ")}`);
console.log("no page errors");
