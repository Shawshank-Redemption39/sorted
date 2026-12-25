// Visits every screen on both sides at phone size and takes two pictures of each: the top, and
// scrolled to the very end. At the end of each page it checks that nothing sits under the floating
// bottom button (.dock, or the older .bottom-bar). Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
// Screenshots go to build/e2e-shots/screens/.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/screens";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const tsx = (...args) => execFileSync("npx", ["tsx", ...args], { encoding: "utf8" });

const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" };
const problems = [];
let n = 0;
const SIZES = [["small-phone", 320, 568], ["tall-phone", 430, 932], ["tablet", 820, 1180], ["desktop", 1366, 800]];
/** The same screens at other sizes: a small phone, a big phone, a tablet and a laptop. */
async function sizes(page, routes) {
  for (const [label, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [path, name] of routes) {
      await page.goto(APP + path);
      await screen(page, `${name}-${label}`);
    }
  }
  await page.setViewportSize(phone.viewport);
}

/** Top and end of the page, and the check that the last thing on the page clears the bars. */
async function screen(page, name) {
  await page.waitForTimeout(900);
  const id = String(++n).padStart(2, "0");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/${id}-${name}.png` });
  const tall = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 4);
  if (tall) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${id}-${name}-end.png` });
  }
  const bad = await page.evaluate(() => {
    const fixed = [...document.querySelectorAll(".nav, .bottom-bar, .dock")].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
    if (!fixed.length) return null;
    const top = Math.min(...fixed.map((r) => r.top));
    const skip = (e) => e.closest(".nav, .bottom-bar, .dock, .toast, .sheet, .sheet-back");
    let worst = null;
    for (const e of document.querySelectorAll(".page *")) {
      if (skip(e) || e.children.length) continue;
      const r = e.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      if (r.bottom > top - 2 && (!worst || r.bottom > worst.bottom)) worst = { bottom: r.bottom, text: (e.textContent || e.tagName).trim().slice(0, 40) };
    }
    return worst && { ...worst, barTop: top };
  });
  // One bar at the bottom, never two: no tab bar any more (it is hidden), and at most one floating
  // button bar (.dock or .bottom-bar) on a screen.
  const twoBars = await page.evaluate(() => {
    const seen = (q) => [...document.querySelectorAll(q)].filter((e) => e.getBoundingClientRect().height > 0).length;
    return seen(".nav") > 0 || seen(".dock, .bottom-bar") > 1;
  });
  if (twoBars) problems.push(`${name}: two bars at the bottom (a tab bar, or two floating button bars)`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (wide) problems.push(`${name}: wider than the screen, it scrolls sideways`);
  if (bad) problems.push(`${name}: "${bad.text}" ends at ${Math.round(bad.bottom)}px, under a bar that starts at ${Math.round(bad.barTop)}px`);
  console.log(`${bad || wide || twoBars ? "XX" : "ok"}  ${name}`);
}

// Signed out.
{
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  await page.goto(APP);
  await screen(page, "story");
  await page.getByRole("button", { name: "Skip" }).click();
  await screen(page, "welcome");
  await sizes(page, [["/", "welcome"]]);
  await page.getByText("Join my family's home").click().catch(() => page.goto(`${APP}/join`));
  await screen(page, "join");
  await page.goto(APP);
  await page.getByText("Set up my home").click();
  await screen(page, "create-home");
  await page.fill("#home", "Kapoor ghar");
  await page.fill("#name", "Veer");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("Who eats at home?").waitFor();
  await screen(page, "setup-who-eats");
  await page.getByRole("button", { name: /^Next/ }).click();
  await page.getByText("How does your home eat?").waitFor();
  await screen(page, "setup-taste");
  await page.getByRole("button", { name: /^Next/ }).click();
  const tiles = page.locator(".plate-pick.three .pp");
  await tiles.first().waitFor();
  for (let k = 0; k < 4; k++) await tiles.nth(k).click();
  await screen(page, "setup-dishes");
  await page.getByRole("button", { name: /^Next/ }).click();
  await page.locator("#cname").waitFor();
  await screen(page, "setup-cook");
  await page.fill("#cname", "Sunita");
  await page.fill("#cphone", "98000 00077");
  await page.fill("#carr", "10:00");
  await page.getByRole("button", { name: "Sun", exact: true }).click(); // Sunday is off unless told otherwise; here every day is a cooking day, so this runs the same any day of the week
  for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
  await page.getByRole("button", { name: /^Next/ }).click();
  await screen(page, "setup-confirm");
  await page.getByRole("button", { name: "Yes, that's right" }).click();
  await page.getByText("Send Sunita the link").waitFor();
  await screen(page, "setup-link");
  await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
  await page.getByText("You're set.").waitFor();
  await screen(page, "tour-1");
  await page.locator(".dock .btn").click();
  await page.waitForURL(APP + "/");
  for (let k = 0; k < 4; k++) await page.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});
  await page.goto(`${APP}/start-cook`);
  await screen(page, "show-cook");
  await page.getByRole("button", { name: "Done" }).click().catch(() => {});
  await page.waitForURL(APP + "/");

  // Some food and a list, so screens are not empty.
  const home = (await db.query("select id from public.households where name = 'Kapoor ghar' order by created_at desc limit 1")).rows[0].id;
  await db.query("update public.links set consent_at = now(), created_at = now() - interval '45 days', monthly_pay_inr = 6000 where household_id = $1", [home]);
  await db.query("update public.cooks set upi_id = 'sunita@okaxis' where id in (select cook_id from public.links where household_id = $1)", [home]);
  await page.goto(`${APP}/pick`);
  await screen(page, "pick");
  await page.getByText("Rajma", { exact: true }).click();
  await page.getByText("Jeera rice", { exact: true }).first().click();
  await screen(page, "pick-chosen");
  await page.getByRole("button", { name: /^Save / }).click();
  // When the cook won't check a meal, saving the day's last meal leads straight to "is there
  // enough at home?", with how much of each thing the food needs.
  await page.waitForTimeout(800);
  // One-tap staples for tonight.
  await page.goto(`${APP}/pick/${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)}/dinner`);
  await page.getByRole("button", { name: "+ Roti" }).click();
  await page.getByRole("button", { name: "+ Rice" }).click();
  // Who is eating and how spicy: tap the one family member off, add two guests, choose Mild.
  await page.getByText("Cooking for 4").waitFor();
  await page.locator(".person").first().click();
  await page.getByText("Cooking for 3").waitFor();
  await page.locator(".eating").getByRole("button", { name: "More" }).click();
  await page.getByText("Cooking for 4").waitFor();
  await page.locator(".eating").getByRole("button", { name: "More" }).click();
  await page.getByText("Cooking for 5").waitFor();
  await page.getByRole("button", { name: "Mild" }).click();
  await screen(page, "pick-staples-today");
  await page.getByRole("button", { name: /^Save / }).click();
  await page.waitForURL(/\/check\//);
  {
    const saved = (await db.query("select spice, private.people_for(household_id, date, meal) as people from public.meals where household_id = $1 and date = private.today_ist() and meal = 'dinner'", [home])).rows[0];
    if (saved?.spice !== "mild" || saved?.people !== 5) problems.push(`pick: spice and people saved as ${JSON.stringify(saved)}, expected mild for 5`);
    console.log("ok  who-eats-and-spice");
  }
  await page.getByText(/about .+ needed/i).first().waitFor(); // "About 2 cups needed"
  await screen(page, "check-staples-today");
  await page.waitForTimeout(300);

  for (const [path, name] of [["/", "today"], ["/week", "week"], ["/groceries", "groceries"], ["/more", "more"], ["/house", "house"], ["/at-home", "at-home"], ["/list", "list"], ["/zepto", "zepto"], ["/money", "money"], ["/settings", "settings"], ["/settings/cook", "settings-cook"]]) {
    await page.goto(APP + path);
    await screen(page, name);
  }
  // Signing out asks first.
  await page.goto(`${APP}/settings`);
  await page.getByRole("button", { name: "Sign out on this phone" }).click();
  await screen(page, "settings-sign-out-asks");
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  // Feedback: holding a blank part of the screen for three seconds opens the pop-up; a short
  // press or holding a button does not.
  await page.goto(`${APP}/week`);
  await page.waitForTimeout(600);
  const hold = async (x, y, ms) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(ms);
  };
  const popup = page.getByRole("heading", { name: "Tell us what you think" });
  await hold(6, 300, 1000);
  await page.mouse.up();
  await page.waitForTimeout(2500);
  if (await popup.isVisible()) problems.push("feedback: a one-second press opened the pop-up");
  // No tab bar any more: hold a round button at the top instead (Week's orange Back).
  const topButton = await page.locator(".circle, .back").first().boundingBox();
  await hold(topButton.x + topButton.width / 2, topButton.y + topButton.height / 2, 3300);
  if (await popup.isVisible()) problems.push("feedback: holding a top button opened the pop-up");
  await page.mouse.up();
  await page.goto(`${APP}/week`);
  await page.waitForTimeout(600);
  await hold(6, 300, 1500);
  await page.screenshot({ path: `${OUT}/feedback-1-keep-holding.png` });
  await page.waitForTimeout(1900);
  await page.mouse.up();
  if (!(await popup.isVisible())) problems.push("feedback: holding a blank part for three seconds did not open the pop-up");
  await page.screenshot({ path: `${OUT}/feedback-2-popup.png` });
  await page.getByRole("button", { name: "Type instead" }).click();
  await page.fill("#fb", "The week is easy to read");
  await page.screenshot({ path: `${OUT}/feedback-3-written.png` });
  await page.getByRole("button", { name: "Send feedback" }).click();
  await page.getByText("Thanks. Your feedback was sent.").waitFor();
  await page.screenshot({ path: `${OUT}/feedback-4-sent.png` });
  const sent = (await db.query("select screen, message from public.app_feedback where household_id = $1", [home])).rows;
  if (sent.length !== 1 || sent[0].screen !== "/week" || sent[0].message !== "The week is easy to read") problems.push(`feedback: saved ${JSON.stringify(sent)}`);
  console.log("ok  feedback");
  await sizes(page, [["/", "today"], ["/week", "week"], ["/money", "money"], ["/pick", "pick"]]);
  const meal = (await db.query("select id from public.meals where household_id = $1 order by date limit 1", [home])).rows[0];
  if (meal) {
    await page.goto(`${APP}/dish/${meal.id}/0`);
    await screen(page, "dish");
  }
  const date = (await db.query("select date::text from public.meals where household_id = $1 order by date limit 1", [home])).rows[0]?.date;
  if (date) {
    await page.goto(`${APP}/check/${date}`);
    await screen(page, "check-day");
  }
  // The cook's gender: not said by default ("their"), and the words follow what the home picks.
  const body = async (path) => {
    await page.goto(APP + path);
    await page.waitForTimeout(700);
    return page.locator("body").innerText();
  };
  await db.query("update public.cooks set upi_id = null where id in (select cook_id from public.links where household_id = $1)", [home]);
  let money = await body("/money");
  if (!/hasn't added their UPI ID yet\. They can add it in the Hisaab tab/.test(money)) problems.push("money: a cook with no gender set should read 'their'");
  if (/\b(she|her|he|his|him)\b/i.test(money)) problems.push("money: a gendered word shows for a cook with no gender set");
  await screen(page, "money-cook-not-said");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Man", exact: true }).click();
  await screen(page, "settings-cook-gender");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/house`);
  money = await body("/money");
  if (!/hasn't added his UPI ID yet\. He can add it in the Hisaab tab/.test(money)) problems.push("money: after choosing Man the words should read 'his' and 'He'");
  await screen(page, "money-cook-man");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Woman", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/house`);
  money = await body("/money");
  if (!/hasn't added her UPI ID yet\. She can add it in the Hisaab tab/.test(money)) problems.push("money: after choosing Woman the words should read 'her' and 'She'");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Not said", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/house`);
  await ctx.close();
}

// The cook's side.
{
  const COOK = "+919800000011";
  const cook = (text) => tsx("tests/e2e/cook-says.ts", COOK, text);
  tsx("tests/e2e/cook-seed.ts");
  cook("Sharma");
  cook("Haan");
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  await page.goto(`${APP}/cook`);
  await screen(page, "cook-login");
  const link = cook("Login").match(/http\S+#cook-login=[0-9a-f]+/)?.[0];
  await page.goto(link);
  await page.getByText("Aaj kya banana hai?").waitFor();
  for (const [path, name] of [["/cook", "cook-aaj"], ["/cook/kal", "cook-kal"], ["/cook/ghar", "cook-mere-ghar"], ["/cook/hisaab", "cook-hisaab"], ["/cook/settings", "cook-settings"], ["/cook/leave", "cook-leave"]]) {
    await page.goto(APP + path);
    await screen(page, name);
  }
  await sizes(page, [["/cook", "cook-aaj"], ["/cook/hisaab", "cook-hisaab"]]);
  await page.goto(`${APP}/cook`);
  const job = page.locator("a.aaj-plate, a.cook-meal").first();
  if (await job.isVisible().catch(() => false)) {
    await job.click();
    await screen(page, "cook-meal");
  }
  await ctx.close();
}

await browser.close();
await db.end();
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join("\n")}` : "\nNothing sits under a bar and no screen has two bars.");
process.exit(problems.length ? 1 : 0);
