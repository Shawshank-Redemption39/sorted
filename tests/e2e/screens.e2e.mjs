// Every screen on both sides, at phone size: a picture of the top, and one scrolled to the very end,
// where nothing may sit under the tabs, the strip or a fixed button. No screen has two bars, and none
// scrolls sideways; the main ones are also looked at on a small phone, a big one, a tablet and a laptop.
// Along the way: who is eating and how spicy, holding a blank part for feedback, signing out, and the
// words for the cook (their / his / her). Problems are listed at the end.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/screens/.
import { execFileSync } from "node:child_process";
import { APP, PHONE, btn, cookSays, homeName, homeOf, laterToAll, newNumber, setUpHome, sheet, walk } from "./lib.mjs";

const w = await walk("screens");
const { OUT, db } = w;
const problems = [];
const check = (cond, what) => (console.log(`${cond ? "ok" : "XX"}: ${what}`), cond || problems.push(what));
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
  await page.setViewportSize(PHONE.viewport);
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
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${id}-${name}-end.png` });
    // The tabs slide away down here; the check below is for when they are back.
    await page.evaluate(() => document.body.style.removeProperty("--dock-away"));
    await page.waitForTimeout(350);
  }
  const { bad, bars, wide } = await page.evaluate(() => {
    const BARS = ".nav, .strip, .bottom-bar, .zp-float, .g-foot";
    const up = (q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
    const fixed = up(BARS);
    const bars = [up(".nav"), up(".bottom-bar"), up(".zp-float")].filter((x) => x.length).length;
    const wide = document.documentElement.scrollWidth > window.innerWidth + 1;
    if (!fixed.length) return { bad: null, bars, wide };
    const top = Math.min(...fixed.map((r) => r.top));
    let worst = null;
    for (const e of document.querySelectorAll(".page *")) {
      if (e.closest(`${BARS}, .toast, .sheet, .sheet-back`) || e.children.length) continue;
      const r = e.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      if (r.bottom > top - 2 && (!worst || r.bottom > worst.bottom)) worst = { bottom: Math.round(r.bottom), text: (e.textContent || e.tagName).trim().slice(0, 40) };
    }
    return { bad: worst && { ...worst, top: Math.round(top) }, bars, wide };
  });
  await w.look(page, name, []);
  if (bars > 1) problems.push(`${name}: two bars at the bottom, the tabs and a fixed button`);
  if (wide) problems.push(`${name}: wider than the screen, it scrolls sideways`);
  if (bad) problems.push(`${name}: "${bad.text}" ends at ${bad.bottom}px, under a bar that starts at ${bad.top}px`);
  console.log(`${bad || wide || bars > 1 ? "XX" : "ok"}: ${name}`);
}

// Signed out, joining, and every step of setting up.
const page = await w.phone();
await page.goto(APP);
await screen(page, "story");
await btn(page, "Skip").click();
await screen(page, "welcome");
await sizes(page, [["/", "welcome"], ["/join", "join"]]);
await page.goto(`${APP}/join`);
await screen(page, "join");
const HOME = homeName("Kapoor");
await setUpHome(page, { home: HOME, name: "Veer", cook: "Sunita", arrives: "10:00", story: "seen-before", at: (name) => screen(page, `setup-${name}`) });
await laterToAll(page);
const home = await homeOf(w, HOME);
const [today, next] = [await home.day(0), await home.day(1)];
// Some food, a list and a salary, so screens are not empty.
await db.query("update public.links set consent_at = now(), created_at = now() - interval '45 days', monthly_pay_inr = 6000 where household_id = $1", [home.id]);
await db.query("update public.cooks set upi_id = 'sunita@okaxis' where id in (select cook_id from public.links where household_id = $1)", [home.id]);

// Picking: tonight's food, who is eating and how spicy.
await page.goto(`${APP}/pick/${today.d}/dinner`);
await page.locator(".card-dish").first().waitFor();
await screen(page, "pick");
await page.getByRole("button", { name: "Roti", exact: true }).click();
await page.getByRole("button", { name: "Rice", exact: true }).click();
await page.getByRole("button", { name: /^For 4, / }).click();
await page.getByText("Cooking for 4").waitFor();
await page.locator(".person").first().click();
await page.getByText("Cooking for 3").waitFor();
await btn(page.locator(".eating"), "More").click();
await page.getByText("Cooking for 4").waitFor();
await btn(page.locator(".eating"), "More").click();
await page.getByText("Cooking for 5").waitFor();
await btn(page, "Mild").click();
await screen(page, "pick-who");
await btn(page.locator(".sheet"), "Done").click();
await page.getByRole("button", { name: /^For 5, mild spice/ }).waitFor();
await page.waitForTimeout(500);
await screen(page, "pick-chosen");
await btn(page, /^Save /).click();
await page.waitForURL((u) => !u.pathname.startsWith("/pick"));
const saved = await w.one("select spice, private.people_for(household_id, date, meal) as people from public.meals where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
check(saved?.spice === "mild" && saved?.people === 5, `spice and people are saved: ${JSON.stringify(saved)}`);
await page.goto(`${APP}/check/${today.d}`);
await page.locator(".needs-list .item").first().waitFor();
await screen(page, "check-day");
await page.goto(`${APP}/tomorrow/${next.d}`);
await screen(page, "approve");
await btn(page.locator(".bottom-bar"), /^Approve /).click();
await page.waitForURL((u) => !/^\/tomorrow\/[\d-]+$/.test(u.pathname));
await page.goto(`${APP}/tomorrow/${next.d}/needs`);
await page.getByText("What's at home?").waitFor();
await screen(page, "what-it-needs");
await home.as("select public.add_to_list($1, $2)", [home.id, JSON.stringify([{ item_id: "onion", name: "Onion" }, { item_id: "paneer", name: "Paneer" }])]);
const dish = await w.one("select id from public.meals where household_id = $1 and date = $2 and meal = 'lunch'", [home.id, next.d]);

const ROUTES = [["/", "meals"], ["/groceries", "groceries"], ["/groceries?find=", "groceries-search"], ["/house", "house"], ["/at-home", "at-home"], ["/list", "list"], ["/zepto", "zepto-connect"], ["/money", "salary"], ["/settings", "you"], ["/settings/cook", "edit-cook"], ["/setup/taste?edit", "taste"], ["/start-cook", "show-the-cook"], ["/tour", "how-sorted-works"], [`/dish/${dish.id}/0`, "dish"]];
await page.goto(APP);
await page.evaluate(() => localStorage.setItem("sorted-zepto-guide-seen", "1"));
for (const [path, name] of ROUTES) {
  await page.goto(APP + path);
  await screen(page, name);
}
await sizes(page, [["/", "meals"], ["/groceries", "groceries"], ["/house", "house"], ["/at-home", "at-home"], ["/money", "salary"], ["/settings", "you"], [`/pick/${next.d}/lunch`, "pick"]]);

// Signing out asks first.
await page.goto(`${APP}/settings`);
await page.getByRole("button", { name: "Sign out on this phone" }).click();
await screen(page, "sign-out-asks");
await sheet(page).getByRole("button", { name: "Stay", exact: true }).click();
await sheet(page).waitFor({ state: "detached" });
check(page.url() === `${APP}/settings`, "Stay keeps you signed in, on the same page");

// Feedback: holding a blank part of the screen for three seconds opens the pop-up; a short press, or
// holding a tab, does not.
const hold = async (x, y, ms) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
};
const popup = page.getByRole("heading", { name: "Tell us what you think" });
const meals = async () => {
  await page.goto(APP);
  await page.locator(".next-meal").waitFor();
  await page.waitForTimeout(600);
};
await meals();
await hold(4, 400, 1000);
await page.mouse.up();
await page.waitForTimeout(2500);
check(!(await popup.isVisible()), "a one-second press doesn't open feedback");
const tabBar = await page.locator(".nav a").first().boundingBox();
await hold(tabBar.x + 20, tabBar.y + 20, 3300);
check(!(await popup.isVisible()), "nor does holding a tab");
await page.mouse.up();
await meals();
await hold(4, 400, 1500);
await page.screenshot({ path: `${OUT}/feedback-1-keep-holding.png` });
await page.waitForTimeout(1900);
await page.mouse.up();
check(await popup.isVisible(), "holding a blank part for three seconds does");
await page.screenshot({ path: `${OUT}/feedback-2-popup.png` });
// A browser that can't record opens on typing.
if (await btn(page, "Type instead").count()) await btn(page, "Type instead").click();
await page.fill("#fb", "The week is easy to read");
await btn(page, "Send feedback").click();
await page.getByText("Thanks. Your feedback was sent.").waitFor();
await page.screenshot({ path: `${OUT}/feedback-3-sent.png` });
const sent = (await db.query("select screen, message from public.app_feedback where household_id = $1", [home.id])).rows;
check(sent.length === 1 && sent[0].screen === "/" && sent[0].message === "The week is easy to read", `and it is saved with the screen it was about: ${JSON.stringify(sent)}`);

// The cook's gender: not said by default ("their"), and the words follow what the home picks.
await db.query("update public.cooks set upi_id = null where id in (select cook_id from public.links where household_id = $1)", [home.id]);
const salary = async () => {
  await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
  await page.goto(`${APP}/money`);
  await page.getByText(/UPI ID yet/).waitFor();
  return page.locator("body").innerText();
};
const pick = async (gender) => {
  await page.goto(`${APP}/settings/cook`);
  await page.getByRole("button", { name: gender, exact: true }).click();
  if (gender === "Man") await screen(page, "edit-cook-gender");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(`${APP}/house`);
};
let words = await salary();
check(/hasn't added their UPI ID yet\. They can add it in the Hisaab/.test(words), "a cook with no gender set reads 'their' and 'They'");
check(!/\b(she|her|he|his|him)\b/i.test(words), "and nothing on the page says she or he");
await screen(page, "salary-not-said");
await pick("Man");
words = await salary();
check(/hasn't added his UPI ID yet\. He can add it/.test(words), "after choosing Man: 'his' and 'He'");
await pick("Woman");
words = await salary();
check(/hasn't added her UPI ID yet\. She can add it/.test(words), "after choosing Woman: 'her' and 'She'");
await pick("Not said");
check((await w.one("select cook_gender from public.links where household_id = $1", [home.id])).cook_gender === null, "and it can go back to not said");

// The cook's side.
const number = newNumber();
execFileSync("npx", ["tsx", "tests/e2e/cook-seed.ts", `+91${number}`], { encoding: "utf8" });
cookSays(number, "Sharma");
cookSays(number, "Haan");
const cook = await w.phone();
await cook.goto(`${APP}/cook`);
await screen(cook, "cook-login");
await cook.goto(cookSays(number, "Login").match(/http\S+#cook-login=[0-9a-f]+/)[0]);
await cook.locator("a.card.job").first().waitFor(); // her day; "Namaste ji" is on the sign-in page too
for (const [path, name] of [["/cook", "cook-aaj"], ["/cook/kal", "cook-kal"], ["/cook/ghar", "cook-mere-ghar"], ["/cook/hisaab", "cook-hisaab"], ["/cook/settings", "cook-settings"], ["/cook/leave", "cook-leave"]]) {
  await cook.goto(APP + path);
  await screen(cook, name);
}
await sizes(cook, [["/cook", "cook-aaj"], ["/cook/hisaab", "cook-hisaab"]]);
await cook.goto(`${APP}/cook`);
await cook.locator("a.card.job").first().click();
await screen(cook, "cook-meal");

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.join("\n")}`);
  process.exit(1);
}
await w.done();
