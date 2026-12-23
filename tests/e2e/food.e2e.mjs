// The food estimates and the "out or away" choices, in a phone-sized browser: the pick screen
// (Eating out / We're away at the top), Week (out, late or guests first), a dish with
// amounts and a plate's calories and cost, "What we ate" for the last 7 days, and Money's
// weekly food budget. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/food/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/food";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const ok = (cond, what) => {
  if (!cond) throw new Error(`Expected: ${what}`);
  console.log(`ok  ${what}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
let n = 0;
const shot = async (name, full = true) => {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full });
};
const click = (text) => page.getByRole("button", { name: text, exact: false }).first().click();

await page.goto(APP);
await page.getByText("Set up my home").click();
await page.fill("#home", "Iyer ghar");
await page.fill("#name", "Meera");
await click("Continue");
await click("Skip"); // the story
await page.getByText("Who eats at home?").waitFor();
await click("Next");
await page.getByText("How does your home eat?").waitFor();
await click("Next");
const tiles = page.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await click("Next");
await page.fill("#cname", "Lakshmi");
await page.fill("#cphone", "98000 00091");
await page.fill("#carr", "10:30");
for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
await click("Next");
await click("Yes, that's right");
await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await page.waitForURL(/tour/);
await page.getByText("You're set.").waitFor();
await page.locator(".dock .btn").click(); // "Plan Thu and Fri" opens Today
await page.waitForURL(APP + "/");
// The phone saves its copy of the screens at most once a second; a reload sooner opens the copy
// from before the cook step, and the app goes back to setup.
await page.waitForTimeout(1500);
const home = (await db.query("select id from public.households where name = 'Iyer ghar' order by created_at desc limit 1")).rows[0].id;
await db.query("update public.members set tour_seen_at = now() where household_id = $1", [home]);

// The last six days, eaten (written straight into the database, as if planned and cooked then).
const plan = [
  ["dal_tadka", "roti"], ["rajma", "plain_rice"], ["aloo_gobi", "roti"], ["chole", "jeera_rice"],
  ["palak_paneer", "roti"], ["lauki_sabzi", "roti"], ["sambar_rice", "potato_fry"], ["veg_pulao", "raita"],
  ["bhindi_masala", "roti"], ["matar_paneer", "roti"], ["khichdi"], ["egg_curry", "plain_rice"],
];
let k = 0;
for (let back = 6; back >= 1; back--) {
  for (const meal of ["lunch", "dinner"]) {
    const dishes = plan[k++ % plan.length];
    const m = await db.query(
      "insert into public.meals (household_id, date, meal, picked_at, started_at, cooked_at) values ($1, (now() at time zone 'Asia/Kolkata')::date - $2::int, $3, now(), now(), now()) on conflict (household_id, date, meal) do update set cooked_at = now() returning id",
      [home, back, meal],
    );
    await db.query("delete from public.meal_dishes where meal_id = $1", [m.rows[0].id]);
    for (const [i, d] of dishes.entries())
      await db.query("insert into public.meal_dishes (meal_id, position, dish_id, name) select $1, $2, id, name from public.dishes where id = $3", [m.rows[0].id, i, d]);
  }
}
await db.query("update public.households set food_budget_week_inr = 3000 where id = $1", [home]);
// Those meals went straight into the database; drop the copy of the screens the phone kept from
// before (kept up to a minute), so Today's glance reads them.
await page.evaluate(() => localStorage.removeItem("sorted-screens"));

// Pick: not cooking? sits at the top, above the dishes.
await page.goto(`${APP}/pick`);
await page.getByText("Rajma", { exact: true }).waitFor();
const out = await page.getByText("Eating out").boundingBox();
const firstDish = await page.getByText("Rajma", { exact: true }).boundingBox();
ok(out.y < firstDish.y, "Eating out sits above the list of dishes");
ok(out.y + out.height < 844 * 0.45, "Eating out is in the top half of the phone screen, no scrolling");
// Staples: one tap each, no typing.
// Setup now fills each day with Sorted's idea; take it off the plate first, so the plate starts empty.
for (let k = 0; k < 6 && (await page.getByRole("button", { name: /^Take .+ off$/ }).count()); k++) await page.getByRole("button", { name: /^Take .+ off$/ }).first().click();
const staple = await page.getByRole("button", { name: "+ Rice" }).boundingBox();
ok(staple && staple.y < firstDish.y, "Rice, roti and dal are one-tap chips above the dishes");
await page.getByRole("button", { name: "+ Roti" }).click();
await page.getByRole("button", { name: "+ Dal" }).click();
ok(await page.getByRole("button", { name: "Take Roti off" }).isVisible(), "Tapping Roti adds it to the meal");
ok(await page.getByRole("button", { name: "Take Dal tadka off" }).isVisible(), "Tapping Dal adds dal tadka to the meal");
await shot("pick-staples", false);
await page.getByRole("button", { name: "✓ Roti" }).click();
await page.getByRole("button", { name: "✓ Dal" }).click();
ok(!(await page.getByRole("button", { name: "Take Roti off" }).isVisible()), "Tapping Roti again takes it off");
await page.getByPlaceholder(/Search dishes/).fill("chawal");
await page.getByText("Steamed rice", { exact: true }).waitFor();
ok(true, "Searching chawal finds steamed rice");
await page.getByPlaceholder(/Search dishes/).fill("");
await shot("pick-top", false);
await page.getByText("Rajma", { exact: true }).click();
await page.getByText("Jeera rice", { exact: true }).first().click();
await page.getByRole("button", { name: /^Save / }).click();
await page.waitForTimeout(1000);

await page.goto(`${APP}/week`);
await page.waitForTimeout(800);
const notes = await page.getByText("Out, late or guests?").boundingBox();
const firstDay = await page.locator("[id^='day-']").first().boundingBox();
ok(notes.y < firstDay.y, "out, late or guests comes first on Week");
await shot("week-top", false);

// A dish: amounts for the people eating, and a plate's calories and cost.
const meal = (await db.query("select m.id from public.meals m join public.meal_dishes d on d.meal_id = m.id where m.household_id = $1 and d.dish_id = 'rajma' and m.cooked_at is null order by m.date limit 1", [home])).rows[0];
await page.goto(`${APP}/dish/${meal.id}/0`);
await page.getByText(/kcal/).first().waitFor();
await shot("dish");
await page.getByRole("button", { name: "Leave out" }).nth(1).click();
await page.waitForTimeout(500);
ok(await page.getByText(/^was /i).isVisible(), "leaving something out shows the new plate against the old");
await shot("dish-changed");

await page.goto(`${APP}/eat`);
await page.getByText("Calories a day, per person").waitFor();
await shot("what-we-ate");

await page.goto(`${APP}/money`);
await page.getByText("Food this week").waitFor();
await shot("money-food-week");

await page.goto(`${APP}/`);
await page.getByText("This week at a glance").waitFor();
await page.getByText(/kcal a day, goal/).waitFor();
ok(await page.getByText(/of ₹3,000 budget/).isVisible(), "Today shows food spend against the budget");
// (Calories a plate on Today were taken off on 21 Dec, in #48; the dish screen still shows them.)
await shot("today");
await page.getByText("This week at a glance").scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -20));
await shot("today-glance", false);
await page.goto(`${APP}/eat`);
await page.getByText("How Sorted works this out").scrollIntoViewIfNeeded();
await shot("what-we-ate-how");

await browser.close();
await db.end();
console.log(`Saved ${n} screenshots in ${OUT}`);
