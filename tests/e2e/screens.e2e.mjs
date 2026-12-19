// Visits every screen on both sides at phone size and takes two pictures of each: the top, and
// scrolled to the very end. At the end of each page it checks that nothing sits under the bottom
// bar or under fixed bottom buttons. Needs: pnpm db:local, pnpm dev:stack, the web app on :5173.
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
    const fixed = [...document.querySelectorAll(".nav, .bottom-bar")].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
    if (!fixed.length) return null;
    const top = Math.min(...fixed.map((r) => r.top));
    const skip = (e) => e.closest(".nav, .bottom-bar, .toast, .sheet, .sheet-back");
    let worst = null;
    for (const e of document.querySelectorAll(".page *")) {
      if (skip(e) || e.children.length) continue;
      const r = e.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      if (r.bottom > top - 2 && (!worst || r.bottom > worst.bottom)) worst = { bottom: r.bottom, text: (e.textContent || e.tagName).trim().slice(0, 40) };
    }
    return worst && { ...worst, barTop: top };
  });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (wide) problems.push(`${name}: wider than the screen, it scrolls sideways`);
  if (bad) problems.push(`${name}: "${bad.text}" ends at ${Math.round(bad.bottom)}px, under a bar that starts at ${Math.round(bad.barTop)}px`);
  console.log(`${bad || wide ? "XX" : "ok"}  ${name}`);
}

// Signed out.
{
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  await page.goto(APP);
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
  await page.waitForURL(/setup\/1/);
  await screen(page, "setup-who-eats");
  await page.getByRole("button", { name: "Next: your cook" }).click();
  await page.waitForURL(/setup\/2/);
  await screen(page, "setup-cook");
  await page.fill("#cname", "Sunita");
  await page.fill("#cphone", "98000 00077");
  await page.fill("#carr", "10:00");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await screen(page, "setup-confirm");
  await page.getByRole("button", { name: "Yes, that's right" }).click();
  await page.waitForURL(/tour/);
  for (let i = 0; i < 4; i++) {
    await screen(page, `tour-${i + 1}`);
    const next = page.getByRole("button", { name: /^Next/ }).first();
    if (!(await next.isVisible().catch(() => false))) break;
    await next.click();
  }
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
  await page.waitForTimeout(800);

  for (const [path, name] of [["/", "today"], ["/week", "week"], ["/groceries", "groceries"], ["/kitchen", "kitchen"], ["/list", "list"], ["/zepto", "zepto"], ["/money", "money"], ["/eat", "what-we-ate"], ["/settings", "settings"], ["/settings/cook", "settings-cook"]]) {
    await page.goto(APP + path);
    await screen(page, name);
  }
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
  if (!/hasn't added their UPI ID yet\. They can add it in their Hisaab/.test(money)) problems.push("money: a cook with no gender set should read 'their'");
  if (/\b(she|her|he|his|him)\b/i.test(money)) problems.push("money: a gendered word shows for a cook with no gender set");
  await screen(page, "money-cook-not-said");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Man", exact: true }).click();
  await screen(page, "settings-cook-gender");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/settings`);
  money = await body("/money");
  if (!/hasn't added his UPI ID yet\. He can add it in his Hisaab/.test(money)) problems.push("money: after choosing Man the words should read 'his' and 'He'");
  await screen(page, "money-cook-man");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Woman", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/settings`);
  money = await body("/money");
  if (!/hasn't added her UPI ID yet\. She can add it in her Hisaab/.test(money)) problems.push("money: after choosing Woman the words should read 'her' and 'She'");
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: "Not said", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/settings`);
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
  await page.getByText("Namaste ji").waitFor();
  for (const [path, name] of [["/cook", "cook-aaj"], ["/cook/kal", "cook-kal"], ["/cook/ghar", "cook-mere-ghar"], ["/cook/hisaab", "cook-hisaab"], ["/cook/settings", "cook-settings"], ["/cook/leave", "cook-leave"]]) {
    await page.goto(APP + path);
    await screen(page, name);
  }
  await sizes(page, [["/cook", "cook-aaj"], ["/cook/hisaab", "cook-hisaab"]]);
  await page.goto(`${APP}/cook`);
  const job = page.locator("a.card.job").first();
  if (await job.isVisible().catch(() => false)) {
    await job.click();
    await screen(page, "cook-meal");
  }
  await ctx.close();
}

await browser.close();
await db.end();
console.log(problems.length ? `\n${problems.length} screen(s) have something under a bar:\n${problems.join("\n")}` : "\nNothing sits under a bar on any screen.");
process.exit(problems.length ? 1 : 0);
