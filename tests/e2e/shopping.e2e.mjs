// Clicks through step 5: the shopping list, ticking bought, prices, spending, alerts,
// the weekly check and pausing for travel. Run after family-app and planning.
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
  psql(`update households set week_budget_inr = 3000 where id = '${hh}'`);
  psql(`update members set role = 'admin' where household_id = '${hh}' and username = 'Priya'`);
  // Milk nearly gone, atta running out.
  psql(`insert into current_stock (household_id, item_id, count, gauge, last_confirmed_at) values
    ('${hh}','milk',1,null, now()), ('${hh}','atta',null,20, now())
    on conflict (household_id, item_id) do update set gauge = excluded.gauge, count = excluded.count, last_confirmed_at = now()`);

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const a = await ctx.newPage();
  page = a;
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(`${BASE}/join?code=${code}`);
  await a.getByLabel("Your name").fill("Priya");
  await a.getByRole("button", { name: "Ask to join" }).click();
  await a.getByText(/(morning|afternoon|evening), Priya ·/).waitFor({ timeout: 15000 });
  await a.getByText("This week").waitFor();
  await shot(a, "50-home-budget");

  // The list
  await a.locator('.nav a[href="/list"]').click();
  await a.getByRole("heading", { name: "Shopping list" }).waitFor();
  await a.getByText("Running low").waitFor({ timeout: 15000 });
  await a.getByText(/^Daily$/).waitFor();
  await a.getByText(/^About ₹/).waitFor();
  step("list: " + psql(`select source||':'||coalesce(item_id, custom_name) from shopping_items where household_id = '${hh}' and not bought order by created_at`).replace(/\n/g, ", "));
  step("budget line: " + (await a.locator(".card").first().innerText()).replace(/\n/g, " / "));
  await shot(a, "51-list");

  // Tick atta as bought, add the price
  await a.getByRole("button", { name: /^Bought Wheat flour/ }).click();
  await a.getByText(/is in the kitchen now/).waitFor();
  await a.getByRole("button", { name: "Add price" }).click();
  await a.getByPlaceholder("₹").fill("280");
  await a.getByRole("button", { name: "Save price" }).click();
  await a.getByText("Paid ₹280").waitFor();
  step("atta in kitchen: gauge " + psql(`select gauge from current_stock where household_id = '${hh}' and item_id = 'atta'`));
  await shot(a, "52-list-ticked");

  // Add something by hand
  await a.getByRole("button", { name: "+ Add something" }).click();
  await a.getByPlaceholder(/dhaniya/).fill("Birthday candles");
  await a.getByRole("button", { name: "Add", exact: true }).click();
  await a.getByText("Added by you").waitFor();
  await a.getByText("Birthday candles").waitFor();

  // Log spending past 80% of the budget
  await a.getByRole("button", { name: "Log what you spent" }).click();
  await a.getByLabel("Amount").fill("2600");
  await a.getByRole("button", { name: "Zepto" }).click();
  await shot(a, "53-log-spend");
  await a.getByRole("button", { name: "Save", exact: true }).click();
  await a.getByText("₹400 left this week").waitFor();
  step("budget after spend: " + (await a.locator(".card").first().innerText()).replace(/\n/g, " / "));
  await shot(a, "54-list-after-spend");

  // Copy for grocery app
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  await a.getByRole("button", { name: "Copy for grocery app" }).click();
  await a.getByText(/^Copied/).waitFor();
  step("copied: " + (await a.evaluate(() => navigator.clipboard.readText())).replace(/\n/g, " / "));

  // Alerts on Home
  await a.locator('.nav a[href="/"]').click();
  await a.getByRole("button", { name: /Alerts, 1 new/ }).waitFor({ timeout: 15000 });
  await shot(a, "55-home-bell");
  await a.getByRole("button", { name: /Alerts/ }).click();
  await a.getByText("Most of this week's budget is used").waitFor();
  await shot(a, "56-alerts");
  await a.keyboard.press("Escape");
  await a.getByRole("button", { name: "Alerts", exact: true }).waitFor();
  step("bell cleared after opening");

  // Weekly check
  await a.goto(`${BASE}/check`);
  await a.getByText("Quick kitchen check").waitFor();
  await shot(a, "57-weekly-check");
  await a.getByRole("button", { name: "All still right" }).click();
  await a.waitForURL(/\/kitchen/);
  step("weekly check saved: " + psql(`select count(*) from stock_changes where household_id = '${hh}' and reason = 'weekly_check'`) + " items confirmed");

  // Pause for travel
  await a.goto(`${BASE}/settings`);
  await a.getByText("Going away").waitFor();
  const back = psql("select ((now() at time zone 'Asia/Kolkata')::date + 4)::text");
  await a.getByLabel("Back on").fill(back);
  await a.getByRole("button", { name: "Pause until then" }).click();
  await a.getByText(/^Paused until/).waitFor();
  await shot(a, "58-settings-paused");
  step("cook told: " + psql(`select body from messages where household_id = '${hh}' and direction = 'out' order by created_at desc limit 1`));
  await a.getByRole("button", { name: "We're back, start again" }).click();
  await a.getByRole("button", { name: "Pause until then" }).waitFor();
  step("home: " + psql(`select status from households where id = '${hh}'`));
  await a.getByText("Delete this home").scrollIntoViewIfNeeded();
  await shot(a, "59-settings-bottom");

  console.log(errors.length ? "console errors:\n" + errors.join("\n") : "console errors: none");
  console.log("PASS");
} catch (e) {
  console.log("FAIL", e.message);
  if (page) await shot(page, "99-failed").catch(() => {});
  console.log(errors.length ? "console errors:\n" + errors.join("\n") : "console errors: none");
  process.exitCode = 1;
} finally {
  await browser.close();
}
