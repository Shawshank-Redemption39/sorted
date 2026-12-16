// Clicks through planning meals: Home, Pick meals, Week plan and thumbs up.
// Run after family-app.e2e.mjs (it uses the Sharma home that run sets up).
import { mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
mkdirSync("build/e2e-shots", { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const BASE = "http://localhost:5173";
const shot = (p, n) => p.screenshot({ path: `build/e2e-shots/${n}.png`, fullPage: true });
const psql = (sql) => execSync(`psql -h localhost -p 54329 -U postgres -d sorted_dev -Atc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
let page = null;
const step = (s) => console.log("•", s);
try {
  const code = psql("select house_code from households limit 1");
  const hh = psql("select id from households limit 1");
  // A fuller kitchen: palak bought 2 days ago should come first.
  psql(`insert into current_stock (household_id, item_id, count, gauge, bought_on, last_confirmed_at) values
    ('${hh}','spinach',null,85,(now() at time zone 'Asia/Kolkata')::date - 2, now()),
    ('${hh}','moong_dal',null,85,null, now()), ('${hh}','toor_dal',null,85,null, now()),
    ('${hh}','potato',8,null,null, now()), ('${hh}','onion',6,null,null, now()), ('${hh}','cauliflower',1,null,(now() at time zone 'Asia/Kolkata')::date, now())
    on conflict (household_id, item_id) do update set gauge = excluded.gauge, count = excluded.count, bought_on = excluded.bought_on`);
  psql(`update households set cutoff_mode = 'same_day' where id = '${hh}'`);

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const a = await ctx.newPage();
  page = a;
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(`${BASE}/join?code=${code}`);
  await a.getByLabel("Your name").fill("Priya");
  await a.getByRole("button", { name: "Ask to join" }).click();
  await a.getByText(/(morning|afternoon|evening), Priya ·/).waitFor({ timeout: 15000 });
  await a.getByText("Today's menu").first().waitFor();
  await a.getByText(/not picked/i).first().waitFor();
  await shot(a, "40-home-unplanned");
  step("home shows today's menu");

  // Pick a meal
  const pickBtn = a.getByRole("link", { name: /^Pick (lunch|dinner)$/ });
  const which = (await pickBtn.textContent()).replace("Pick ", "");
  await pickBtn.click();
  await a.getByText("From what's in your kitchen").waitFor();
  const first = a.locator(".dish-card").first();
  await first.getByText(/Uses the spinach before it spoils/).waitFor();
  step(`first suggestion for ${which}: ${(await first.locator("strong").textContent())}`);
  await shot(a, "41-pick");
  await first.locator(".dish-main").click();
  await a.locator(".dish-card").nth(1).locator(".dish-main").click();
  await a.getByRole("button", { name: "Roti", exact: true }).click();
  await a.getByRole("button", { name: "More", exact: true }).click(); // a guest
  await a.getByText(/3 dishes for 6/).waitFor();
  await shot(a, "42-pick-chosen");
  await a.getByRole("button", { name: /^Send to Rekha$/ }).click();
  await a.getByText(/^Sent to Rekha: /).waitFor();
  await shot(a, "43-pick-sent");
  step(await a.getByText(/^Sent to Rekha: /).textContent());
  step("cook message: " + psql(`select body from messages where type = 'menu' order by created_at desc limit 1`).replace(/\n/g, " / "));

  // Week plan
  await a.getByRole("link", { name: "Week plan" }).click();
  await a.getByText("This week").waitFor();
  await shot(a, "44-week");
  await a.getByRole("button", { name: "Suggest the rest of the week" }).click();
  await a.getByText(/Suggested · tap to change/).first().waitFor();
  await shot(a, "45-week-suggested");
  await a.getByRole("button", { name: "Keep all" }).click();
  await a.getByText(/Planned · goes to Rekha/).first().waitFor();
  step("week planned: " + psql(`select count(*) from meal_plans where household_id = '${hh}' and status = 'picked'`) + " meals");
  const dup = psql(`select count(*) from (select r.dish_id, mp.date from meal_plan_dishes md join meal_plans mp on mp.id = md.meal_plan_id join recipes r on r.id = md.recipe_id join dishes d on d.id = r.dish_id where md.household_id = '${hh}' and not ('side' = any(d.tags)) ) x join (select r.dish_id, mp.date from meal_plan_dishes md join meal_plans mp on mp.id = md.meal_plan_id join recipes r on r.id = md.recipe_id where md.household_id = '${hh}') y on x.dish_id = y.dish_id and x.date < y.date and y.date - x.date <= 3`);
  step(`repeats within 3 days: ${dup}`);
  await shot(a, "46-week-kept");

  // Last night's dinner, then rate it
  psql(`insert into meal_plans (household_id, date, meal, recipe_id, eaters, status, picked_by_kind) select '${hh}', (now() at time zone 'Asia/Kolkata')::date - 1, 'dinner', r.id, 4, 'sent_to_cook', 'cook' from recipes r where r.catalog_key = 'palak_paneer' on conflict do nothing`);
  psql(`insert into meal_plan_dishes (meal_plan_id, household_id, recipe_id) select id, household_id, recipe_id from meal_plans where household_id = '${hh}' and date = (now() at time zone 'Asia/Kolkata')::date - 1 on conflict do nothing`);
  await a.locator('.nav a[href="/"]').click();
  await a.getByText(/last night/i).waitFor();
  await shot(a, "47-home-rate");
  await a.getByRole("button", { name: "Liked it" }).click();
  await a.getByText(/suggest it more often/).waitFor();
  step("rated: " + psql(`select status || ' ' || rating from meal_plans where household_id = '${hh}' and date = (now() at time zone 'Asia/Kolkata')::date - 1`));
  step("palak paneer took stock: " + psql(`select count(*) from stock_changes where household_id = '${hh}' and reason = 'cooked'`) + " changes");
  await shot(a, "48-home-rated");
  console.log("PASS");
} catch (e) {
  console.log("FAIL", e.message);
  if (page) await shot(page, "99-failed");
} finally {
  console.log("console errors:", errors.length ? errors.join("\n") : "none");
  await browser.close();
}
