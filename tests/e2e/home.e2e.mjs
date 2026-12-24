// Today, "next meal first": the next meal on top, today's and the next cooking day's meals under
// it, what the home spent and who paid, and one bar above the tabs for the thing that needs you.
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
const dock = veer.locator(".needs-you");
const home$ = async () => {
  await veer.goto(APP);
  await veer.locator(".next-meal").waitFor();
  await veer.waitForTimeout(500);
};

// This home has been planning for a while: its first two-day plan is behind it (see the end for a new home).
await db.query("update public.households set created_at = now() - interval '30 days' where id = $1", [home]);
// 1. First open: tonight is the big card even though nothing is picked, and the bar asks for today first.
await home$();
ok((await veer.locator(".nm-kicker").innerText()).toLowerCase().startsWith("tonight"), "tonight's dinner is the big card");
ok((await dock.innerText()).includes("Pick today's food"), "the bar asks for today first");
ok((await veer.locator(".nm-tile").count()) === 3, "under it: tonight, the next cooking day, and a way into Week");
await shot(veer, "first-open");

// 2. Tonight picked and approved, the next day approved: nothing about the day after appears.
const dish = (await db.query("select id from public.dishes where id = 'rajma' or true order by (id = 'rajma') desc limit 1")).rows[0].id;
await asVeer("select public.plan_meal($1, $2, 'dinner', $3)", [home, today.d, JSON.stringify([{ dish_id: dish }])]);
await asVeer("select public.confirm_day($1, $2)", [home, today.d]);
await home$();
// The cook's last visit was before this was picked, so the home checks tonight's ingredients itself.
ok((await dock.innerText()).includes("Check today's ingredients"), "today still comes first: check tonight's ingredients");
await shot(veer, "today-approved-check-it");
await dock.getByRole("button", { name: "Show the next thing" }).click();
ok((await dock.innerText()).includes(`${next.name}'s food`), `"Next" shows the second thing: ${next.name}'s food`);
await shot(veer, "second-thing-next-day");
await asVeer("select public.confirm_day($1, $2)", [home, next.d]);
await home$();
const body = await veer.locator("body").innerText();
ok(!body.includes(after.name), `with ${next.name} approved, Today says nothing about ${after.name}`);
ok(!(await dock.innerText()).includes("Pick"), "and never asks to pick a further day");
await shot(veer, "next-day-approved-no-further-day");

// 3. Tonight's ingredients checked at home: the headline turns calm and green.
// (Once the cook's visit time has passed, the next day's check falls to the family too, so both days are checked here.)
await db.query("update public.meals set checked_at = now(), checked_by = 'family' where household_id = $1 and date = any($2)", [home, [today.d, next.d]]);
await home$();
// Late in the evening Today asks whether dinner was cooked. "No" answers in red with a cross and an Undo; "Yes" in green.
if (await veer.getByText(/^Was .+ cooked\?$/).first().isVisible().catch(() => false)) {
  await dock.getByRole("button", { name: "No", exact: true }).click();
  await veer.locator(".needs-you.calm.no").waitFor();
  ok((await dock.innerText()).includes("marked as not cooked"), "not cooked is said in red, with a cross");
  await shot(veer, "not-cooked-red");
  await dock.getByRole("button", { name: "Undo" }).click();
  await dock.getByRole("button", { name: "Yes", exact: true }).click();
  await veer.locator(".needs-you.calm:not(.no)").waitFor();
  ok((await dock.innerText()).includes("marked as cooked"), "cooked is said in green");
  await dock.getByRole("button", { name: "Undo" }).waitFor({ state: "detached", timeout: 6000 });
  await home$();
}
await veer.locator(".needs-you.calm").waitFor();
ok((await dock.innerText()).includes("is sorted"), "nothing needs anyone: the bar is calm");
await shot(veer, "calm");
// The calm line is the page's headline, not a bar over it: it stays, and nothing covers the page.
await veer.waitForTimeout(3500);
ok(await veer.locator(".needs-you.calm h1").isVisible(), "the calm headline stays");
ok((await veer.locator(".needs-you .dock .btn").count()) === 0, "and asks for no tap");
// A tap on the row under the big card shows that meal in it.
await veer.locator(".nm-tile").nth(1).click();
ok((await veer.locator(".nm-kicker").innerText()).toLowerCase().startsWith(next.name.toLowerCase()), "a tap on the row shows that meal in the big card");
await shot(veer, "next-day-in-the-big-card");

// 4. Money: real payments and who paid. Veer types one in.
ok((await veer.locator(".sp-amount").innerText()) === "₹0", "the month starts at nothing");
await btn("+ Add").click();
await veer.locator(".sheet input").fill("240");
await veer.locator(".sheet").getByRole("button", { name: "Vegetables", exact: true }).click();
await shot(veer, "add-a-payment");
await veer.locator(".sheet").getByRole("button", { name: "Save", exact: true }).click();
await veer.locator(".sheet").waitFor({ state: "detached" });
await veer.waitForTimeout(600);
ok((await veer.locator(".sp-amount").innerText()) === "₹240", "what Veer typed in counts at once");
// Rohan joins; he paid a Zepto order through Sorted, and Veer paid the cook.
const rohan = (await db.query("insert into public.members (household_id, username, auth_user_ids, status) values ($1, 'Rohan', array[gen_random_uuid()], 'active') returning id", [home])).rows[0].id;
await db.query("insert into public.zepto_orders (household_id, zepto_order_id, status, total_paise, placed_by, placed_by_name, paid_at) values ($1, 'E2E-1', 'paid', 18250, $2, 'Rohan', now())", [home, rohan]);
const cook = (await db.query("select cook_id from public.links where household_id = $1 limit 1", [home])).rows[0].cook_id;
await db.query("insert into public.cook_payments (household_id, cook_id, month, amount_inr, method, paid_at, paid_by) values ($1, $2, date_trunc('month', private.today_ist())::date, 6000, 'upi', now(), $3)", [home, cook, me.id]);
await home$();
ok((await veer.locator(".sp-amount").innerText()) === "₹6,423", "Zepto orders and the cook's pay add themselves");
const chips = await veer.locator(".sp-chip").allInnerTexts();
ok(chips.length === 2 && chips[0].includes("You paid") && chips[0].includes("₹6,240") && chips[1].includes("Rohan paid") && chips[1].includes("₹183"), "each person's share shows");
await shot(veer, "money-who-paid");
await veer.locator(".sp-chip").first().click();
ok((await veer.locator(".sheet .item").count()) === 2, "a tap on a person lists what they paid");
ok((await veer.locator(".sheet").getByRole("button", { name: /Remove/ }).count()) === 1, "only the typed-in one can be removed");
await shot(veer, "what-one-person-paid");
await veer.keyboard.press("Escape");

// 5. The cook asks for something: it takes the bar, and opens as a sheet with Approve and Remove.
await db.query("insert into public.shopping_items (household_id, name, status, for_date, for_meals, source, added_by) values ($1, 'Paneer', 'out', $2, '{dinner}', 'cook', 'Rekha')", [home, next.d]);
await home$();
ok((await dock.innerText()).includes("Rekha asked for Paneer"), "what the cook asked for takes the bar");
await shot(veer, "cook-asked");
await dock.getByRole("button", { name: "See" }).click();
await veer.locator(".sheet").getByRole("button", { name: "Approve", exact: true }).waitFor();
await shot(veer, "cook-asked-sheet");
await veer.locator(".sheet").getByRole("button", { name: "Approve", exact: true }).click();
await veer.locator(".sheet").waitFor({ state: "detached" });
ok(!(await dock.innerText()).includes("asked for"), "approving it clears the bar and closes the sheet");

// Nothing from the old Today is left on the page.
const page = await veer.locator("body").innerText();
for (const gone of ["kcal", "Updates", "Share menu on WhatsApp", "Alert me on this phone", "at a glance"]) ok(!page.includes(gone), `no "${gone}" on Today`);
// A brand-new home's first plan is two days: Today also asks about the second one, for everyone at home.
await db.query("update public.households set created_at = now() where id = $1", [home]);
await home$();
ok((await veer.locator("body").innerText()).includes(after.name.slice(0, 3)), `a new home's first plan: Today also shows ${after.name}`);
// The ask for that day is one of the things waiting, behind "Next" if something else comes first.
let asked = false;
for (let k = 0; k < 5 && !asked; k++) {
  asked = (await dock.innerText()).includes(`${after.name}'s food`);
  if (!asked && (await dock.getByRole("button", { name: "Show the next thing" }).count())) await dock.getByRole("button", { name: "Show the next thing" }).click();
}
ok(asked, `and asks for ${after.name}'s food`);
await shot(veer, "first-time-two-days");
ok(errors.length === 0, `no page errors (${errors.join(" | ")})`);
console.log(`\nAll good. Screenshots in ${OUT}/`);
await db.end();
await browser.close();
