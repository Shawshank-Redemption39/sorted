// Clicks through the family's tabs in a phone-sized browser: Today, Week (with suggestions, guests and thanks), a dish,
// Kitchen and Money (paying the cook). Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/family/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/family";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata", permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
};
const click = (text) => page.getByRole("button", { name: text, exact: false }).first().click();
// Today has one round button to everything else: More. Each starts from there.
const ROW = { Week: "This week", Groceries: "Groceries", "At home": "At home", House: "House" };
const tab = async (name) => {
  await page.goto(APP + "/");
  await page.getByRole("link", { name: /^More/ }).click();
  await page.waitForURL(/more/);
  await page.getByRole("link", { name: ROW[name], exact: true }).click();
};

// Set up a home with Rekha.
await page.goto(APP);
await page.getByRole("button", { name: "Skip" }).click(); // the opening story
await page.getByText("Set up my home").click();
await page.fill("#home", "Sharma ghar");
await page.fill("#name", "Priya");
await click("Continue");
await page.getByText("Who eats at home?").waitFor();
await click("Next");
await page.getByText("How does your home eat?").waitFor();
await click("Next");
const tiles = page.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await click("Next");
await page.fill("#cname", "Rekha");
await page.fill("#cphone", "98000 00041");
await page.fill("#carr", "10:30");
await page.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
await click("Next");
await click("Yes, that's right");
await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await page.getByText("You're set.").waitFor();
await page.locator(".dock .btn").click();
await page.waitForURL(APP + "/");
for (let k = 0; k < 4; k++) await page.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

// She said Haan on WhatsApp and added her UPI ID (done straight in the database here).
await db.query("update public.links set consent_at = now()");
await db.query("update public.cooks set upi_id = 'rekha@okaxis'");
const home = (await db.query("select id from public.households where name = 'Sharma ghar' order by created_at desc limit 1")).rows[0].id;

// Pick today's lunch, then mark it cooked so the family can say how it was.
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
await page.goto(`${APP}/pick/${today}/lunch`);
await page.getByText("Aloo gobi", { exact: true }).click();
await page.getByText("Roti", { exact: true }).first().click();
await page.getByRole("button", { name: /^Save / }).click();
await page.waitForTimeout(800);
await db.query("update public.meals set started_at = now() - interval '2 hours', cooked_at = now() - interval '1 hour' where household_id = $1 and date = $2 and meal = 'lunch'", [home, today]);
// Pick the next cooking day, so Week and the dish screen have something.
await page.goto(`${APP}/pick`);
await page.getByText("Rajma", { exact: true }).click();
await page.getByText("Jeera rice", { exact: true }).first().click();
await page.getByRole("button", { name: /^Save / }).click();
await page.waitForTimeout(800);
// Last month's pay is due: she worked for the home since November.
await db.query("update public.links set created_at = now() - interval '45 days', monthly_pay_inr = 6000 where household_id = $1", [home]);
await page.goto(APP);
await page.waitForTimeout(1500);
await shot("today");
// What a phone shows mid-scroll: content passing under the floating button must stay readable.
await page.evaluate(() => window.scrollTo(0, 420));
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/today-phone-view.png` });
await page.evaluate(() => window.scrollTo(0, 0));

// After the meal: Loved it for aloo gobi, Not again for roti.
// The rating is on the dish's own screen, once the meal is cooked.
const lunch = (await db.query("select m.id, d.position, d.name from public.meals m join public.meal_dishes d on d.meal_id = m.id where m.household_id = $1 and m.date = $2 and m.meal = 'lunch' order by d.position", [home, today])).rows;
for (const [k, say] of [[0, "Loved it"], [1, "Not again"]]) {
  await page.goto(`${APP}/dish/${lunch[k].id}/${lunch[k].position}`);
  await page.getByRole("group", { name: "How was it?" }).getByRole("button", { name: say }).click();
  await page.waitForTimeout(700);
  await shot(`dish-rated-${k + 1}`);
}

await tab("Week");
await page.waitForURL(/week/);
await shot("week");

// A dish: leave out the onion for this meal only.
await page.getByRole("link", { name: /Rajma/ }).first().click();
await page.waitForURL(/dish\//);
await shot("dish");
await page.locator(".stack-row", { hasText: "Onion" }).getByRole("button", { name: "Leave out" }).click();
await page.getByRole("button", { name: /only$/ }).click();
await shot("dish-edited");
await page.getByRole("button", { name: /^Save, / }).click();
await page.waitForTimeout(800);
await shot("dish-saved");

// Week holds what the Table tab used to: add a dish to the plan; a guest and a thank-you.
await tab("Week");
await page.waitForURL(/week/);
await page.goto(APP + "/more");
if (await page.getByRole("link", { name: "Table" }).count()) throw new Error("the Table tab is still there");
await page.getByRole("link", { name: "This week", exact: true }).click();
await page.waitForURL(/week/);
await page.getByRole("button", { name: "Add", exact: true }).click();
await page.locator(".sheet").getByText("A dish", { exact: true }).click();
await page.waitForURL(/\/pick\//);
await page.getByPlaceholder(/Search dishes/).fill("aloo");
await page.locator(".ptile[aria-pressed=false]").first().click();
await page.getByRole("button", { name: /^(Save|Next|Ask) / }).click();
await page.waitForURL((u) => !u.pathname.startsWith("/pick"));
await page.goto(`${APP}/week`);
await page.locator(".week-day").first().waitFor();
await shot("week-dish-added");
// Someone is late: the cook keeps their food. Then what the week's food adds up to.
await page.getByRole("button", { name: /^Who's eating/ }).last().click();
await page.locator(".sheet").getByRole("button", { name: "Late", exact: true }).click();
await page.waitForTimeout(600);
await shot("whos-eating-late");
await page.keyboard.press("Escape");
await page.locator(".sheet").waitFor({ state: "detached" });
await page.goto(`${APP}/table`); // an old link to the Table lands on Week
await page.waitForURL(/week/);

await tab("At home");
await page.waitForURL(/at-home/);
await shot("at-home");
await page.goto(`${APP}/kitchen`); // an old link still lands there
await page.waitForURL(/at-home/);

await tab("House");
await page.waitForURL(/house/);
await shot("house");
await page.getByRole("link", { name: /^Salary, / }).click();
await page.waitForURL(/money/);
await shot("salary");
await page.getByRole("button", { name: "Paid already? Mark as paid" }).click();
await page.waitForTimeout(800);
await shot("salary-pay-sheet");
await page.locator(".sheet").getByRole("button", { name: "Mark as paid", exact: true }).click();
await page.waitForTimeout(1000);
await shot("salary-marked-paid");

// The cook confirms "Mil gaya" (straight in the database here), and the family sees it.
await db.query("update public.cook_payments set received_at = now() where household_id = $1", [home]);
await page.reload();
await page.waitForTimeout(1500);
await shot("salary-confirmed");

await browser.close();
await db.end();
console.log(`Saved ${n} screenshots in ${OUT}`);
