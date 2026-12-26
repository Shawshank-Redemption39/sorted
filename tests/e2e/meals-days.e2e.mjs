// The Meals tab in every state a home can be in, for its pictures: morning, evening and late at night, one meal
// a day and two, nothing picked, very long names, the cook off, eating out, away. Each is looked at on small and
// big iPhones (look.mjs), and no card may have room left empty for more than one line.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/meals-days/.
import { APP, clockAt, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";
const w = await walk("meals-days");
const homes = async (tag, opts, clock, fn) => {
  const page = await w.phone(); await clockAt(page, clock);
  const HOME = homeName(`Days ${tag}`); await setUpHome(page, { home: HOME, ...opts }); await laterToAll(page);
  const h = await homeOf(w, HOME); const q = (s, p = []) => w.db.query(s, [h.id, ...p]);
  await q("update public.households set created_at = now() - interval '30 days' where id = $1");
  const open = async () => { await page.goto(APP); await page.locator(".next-meal").waitFor(); await page.waitForTimeout(700); };
  const pic = async (n) => {
    await open();
    await w.shot(page, `${tag}-${n}`);
    const empty = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll(".day-card")].map((c) => c.getBoundingClientRect().bottom - c.lastElementChild.lastElementChild.getBoundingClientRect().bottom)));
    w.ok(empty < 40, `${tag}, ${n}: the cards are as tall as what is in them (${Math.round(empty)} px under the last word)`);
  };
  await fn({ page, h, q, pic, open });
};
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
    await page.locator(".days").evaluate((e) => (e.scrollLeft = 260)); await page.waitForTimeout(300); await w.shot(page, "two-slid");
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
  }),
]);
await w.done();
