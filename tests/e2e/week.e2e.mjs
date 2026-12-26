// Week can be minimised to one day and opened again, and remembers it; and anyone adds a dish
// straight to the plan (food someone else approved goes to them to OK). Saves a screenshot of each.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots: build/e2e-shots/week/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/week";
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
await btn(priya, "Skip").click(); // the story
await priya.getByText("Set up my home").click();
await priya.locator("#home").fill("Sharma ghar");
await priya.locator("#name").fill("Priya");
await btn(priya, "Continue").click();
await btn(priya, "Skip").or(priya.getByText("Who eats at home?")).first().waitFor();
if (await btn(priya, "Skip").isVisible()) await btn(priya, "Skip").click();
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
await priya.locator("#carr").fill("10:30");
await priya.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
for (const m of ["Lunch", "Dinner"]) await priya.getByRole("button", { name: m, exact: true }).click();
await btn(priya, "Next").click();
await btn(priya, "Yes, that's right").click();
await priya.getByRole("button", { name: "Send link later" }).click();
await priya.getByText("You're set.").waitFor();
await priya.waitForTimeout(1500); // Sorted fills in its suggestions
await priya.locator(".dock .btn").click(); // "Plan Tue and Wed" opens Today
// First-day prompts ("Who else is in your home?", "Connect Zepto"): later.
for (let k = 0; k < 4; k++) await priya.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

const home = (await db.query("select id from public.households where name = 'Sharma ghar' order by created_at desc limit 1")).rows[0].id;
const me = (await db.query("select id from public.members where household_id = $1 and username = 'Priya'", [home])).rows[0].id;
const tomorrow = (await db.query("select (private.today_ist() + 1)::text as d")).rows[0].d;
const dinner = async () => (await db.query("select d.name from public.meal_dishes d join public.meals m on m.id = d.meal_id where m.household_id = $1 and m.date = $2 and m.meal = 'dinner' order by d.position", [home, tomorrow])).rows.map((r) => r.name);
await priya.goto(`${APP}/week`);
const days = priya.locator(".week-day");
await days.first().waitFor();
await shot(priya, "all-days");
const all = await days.count();
const strip = priya.locator("a.wpill:not(.past)");
ok(all === (await strip.count()), "opens with every day still ahead this week");

// "For 4" under a meal opens who eats that one: a guest more, saved, and the count follows.
for (const round of [1, 2]) {
  await priya.locator(`#day-${tomorrow}`).getByRole("button", { name: /^Who's eating/ }).last().click();
  const sheet = priya.locator(".sheet");
  await sheet.getByText(/^Who's eating/).waitFor();
  if (round === 1) {
    await shot(priya, "whos-eating", false);
    await sheet.getByRole("button", { name: "More" }).click();
    await sheet.getByRole("button", { name: "Done, cook for 5" }).click();
  } else {
    await sheet.getByRole("button", { name: "Fewer" }).click();
    await sheet.getByRole("button", { name: "Done, cook for 4" }).click();
  }
  await sheet.waitFor({ state: "detached" });
  await priya.locator(`#day-${tomorrow}`).getByRole("button", { name: /^Who's eating/ }).last().getByText(round === 1 ? "For 5" : "For 4").waitFor();
  ok(true, round === 1 ? "one guest more: for 5" : "and back to 4");
}

// Away for a few days: one go marks every meal, each day says so, and "Not going after all" undoes it.
{
  const d = (n) => db.query(`select (private.today_ist() + ${n})::text as d`).then((r) => r.rows[0].d);
  const [from, back] = [await d(1), await d(4)];
  await priya.getByRole("button", { name: "Someone away for a few days?" }).click();
  const sheet = priya.locator(".sheet");
  await sheet.getByRole("group", { name: "First day away" }).locator(".day").nth(1).click(); // from tomorrow
  await sheet.getByRole("group", { name: "Back on" }).locator(".day").nth(2).click(); // back on the fourth day from today
  ok((await sheet.locator(".line").innerText()).includes("for 3 days"), "the form says how long: 3 days");
  ok((await sheet.getByRole("button", { name: "Done", exact: true }).count()) === 0, "one main button on the several-days form");
  await shot(priya, "away-form", false);
  await sheet.getByRole("button", { name: "Mark away", exact: true }).click();
  await priya.getByText(/You are marked away till/).waitFor();
  const outs = (await db.query("select count(*)::int as n from public.meal_notes where household_id = $1 and kind = 'out' and date >= $2 and date < $3", [home, from, back])).rows[0].n;
  ok(outs === 6, "saved: out of lunch and dinner for three days");
  ok((await sheet.count()) === 0, "the sheet closes back to Week after Mark away");
  const line = priya.getByRole("button", { name: /You are away/ });
  await line.waitFor();
  ok((await line.count()) === 1, "being away is said once, above the days");
  await shot(priya, "away-on-the-day");
  await line.click();
  await priya.locator(".sheet").getByRole("button", { name: "Not going after all" }).click();
  await priya.getByText("You are back in every meal").waitFor();
  ok((await priya.getByRole("button", { name: /You are away/ }).count()) === 0, "undone: no day says away any more");
  ok((await db.query("select count(*)::int as n from public.meal_notes where household_id = $1 and kind = 'out'", [home])).rows[0].n === 0, "and nobody is out of any meal");
}

// Minimise: one day, and the strip picks which.
await btn(priya, "Minimise").click();
ok((await days.count()) === 1, "minimised: one day");
await shot(priya, "minimised");
if (all > 1) {
  await strip.nth(1).click();
  ok((await days.count()) === 1 && (await priya.locator(`#day-${tomorrow}`).count()) === 1, "a tap on the strip shows that day");
  await shot(priya, "minimised-another-day");
}
await priya.reload();
await days.first().waitFor();
ok((await days.count()) === 1, "stays minimised after a reload");
await btn(priya, "Next week").click();
ok((await days.count()) === 1, "next week is minimised too");
await priya.getByRole("button", { name: "This week", exact: true }).click();
await btn(priya, "Show all days").click();
ok((await days.count()) === all, "every day is back");

// Anyone adds a dish: straight in, on top of what is planned.
const before = await dinner();
ok((await priya.getByText("Suggestions from home").count()) === 0, "no suggestion step");
ok((await priya.getByText("Looks good").count()) === 0, "no Looks good card");
await btn(priya, "Add a dish").click();
await priya.locator(".sheet input").fill("chole");
await shot(priya, "add-a-dish", false);
await priya.locator(".sheet .dish:not([disabled])").first().click();
await priya.getByText(/^✓ .* is in /).waitFor();
await shot(priya, "dish-added");
const after = await dinner();
ok(after.length === before.length + 1 && before.every((x, i) => after[i] === x), `added after what was planned: ${after.join(", ")}`);
await btn(priya, "Add a dish").click();
await priya.locator(".sheet input").fill(after.at(-1));
ok(await priya.locator(".sheet .dish").first().isDisabled(), "a dish already in the meal can't be added twice");
await priya.keyboard.press("Escape");

// Dinner approved by someone else at home: the dish goes to them, and the meal stays as it is.
const rohan = (await db.query("insert into public.members (household_id, username, status) values ($1, 'Rohan', 'active') returning id", [home])).rows[0].id;
await db.query("update public.meals set approved_by = $2, approved_at = now(), suggested = false where household_id = $1 and date = $3 and meal = 'dinner'", [home, rohan, tomorrow]);
await priya.reload();
await days.first().waitFor();
await btn(priya, "Add a dish").click();
await priya.getByText("Rohan approved this meal").waitFor();
await priya.locator(".sheet input").fill("aloo");
await priya.locator(".sheet .dish:not([disabled])").first().click();
await priya.getByText(/^✓ Asked Rohan to add/).waitFor();
await shot(priya, "asked-the-approver");
ok((await dinner()).join() === after.join(), "the approved dinner did not change");
const ask = (await db.query("select names from public.meal_change_requests where household_id = $1 and status = 'open'", [home])).rows;
ok(ask.length === 1 && ask[0].names.length === after.length + 1, "Rohan has one request, with the dish added");

console.log(errors.length ? `PAGE ERRORS:\n${errors.join("\n")}` : "no page errors");
await browser.close();
await db.end();
if (errors.length) process.exit(1);
