// The Meals tab in every state a home can be in, for its pictures: morning, evening and late at night, one meal
// a day and two, nothing picked, very long names, the cook off, eating out, away. Each is looked at on small and
// big iPhones (look.mjs), on a wide phone and on a computer, and no card may have room left empty for more than one line.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/meals-days/.
import { APP, clockAt, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";
const w = await walk("meals-days");
/** The homes run side by side, so each has its own line to the database: who is asking is set on the line. */
const homes = async (tag, opts, clock, fn) => {
  const { host, port, user, database } = w.db;
  const db = new w.db.constructor({ host, port, user, database }); await db.connect();
  const page = await w.phone(); await clockAt(page, clock);
  const HOME = homeName(`Days ${tag}`); await setUpHome(page, { home: HOME, ...opts }); await laterToAll(page);
  const h = await homeOf({ ...w, db, one: async (s, p = []) => (await db.query(s, p)).rows[0] }, HOME); const q = (s, p = []) => db.query(s, [h.id, ...p]);
  await q("update public.households set created_at = now() - interval '30 days' where id = $1");
  const open = async () => { await page.goto(APP); await page.locator(".next-meal").waitFor(); await page.waitForTimeout(700); };
  const pic = async (n) => {
    await open();
    await w.shot(page, `${tag}-${n}`);
    const empty = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll(".day-card")].map((c) => c.getBoundingClientRect().bottom - c.lastElementChild.lastElementChild.getBoundingClientRect().bottom)));
    w.ok(empty < 40, `${tag}, ${n}: the cards are as tall as what is in them (${Math.round(empty)} px under the last word)`);
  };
  await fn({ page, h, q, pic, open });
  await db.end();
};
const card = (page, d) => page.locator(`#day-${d}`);
const tonight = (page) => page.locator(".next-meal");
const approve = (q, d) => q("update public.meals set suggested=false, approved_at=now(), checked_at=now(), checked_by='cook' where household_id=$1 and date=$2", [d]);
const long = (await w.db.query("select id from public.dishes order by length(name) desc limit 8")).rows.map((r) => r.id);
await Promise.all([
  homes("two", {}, "09:00", async ({ page, h, q, pic }) => {
    const d = []; for (let i = 0; i < 9; i++) d.push((await h.day(i)).d);
    await h.plan(d[0], "lunch", ["dal_tadka", "roti"]); await h.plan(d[0], "dinner", ["aloo_matar", "roti"]); await approve(q, d[0]);
    await h.plan(d[1], "lunch", ["rajma"]); await h.plan(d[1], "dinner", ["palak_paneer", "roti", "raita", "plain_rice", "green_salad"]); await approve(q, d[1]);
    await h.plan(d[2], "lunch", long.slice(0, 4)); await h.plan(d[2], "dinner", long.slice(4));
    await h.plan(d[3], "lunch", ["chole"]);
    await pic("morning");
    await h.as("select public.set_cook_leave($1,$2,true)", [h.id, d[3]]); await h.as("select public.set_cook_leave($1,$2,true)", [h.id, d[4]]);
    for (const m of ["lunch", "dinner"]) await h.as("select public.set_no_cooking($1,$2,$3,'eating_out')", [h.id, d[4], m]);
    await clockAt(page, "17:00"); await pic("evening");
    await page.locator(".day-row").evaluate((e) => (e.scrollLeft = 260)); await page.waitForTimeout(300); await w.shot(page, "two-slid");
    await page.locator(`#day-${d[1]}`).click(); await page.waitForTimeout(700); await w.shot(page, "two-day");
    await page.keyboard.press("Escape"); await page.waitForTimeout(400); await page.locator(".nm-open").click(); await page.waitForTimeout(700); await w.shot(page, "two-tonight"); await page.goto(APP + "/settings"); await page.waitForTimeout(900); await w.shot(page, "two-you", true); await clockAt(page, "09:00"); await q("update public.meals set approved_at = null, approved_by = null where household_id = $1 and date = $2", [d[0]]); await page.waitForTimeout(10500); await pic("tonight-waits");
    await clockAt(page, "23:00"); await pic("night");
  }),
  homes("one", { meals: ["Dinner"], arrives: "18:30" }, "17:00", async ({ page, h, q, pic, open }) => {
    const d = []; for (let i = 0; i < 6; i++) d.push((await h.day(i)).d);
    await q("delete from public.meals where household_id = $1"); 
    await pic("nothing");
    for (const [i, x] of [["0", ["aloo_paratha"]], ["1", ["rajma", "plain_rice"]], ["2", ["masala_dosa"]]]) await h.plan(d[i], "dinner", x);
    await approve(q, d[0]); await approve(q, d[1]);
    await pic("dinner-only");
    await page.getByText("Away for a few days?").click(); await page.waitForTimeout(500); await page.getByRole("button", { name: "Mark away" }).click(); await page.waitForTimeout(3500);
    await pic("away");
    await page.goto(APP + "/settings"); await page.waitForTimeout(900); await w.shot(page, "one-you", true);
    await h.as("select public.set_cook_leave($1,$2,true)", [h.id, d[0]]); await q("delete from public.meals where household_id = $1"); 
    await pic("cook-off-today");
    w.ok(/Rekha is on leave/.test(await card(page, d[0]).innerText()), "one: the cook off today still has a card for today");
  }),
  // Breakfast, lunch and dinner: what was eaten today is never out of reach.
  homes("three", {}, "17:00", async ({ page, h, q, pic }) => {
    const d = []; for (let i = 0; i < 9; i++) d.push((await h.day(i)).d);
    await q("update public.links set meals = '{breakfast,lunch,dinner}' where household_id = $1");
    await q("delete from public.meals where household_id = $1");
    await h.plan(d[0], "breakfast", ["aloo_paratha"]); await h.plan(d[0], "lunch", ["rajma", "plain_rice"]); await approve(q, d[0]);
    await pic("dinner-not-picked");
    w.ok(/Aloo paratha[^]*Rajma/.test(await card(page, d[0]).innerText()), "three: with dinner not picked, today's card has breakfast and lunch");
    await h.plan(d[0], "dinner", ["palak_paneer", "roti"]); await page.waitForTimeout(10_500);
    await pic("dinner-waits");
    w.ok((await card(page, d[0]).count()) === 0 && (await tonight(page).getByRole("link", { name: "Approve" }).count()) === 1, "three: tonight says Approve itself when no card does");
    await tonight(page).locator(".nm-open").click(); await page.waitForTimeout(500); await w.shot(page, "three-tonight");
    w.ok((await page.locator(".sheet").getByText(/^Today's (breakfast|lunch)$/).count()) === 2, "three: and today's breakfast and lunch are one tap from it");
    await page.keyboard.press("Escape"); await tonight(page).getByRole("link", { name: "Approve" }).click(); await page.waitForURL(/\/tomorrow\//);
    await h.as("select public.set_no_cooking($1,$2,'dinner','eating_out')", [h.id, d[0]]);
    for (const m of ["breakfast", "lunch", "dinner"]) await h.plan(d[7], m, ["dal_tadka"]);
    await q("delete from public.meals where household_id = $1 and date = $2", [d[2]]); await h.as("select public.set_cook_leave($1,$2,true)", [h.id, d[2]]);
    await h.as("select public.set_no_cooking($1,$2,'lunch','eating_out')", [h.id, d[2]]); await h.as("select public.set_no_cooking($1,$2,'dinner','family_cooks')", [h.id, d[2]]);
    await page.waitForTimeout(10_500); await pic("eating-out-tonight");
    w.ok(/Eating out/.test(await card(page, d[0]).innerText()), "three: eating out tonight, today keeps its card");
    const leave = await card(page, d[2]).innerText();
    w.ok(/Lunch: Eating out/.test(leave) && /Dinner: We'll cook/.test(leave), "three: a leave day says what each meal is");
    await card(page, d[7]).click(); await page.waitForTimeout(500); await w.shot(page, "three-next-week");
    w.ok(/^\w+ \d+ \w+$/.test(await page.locator(".sheet h3").innerText()), "three: next week's day has its date");
  }),
  // Dinner only, with someone else at home: an ask that got a no, two people away, a late night.
  homes("more", { meals: ["Dinner"], arrives: "18:30" }, "17:00", async ({ page, h, q, pic }) => {
    const d = []; for (let i = 0; i < 9; i++) d.push((await h.day(i)).d);
    const rohan = (await q("insert into public.members (household_id, username, status) values ($1, 'Rohan', 'active') returning id")).rows[0].id;
    await h.plan(d[0], "dinner", ["rajma"]);
    const no = (ago, status, name) => q("insert into public.meal_change_requests (household_id, date, meal, names, asked_by, ask_to, status, decided_at, created_at) values ($1, $2, 'dinner', $3, $4, $5, $6, now(), now() - $7::interval)", [d[1], [name], h.me, rohan, status, ago]);
    await no("2 hours", "kept", "Chole"); await no("1 hour", "allowed", "Dosa");
    await pic("an-old-no");
    w.ok((await page.getByText("kept dinner as it was").count()) === 0, "more: an old no is gone once a later ask was allowed");
    await no("1 minute", "kept", "Poha"); await page.waitForTimeout(10_500);
    await pic("a-no");
    const strip = page.locator(".strip", { hasText: "Rohan kept dinner as it was" });
    w.ok((await strip.count()) === 1, "more: a no is said in the strip"); await strip.getByRole("button", { name: "Got it" }).click();
    w.ok((await strip.count()) === 0, "more: and Got it puts it away");
    for (const m of [h.me, rohan]) await h.as("select public.set_member_away($1,$2,$3,$4)", [h.id, m, d[1], d[4]]);
    await page.waitForTimeout(10_500); await pic("two-away");
    w.ok((await page.locator(".days-away .tab-link").count()) === 3, "more: two people away, a line each");
    // A wide phone, an iPad and a computer: the third card is cut, so it shows that the row slides.
    for (const [width, height] of [[430, 932], [820, 1180], [1366, 768], [844, 390]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(300); await w.shot(page, `more-${width}`);
      const cut = await page.evaluate(() => { const row = document.querySelector(".day-row"); row.scrollLeft = 0; const r = row.getBoundingClientRect(); const c = document.querySelectorAll(".day-card")[2].getBoundingClientRect(); return (r.right - c.left) / c.width; });
      w.ok(cut > 0.15 && cut < 0.75, `more: at ${width} the third card is cut (${Math.round(cut * 100)}% shows)`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await clockAt(page, "23:00"); await pic("dinner-over");
    w.ok(/Rajma/.test(await card(page, d[0]).innerText()) && !/Approve/.test(await card(page, d[0]).innerText()), "more: a dinner that is over asks nobody to approve it");
  }),
]);

await w.done();
