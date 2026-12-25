// Where the app opens: always on Today after setup or signing back in, wherever the person was when
// they signed out, and a reload never moves them to another page. Only Zepto's sign-in lands on Groceries.
// Needs: pnpm db:local, a fresh pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/open-on-home/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/open-on-home";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const open = async () => {
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => console.error("page error:", e.message));
  return p;
};
const btn = (p, name) => p.getByRole("button", { name }).first();
/** Waits for things to settle, then checks the address. */
const isAt = async (p, want, what) => {
  await p.waitForTimeout(1500);
  const at = p.url().replace(APP, "");
  if (at !== want) throw new Error(`${what}: expected ${want}, got ${at}`);
  console.log(`ok  ${what} -> ${at}`);
};

let cook = 0;
async function setUp(p) {
  await btn(p, "Skip").or(p.getByText("Set up my home")).first().waitFor();
  if (await btn(p, "Skip").isVisible()) await btn(p, "Skip").click(); // the opening story
  await p.getByText("Set up my home").click();
  await p.locator("#home").fill("Sharma ghar");
  await p.locator("#name").fill("Priya");
  await btn(p, "Continue").click();
  await btn(p, "Skip").or(p.getByText("Who eats at home?")).first().waitFor();
  if (await btn(p, "Skip").isVisible()) await btn(p, "Skip").click(); // the story, the first time only
  await p.getByText("Who eats at home?").waitFor();
  await btn(p, "Next").click();
  await p.getByText("How does your home eat?").waitFor();
  await btn(p, "Next").click();
  const tiles = p.locator(".plate-pick .pp");
  await tiles.first().waitFor();
  for (let k = 0; k < 4; k++) await tiles.nth(k).click();
  await btn(p, "Next").click();
  await p.locator("#cname").fill("Rekha");
  await p.locator("#cphone").fill(`98000 0010${++cook}`);
  await p.locator("#carr").fill("10:30");
  await p.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
  for (const m of ["Lunch", "Dinner"]) await p.getByRole("button", { name: m, exact: true }).click();
  await btn(p, "Next").click();
  await btn(p, "Yes, that's right").click();
  await btn(p, "Send link later").click();
  await p.getByText("You're set.").waitFor();
  await p.locator(".dock .btn").click();
}
async function signOut(p) {
  await p.goto(`${APP}/settings`);
  await btn(p, /Sign out/).click();
  await p.getByRole("button", { name: "Stay", exact: true }).waitFor();
  await p.getByRole("button", { name: "Sign out", exact: true }).last().click();
  await btn(p, "Skip").or(p.getByText("Set up my home")).first().waitFor();
}

try {
  const one = await open();
  await one.goto(`${APP}/groceries`); // a page inside the app, on a phone with no home
  await isAt(one, "/", "no home yet");
  await setUp(one);
  await isAt(one, "/", "first open after setup");

  const two = await open(); // a second tab, left on Groceries
  await two.goto(`${APP}/groceries`);
  await isAt(two, "/groceries", "Groceries opened by the person");
  await two.reload();
  await isAt(two, "/groceries", "Groceries reloaded stays put");

  await signOut(one);
  await two.reload();
  await isAt(two, "/", "Groceries tab after signing out");
  await setUp(one);
  await isAt(one, "/", "new home after signing out from You");
  await one.screenshot({ path: `${OUT}/after-setup.png` });
  await two.reload();
  await isAt(two, "/", "old Groceries tab reloaded");
  await two.screenshot({ path: `${OUT}/old-tab-reloaded.png` });

  const { house_code } = (await db.query("select house_code from public.households order by created_at desc limit 1")).rows[0];
  await signOut(one);
  await one.goto(`${APP}/join`);
  await one.locator("#code").fill(house_code);
  await one.locator("#name").fill("Priya");
  await btn(one, /Ask to join/).click();
  await isAt(one, "/", "signed back in with the house code");

  await one.goto(`${APP}/groceries?connect=1`);
  await one.getByRole("dialog", { name: "How connecting Zepto works" }).getByRole("button", { name: "Close" }).click();
  await one.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
  await btn(one, /^Connect Zepto$/).click(); // the stand-in signs in at once and returns to the app
  // The stand-in signs in within a second, so the phone's saved "not connected" still counts as fresh
  // until the next 20-second refresh. A real sign-in, with its OTP, takes longer than that copy lasts.
  await one.getByText("Where should Zepto deliver?").waitFor({ timeout: 25_000 });
  await isAt(one, "/groceries", "back from Zepto's sign-in");
  await two.goto(`${APP}/?zepto=failed`);
  await isAt(two, "/groceries?zepto=failed", "Zepto sign-in that failed");
} finally {
  await browser.close();
  await db.end();
}
