// Today asks for one thing at a time: pick a meal, then order what it needs. Nothing else is on it.
// What waits for an answer, the week, the shop and money are behind the round button (More).
// Today never asks about a day after the next cooking day; that is Week's job.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots: build/e2e-shots/home/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/home";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" };
const errors = [];
let n = 0;
const shot = async (page, name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
};
const ok = (cond, what) => {
  if (!cond) throw new Error(`Not as expected: ${what}`);
  console.log(`ok: ${what}`);
};

// Veer sets up a home whose cook comes at 6:30 PM and makes dinner only.
const veer = await (await browser.newContext(phone)).newPage();
veer.on("pageerror", (e) => errors.push(e.message));
const btn = (name) => veer.getByRole("button", { name, exact: false }).first();
const HOME = `Testy ${Date.now() % 100000}`;
await veer.goto(APP);
await btn("Skip").click();
await veer.getByText("Set up my home").click();
await veer.locator("#home").fill(HOME);
await veer.locator("#name").fill("Veer");
await btn("Continue").click();
await btn("Skip").or(veer.getByText("Who eats at home?")).first().waitFor();
if (await btn("Skip").isVisible()) await btn("Skip").click();
await veer.getByText("Who eats at home?").waitFor();
await btn("Next").click();
await veer.getByText("How does your home eat?").waitFor();
await btn("Next").click();
const tiles = veer.locator(".plate-pick .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await btn("Next").click();
await veer.locator("#cname").fill("Rekha");
await veer.locator("#cphone").fill("98000 00001");
await veer.locator("#carr").fill("18:30");
await veer.getByRole("button", { name: "Dinner", exact: true }).click();
await btn("Next").click();
await btn("Yes, that's right").click();
await veer.getByRole("button", { name: "Send link later" }).click();
await veer.getByText("You're set.").waitFor();
await veer.waitForTimeout(1500); // Sorted fills in its suggestions
await veer.locator(".dock .btn").click();
for (let k = 0; k < 4; k++) await veer.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

const home = (await db.query("select id from public.households where name = $1", [HOME])).rows[0].id;
const me = (await db.query("select id, auth_user_ids[1] as uid from public.members where household_id = $1 and username = 'Veer'", [home])).rows[0];
// Run a database function as Veer, the way the app would.
const asVeer = async (sql, params = []) => {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: me.uid, role: "authenticated" })]);
    const r = await db.query(sql, params);
    await db.query("commit");
    return r.rows;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
};
const day = async (plus) => (await db.query("select (private.today_ist() + $1::int)::text as d, trim(to_char(private.today_ist() + $1::int, 'Day')) as name", [plus])).rows[0];
const today = await day(0);
// The next day the cook comes, and the one after it, by name. (Setup leaves Sundays off.)
const ahead = [];
for (let k = 1; ahead.length < 2; k++) {
  const d = await day(k);
  if (d.name !== "Sunday") ahead.push(d);
}
const [next, after] = ahead;
const step = (kind) => veer.locator(`.today[data-step=${kind}]`);
const dock = veer.locator(".dock .btn").first();
const words = async () => (await veer.locator("body").innerText()).replace(/\s+/g, " ");
const home$ = async (kind) => {
  await veer.goto(APP);
  await step(kind).waitFor();
  await veer.waitForTimeout(500);
};
const nothingElse = async (where) => {
  const t = await words();
  for (const gone of ["₹", "This week", "This month", "Groceries", "Updates", "Later days"]) ok(!t.includes(gone), `${where}: no "${gone}"`);
};

// This home has been planning for a while: its first two-day plan is behind it (see the end for a new home).
await db.query("update public.households set created_at = now() - interval '30 days' where id = $1", [home]);
// 1. First open: one question, four plates, nothing else.
await home$("pick");
ok((await words()).includes("What's for dinner?"), "it asks what's for dinner");
ok((await veer.locator(".ideas .float-plate").count()) === 4, "with four plates to tap");
ok(await veer.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), "all on one screen, no scrolling");
await nothingElse("picking");
await shot(veer, "pick");
const names = await veer.locator(".ideas .float-plate b").allInnerTexts();
await veer.getByRole("button", { name: "Show me others" }).click();
ok((await veer.locator(".ideas .float-plate b").allInnerTexts()).every((x) => !names.includes(x)), "Show me others brings four different ones");

// 2. A tap opens that meal and what it is missing; "Have it" takes a thing off the order.
await veer.locator(".ideas .float-plate").first().click();
await veer.waitForURL(/\/order\//);
const rows = veer.getByRole("region", { name: "To buy" }).locator(".stack-row");
const total = await rows.count();
ok(total > 1 && (await dock.innerText()) === `Buy ${total} things`, `one button, for the ${total} things to buy`);
await shot(veer, "order");
await rows.first().getByRole("button").click();
ok((await rows.count()) === total - 1, "Have it moves a thing off the order");
await dock.click();
await veer.waitForURL(/\/groceries/);
const tonight = (await db.query("select m.suggested, m.approved_by, (select count(*)::int from public.meal_dishes d where d.meal_id = m.id) as dishes from public.meals m where household_id = $1 and date = $2 and meal = 'dinner'", [home, today.d])).rows[0];
ok(!tonight.suggested && tonight.approved_by === me.id && tonight.dishes > 0, "that one tap picked the meal and approved it");
const listed = (await db.query("select count(*)::int as n from public.shopping_items where household_id = $1 and for_date = $2 and bought_at is null", [home, today.d])).rows[0].n;
ok(listed === total - 1, `and put ${total - 1} things on the list`);
await home$("order");
await shot(veer, "still-to-buy");

// 3. Bought: the next cooking day is asked for, then nothing at all.
await db.query("update public.shopping_items set bought_at = now() where household_id = $1", [home]);
await home$("pick");
ok((await words()).includes(`What's for ${next.name} dinner?`), `then it asks for ${next.name}`);
await shot(veer, "next-day");
await veer.locator(".ideas .float-plate").first().click();
await veer.waitForURL(/\/order\//);
while (await rows.count()) await rows.first().getByRole("button").click();
ok((await dock.innerText()) === "Looks good", "with everything at home there is nothing to order");
await dock.click();
await step("calm").waitFor();
const body = await words();
ok(body.includes("All sorted."), "nothing needs anyone: All sorted");
ok(!body.includes(after.name), `and nothing about ${after.name}`);
ok((await veer.locator(".dock").count()) === 0, "and it asks for no tap");
await nothingElse("calm");
await shot(veer, "calm");

// Searching for something else leads to the same page.
await veer.goto(`${APP}/find/${after.d}/dinner`);
await veer.getByLabel("Search dishes").fill("chawal");
await veer.locator(".find-grid .float-plate").first().waitFor();
await shot(veer, "other-dishes");

// 4. Everything else is one tap away, behind More. (Payments are walked in house.e2e.mjs.)
await veer.goto(`${APP}/more`);
await shot(veer, "more");
ok((await veer.locator(".more-links a").allInnerTexts()).map((t) => t.split("\n")[0]).join() === "This week,Groceries,Shopping list,At home,House,You", "More leads to the week, the shop, the list, the kitchen, the home and you");

// 5. The cook asks for something: a count on the round button, the ask on More, a sheet to approve it.
await db.query("insert into public.shopping_items (household_id, name, status, for_date, for_meals, source, added_by) values ($1, 'Paneer', 'out', null, '{}', 'cook', 'Rekha')", [home]);
await veer.goto(APP);
const more = veer.getByRole("link", { name: /^More, \d+ waiting for you$/ });
await more.waitFor();
await shot(veer, "cook-asked");
await more.click();
await veer.getByText("Rekha asked for Paneer").waitFor();
await shot(veer, "waiting-for-you");
await veer.locator(".more-ask", { hasText: "Rekha asked" }).getByRole("button").click();
await veer.locator(".sheet").getByRole("button", { name: "Approve", exact: true }).waitFor();
await shot(veer, "cook-asked-sheet");
await veer.locator(".sheet").getByRole("button", { name: "Approve", exact: true }).click();
await veer.locator(".sheet").waitFor({ state: "detached" });
ok(!(await words()).includes("asked for"), "approving it clears the ask and closes the sheet");

// A brand-new home's first plan is two days: Today goes on to the second one.
await db.query("update public.households set created_at = now() where id = $1", [home]);
await db.query("update public.shopping_items set bought_at = now() where household_id = $1 and bought_at is null", [home]);
await home$("pick");
ok((await words()).includes(`What's for ${after.name} dinner?`), `a new home's first plan: Today also asks for ${after.name}`);
await shot(veer, "first-time-two-days");
ok(errors.length === 0, `no page errors (${errors.join(" | ")})`);
console.log(`\nAll good. Screenshots in ${OUT}/`);
await db.end();
await browser.close();
