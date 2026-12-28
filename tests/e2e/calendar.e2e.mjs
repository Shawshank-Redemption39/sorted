// The calendar on This week: two weeks, the days further on, adding to any day, and what the cook reads about a day with
// more or fewer people. Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/calendar/.
import { writeFileSync } from "node:fs";
import { APP, btn, clockAt, homeName, homeOf, laterToAll, setUpHome, sheet, walk } from "./lib.mjs";
import { visitReply } from "../../packages/engines/src/conversation/cook.ts";
const w = await walk("calendar");
const page = await w.phone();
await clockAt(page, "10:40");
const HOME = homeName("Calendar");
await setUpHome(page, { home: HOME });
await laterToAll(page);
const h = await homeOf(w, HOME);
const d = [];
for (let i = 0; i < 35; i++) d.push((await h.day(i)).d);
await w.db.query("insert into public.members (household_id, username, status) values ($1, 'Rohan', 'active')", [h.id]);
const rohan = (await w.one("select id from public.members where household_id = $1 and username = 'Rohan'", [h.id])).id;
const food = [["aloo_matar", "roti"], ["rajma", "plain_rice"], ["palak_paneer", "roti"], ["dal_tadka", "plain_rice"], ["chole", "roti"]];
for (const [i, a] of food.entries()) {
  await h.plan(d[i], "lunch", a);
  await h.plan(d[i], "dinner", food[(i + 2) % 5]);
}
await h.plan(d[6], "dinner", ["palak_paneer", "roti"]);
await w.db.query("update public.meals set approved_at = now(), suggested = false, checked_at = now(), checked_by = 'cook' where household_id = $1 and date <= private.today_ist() + 1", [h.id]);
await h.as("select public.set_member_away($1, $2, $3, $4)", [h.id, rohan, d[10], d[13]]);
await page.waitForTimeout(10_500);
await page.goto(`${APP}/week`);
await page.locator(".mcal").waitFor();
await page.waitForTimeout(700);
await w.shot(page, "week");

// Guests on a day next week, from Add.
await btn(page, "Add").click();
await page.waitForTimeout(400);
await sheet(page).locator(".day").nth(6).click();
await btn(sheet(page), "Dinner").click();
await w.shot(page, "add");
await sheet(page).getByText("Guests, or someone not eating").click();
for (let i = 0; i < 3; i++) await sheet(page).getByRole("button", { name: /more|plus|add/i }).last().click();
await page.waitForTimeout(500);
await w.shot(page, "guests");
await btn(page, /^Done, cook for/).click();
await sheet(page).waitFor({ state: "detached" });
await page.waitForTimeout(600);
w.ok((await page.locator(`#day-${d[6]}`).getAttribute("aria-pressed")) === "true", "the day that was added to is open");
w.ok((await page.locator(`#day-${d[6]} .mcal-people`).innerText()) === "7", "and says how many it is for");
await w.shot(page, "guests-added");
await page.locator(".mcal-month").click();
await page.waitForTimeout(500);
await w.shot(page, "month");

await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(400);
await w.shot(page, "computer");

// What the cook reads when the home's name is sent.
const facts = (await h.as("select public.home_facts($1) as f", [h.id]))[0].f;
const said = visitReply({ ...facts, household: { ...facts.household, name: "Sharma ghar" } }, new Date(`${d[0]}T10:40:00+05:30`)).replies.map((r) => r.body).join("\n---\n");
writeFileSync(process.env.COOK_WORDS ?? "/tmp/cook.txt", said);
console.log(said);
w.ok(/dinner\*: 7 log, 3 zyada\. Palak paneer aur Roti\./.test(said), "the cook is told of the guests, with that day's food");
w.ok(/: 3 log, 1 kam\./.test(said), "and that someone is away");
await w.done?.();
