// Three things a new home meets on its first day: a reload while signing in to Zepto keeps the step (and
// the copied address still works), a long shopping list doesn't fill Today's headline, and a person
// waiting to join shows on the admin's Today.
// Needs: pnpm db:local, a fresh ZEPTO_PASTE=1 pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/first-day/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/first-day";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata", permissions: ["clipboard-read", "clipboard-write"] };
let n = 0;
const shot = async (page, name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
};
const ok = (cond, what) => {
  if (!cond) throw new Error(`Not as expected: ${what}`);
  console.log(`ok: ${what}`);
};
const btn = (p, name) => p.getByRole("button", { name, exact: false }).first();

const priya = await (await browser.newContext(phone)).newPage();
priya.setDefaultTimeout(8000);
priya.on("pageerror", (e) => console.error("page error:", e.message));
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
const tiles = priya.locator(".plate-pick .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await btn(priya, "Next").click();
await priya.locator("#cname").fill("Rekha");
await priya.locator("#cphone").fill("98000 00001");
// The visit is just after midnight, so at any hour the test runs it is over and the home checks tomorrow itself.
await priya.locator("#carr").fill("00:05");
await priya.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
for (const m of ["Lunch", "Dinner"]) await priya.getByRole("button", { name: m, exact: true }).click();
await btn(priya, "Next").click();
await btn(priya, "Yes, that's right").click();
await priya.getByRole("button", { name: "Send link later" }).click();
await priya.getByText("You're set.").waitFor();
await priya.waitForTimeout(1500); // Sorted fills in its suggestions
await priya.locator(".dock .btn").click(); // "Plan Tue and Wed" opens Today
const later = async () => {
  for (let k = 0; k < 4; k++) await priya.getByRole("button", { name: "Later", exact: true }).click({ timeout: 2000 }).catch(() => {});
};
await later();

// Someone opens the invite and waits: Priya's Today says so, with Let in.
const { rows: [home] } = await db.query("select id, house_code from public.households limit 1");
const rohan = await (await browser.newContext(phone)).newPage();
rohan.setDefaultTimeout(8000);
await rohan.goto(`${APP}/join?code=${home.house_code}`);
await btn(rohan, "Skip").click({ timeout: 3000 }).catch(() => {});
await rohan.locator("#name").fill("Rohan");
await rohan.locator(".btn").first().click();
const bell = priya.getByRole("link", { name: /^More, \d+ waiting for you$/ });
await bell.waitFor({ timeout: 25000 }); // Today asks again every 20 seconds
ok(true, "Today counts who is waiting to join");
await shot(priya, "today-join");
await bell.click();
await priya.locator(".more-ask", { hasText: "Rohan wants to join" }).getByRole("button", { name: "See" }).click();
await priya.locator(".sheet").getByRole("button", { name: "Let them in" }).click();
await priya.getByText("Rohan is in").waitFor();
await priya.getByText("Rohan wants to join").waitFor({ state: "detached" });
ok(true, "Let in works from Today, and the card goes");

// Approving Sorted's idea for the first day needs a lot of shopping: Today asks to buy it, counted.
await priya.goto(`${APP}/week`);
await priya.getByRole("link", { name: /Suggested|Needs OK/ }).first().click();
await btn(priya, /^Approve /).click();
await priya.getByText("What's at home?").waitFor();
await btn(priya, /^Add \d+ to the (cart|list)/).click();
await priya.waitForTimeout(1500);
await priya.goto(APP);
// If tonight's dinner is still open, that comes first: pick it, and its own order is counted the same way.
await priya.locator(".today").waitFor();
if ((await priya.locator(".today").getAttribute("data-step")) === "pick") await priya.locator(".ideas .float-plate").first().click();
const headline = priya.locator(".today .dock .btn").filter({ hasText: /^Buy \d+ things/ });
await headline.waitFor();
ok(true, `a long list is counted: "${await headline.innerText()}"`);
await shot(priya, "today-headline");

// Connect Zepto, with the phone reloading Sorted while Priya is on Zepto's page.
await priya.goto(`${APP}/zepto`);
await priya.getByRole("dialog").getByRole("button", { name: "Close" }).click();
await btn(priya, "Connect Zepto").click();
const link = priya.getByRole("link", { name: "Open Zepto sign-in" });
const href = await link.getAttribute("href");
await link.click();
await priya.getByText("Step 2 of 3").waitFor();
await priya.reload();
await priya.getByText("Step 2 of 3").waitFor();
ok(true, "a reload stays on step 2");
await shot(priya, "zepto-after-reload");
await priya.goto(APP);
await priya.goto(`${APP}/groceries`);
await priya.getByText("Step 2 of 3").waitFor();
ok(true, "opening Groceries from Today comes back to step 2");
// A sign-in too old to finish starts over, with the button the words name.
await priya.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("sorted-zepto-signin"));
  localStorage.setItem("sorted-zepto-signin", JSON.stringify({ ...s, at: s.at - 10 * 60_000 }));
});
await priya.goto(`${APP}/groceries?connect=1`);
await btn(priya, "Connect Zepto").waitFor();
ok(true, "after 10 minutes it starts from the beginning");
await btn(priya, "Connect Zepto").click();
await priya.getByText("Step 1 of 3").waitFor();
const fresh = await link.getAttribute("href");
await link.click();
const address = (await fetch(fresh, { redirect: "manual" })).headers.get("location");
const old = (await fetch(href, { redirect: "manual" })).headers.get("location");
await priya.reload();
await priya.evaluate((t) => navigator.clipboard.writeText(t), address);
await btn(priya, "Paste and connect").click();
await priya.getByText("Where should Zepto deliver?").waitFor();
ok(true, "the address copied before the reload connects Zepto");
const gone = () => localStorage.getItem("sorted-zepto-signin") === null;
ok(await priya.waitForFunction(gone, null, { timeout: 5000 }).then(() => true, () => false), "nothing is left on the phone once connected");
await shot(priya, "zepto-connected");

// An address from a sign-in that was replaced: back to the Connect button, with the reason.
await db.query("delete from private.zepto_connections where household_id = $1", [home.id]);
await priya.waitForTimeout(10500); // the kept copy counts as fresh for 10 seconds
await priya.goto(`${APP}/groceries?connect=1`);
await btn(priya, "Connect Zepto").click();
await link.click();
await priya.evaluate((t) => navigator.clipboard.writeText(t), old);
await btn(priya, "Paste and connect").click();
await priya.getByText("That sign-in took too long").waitFor();
await btn(priya, "Connect Zepto").waitFor();
ok(true, "a sign-in that can't finish goes back to Connect Zepto and says why");
await shot(priya, "zepto-start-again");

await browser.close();
await db.end();
