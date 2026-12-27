// House: who is in the home and letting someone in, what the home spent and who paid (real payments
// only), and the cook: days off, a thank-you, and the salary, from "due" to "the cook confirmed".
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/house/.
import { APP, ask, asks, btn, homeName, homeOf, laterToAll, setUpHome, sheet, strip, tab, walk } from "./lib.mjs";

const w = await walk("house");
const { db, ok, sees, shot } = w;
const priya = await w.phone();
const HOME = homeName("Sharma");
await setUpHome(priya, { home: HOME });
await laterToAll(priya);
const home = await homeOf(w, HOME);
const house = async () => {
  await priya.goto(`${APP}/house`);
  await priya.locator(".payers .payer").first().waitFor();
  await priya.waitForTimeout(500);
};
const total = () => priya.locator(".house .big-money").first().innerText();
await tab(priya, "House");
await priya.waitForURL(/\/house$/);
await sees(priya.locator("h1").getByText(HOME), "House is headed by the home's name");

// Someone opens the home's link and waits: House says so, with Let in, and its tab counts them.
const rohan = await w.phone();
await rohan.goto(`${APP}/join?code=${home.code}`);
await btn(rohan, "Skip").click({ timeout: 2000 }).catch(() => {});
await rohan.locator("#name").fill("Rohan");
await btn(rohan, "Ask to join").click();
await sees(rohan.getByText("Waiting for the admin"), "Rohan waits to be let in");
await strip(priya).getByText("Rohan wants to join").waitFor({ timeout: 40_000 });
ok(true, "House shows who is waiting, without a reload");
await ask(priya, "Rohan wants to join");
ok(/1/.test(await priya.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /House/ }).innerText()), "the House tab counts it");
await shot(priya, "someone-at-the-door");
await btn(strip(priya), "Let in").click();
await sees(priya.getByText("Rohan is in"), "Let in works from the strip");
ok(!(await asks(priya)).includes("Rohan wants to join"), "and the request goes");
await sees(priya.locator(".folks").getByRole("button", { name: "Rohan" }), "Rohan is among the home's people");
await rohan.waitForURL(/\/tour$/, { timeout: 30_000 });
ok(true, "and Rohan's phone goes in by itself, to how Sorted works first");

// Someone types the home's code and Priya's name on another phone: it waits, and Rohan, who is no admin, can answer.
const again = await w.phone();
const asPriya = async () => {
  await again.goto(`${APP}/join?code=${home.code}`);
  await again.locator("#name").fill("priya");
  await btn(again, "Ask to join").click();
  await sees(again.getByText("Waiting to be let back in"), "a known name on a new phone waits");
};
await btn(again, "Skip").click({ timeout: 2000 }).catch(() => {});
await asPriya();
await shot(again, "waiting-to-come-back");
await rohan.goto(`${APP}/house`);
await sees(strip(rohan).getByText("Priya is on a new phone"), "Rohan is asked about it");
await shot(rohan, "a-new-phone-at-the-door");
await btn(strip(rohan), "No").click();
await sees(sheet(rohan).getByText(/Check with Priya first/), "No says what it is about first");
await shot(rohan, "a-new-phone-no");
await btn(sheet(rohan), "Not Priya").click();
await sees(rohan.getByText("That phone was not let in"), "No is said back");
await again.getByRole("link", { name: "Set up my home" }).or(btn(again, "Skip")).first().waitFor({ timeout: 30_000 });
ok(true, "and that phone is back outside");
await asPriya();
await strip(priya).getByText("Is this you on a new phone?").waitFor({ timeout: 40_000 });
await shot(priya, "is-this-you");
await btn(strip(priya), "Let in").click();
await sees(priya.getByText("Your other phone is in"), "Priya lets her own new phone in");
await again.locator(".next-meal").waitFor({ timeout: 30_000 });
await shot(again, "back-in");
ok(true, "and it opens on Meals by itself, as Priya");

// Money: real payments and who paid. Priya types one in.
await sees(priya.getByText(/Zepto orders and Rekha's salary add themselves/), "an empty month says what adds itself");
ok((await total()) === "₹0", "the month starts at nothing");
ok(!(await asks(priya)).some((t) => t.includes("Paid for")), "nothing sits above the tabs just to offer adding a payment");
await btn(priya, "All payments").click();
await btn(sheet(priya), "Add a payment").click();
await sheet(priya).getByLabel("Amount in rupees").fill("240");
await sheet(priya).getByRole("button", { name: "Vegetables", exact: true }).click();
await shot(priya, "add-a-payment");
await sheet(priya).getByRole("button", { name: "Save", exact: true }).click();
await sees(priya.getByText("Vegetables, ₹240 added"), "it says what was added");
ok((await total()) === "₹240", "what Priya typed in counts at once");
// Rohan paid a Zepto order through Sorted, and Priya paid the cook.
const other = (await w.one("select id from public.members where household_id = $1 and username = 'Rohan'", [home.id])).id;
await db.query("insert into public.zepto_orders (household_id, zepto_order_id, status, total_paise, placed_by, placed_by_name, paid_at) values ($1, $3, 'paid', 18250, $2, 'Rohan', now())", [home.id, other, `E2E-${home.code}`]);
const cook = (await w.one("select cook_id from public.links where household_id = $1", [home.id])).cook_id;
await db.query("insert into public.cook_payments (household_id, cook_id, month, amount_inr, method, paid_at, paid_by) values ($1, $2, date_trunc('month', private.today_ist())::date, 6000, 'upi', now(), $3)", [home.id, cook, home.me]);
await house();
ok((await total()) === "₹6,423", "Zepto orders and the cook's salary add themselves");
const payers = (await priya.locator(".payer").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
ok(payers.length === 2 && payers.includes("You paid ₹6,240") && payers.includes("Rohan paid ₹183"), `each person's share shows: ${payers.join(", ")}`);
await shot(priya, "who-paid", true);
await priya.locator(".payer").filter({ hasText: "You" }).click();
await sheet(priya).getByText(/What you paid in/).waitFor();
ok((await sheet(priya).locator(".info-row").count()) === 2, "a tap on a person lists what they paid");
ok((await sheet(priya).getByRole("button", { name: /^Remove/ }).count()) === 1, "only the typed-in one can be removed");
await shot(priya, "what-one-person-paid");
await sheet(priya).getByRole("button", { name: /^Remove Vegetables/ }).click();
await sheet(priya).getByText("Vegetables").waitFor({ state: "detached" });
await priya.keyboard.press("Escape");
await sheet(priya).waitFor({ state: "detached" });
ok((await total()) === "₹6,183", "removing it takes it off the total");
await btn(priya, "All payments").click();
await sees(sheet(priya).getByText(/Rohan paid/), "All payments says who paid each one");
ok((await sheet(priya).locator(".info-row").count()) === 2, "with every payment of the month");
await priya.keyboard.press("Escape");

// The cook: a day off by a tap on the calendar, and undone the same way.
const off = async () => (await w.one("select coalesce(array_length(leave_dates, 1), 0) as n from public.links where household_id = $1", [home.id])).n;
await priya.getByRole("button", { name: "Days off", exact: true }).click();
// Next month's 15th is always ahead, whatever today is.
await sheet(priya).locator(".row.between .tab-link").click();
const day15 = sheet(priya).getByRole("button", { name: /^15 / });
await day15.click();
await sees(sheet(priya).getByRole("button", { name: /^15 .+, off$/ }), "a tap marks the day off");
await priya.waitForTimeout(600);
ok((await off()) === 1, "and it is saved");
await shot(priya, "days-off");
await day15.click();
await sheet(priya).getByRole("button", { name: /^15 .+, off$/ }).waitFor({ state: "detached" });
await priya.waitForTimeout(600);
ok((await off()) === 0, "another tap undoes it");
// Off every week on that weekday, but the cook is coming on this one: a tap says so, and another undoes it.
await db.query("update public.links set days_off = array[to_char((date_trunc('month', private.today_ist()) + interval '1 month 14 days')::date, 'dy')] where household_id = $1", [home.id]);
await priya.waitForTimeout(10_500);
await priya.reload();
await priya.getByRole("button", { name: "Days off", exact: true }).click();
await sheet(priya).locator(".row.between .tab-link").click();
await sees(sheet(priya).getByRole("button", { name: /^15 .+, off$/ }), "a weekly day off shows as off");
await day15.click();
await sheet(priya).getByRole("button", { name: /^15 .+, off$/ }).waitFor({ state: "detached" });
await priya.waitForTimeout(600);
const extra = async () => (await w.one("select coalesce(array_length(extra_dates, 1), 0) as n from public.links where household_id = $1", [home.id])).n;
ok((await extra()) === 1 && (await off()) === 0, "a tap says the cook is coming that day");
await sees(sheet(priya).getByRole("button", { name: /^8 .+, off$/ }), "only that one: the week before is still off");
await shot(priya, "coming-on-a-day-off");
await day15.click();
await sees(sheet(priya).getByRole("button", { name: /^15 .+, off$/ }), "and another tap makes it a day off again");
await priya.waitForTimeout(600);
ok((await extra()) === 0 && (await off()) === 0, "with nothing left behind");
await db.query("update public.links set days_off = '{}' where household_id = $1", [home.id]);
await sheet(priya).getByRole("button", { name: "Done", exact: true }).click();

// A thank-you: a count in the cook's Hisaab, one a day.
await priya.locator(".cook-top").click();
await btn(sheet(priya), "Say thank you").click();
await sees(sheet(priya).getByText("You thanked Rekha today"), "a thank-you is said once a day");
await sees(sheet(priya).getByText(/in their Hisaab\. 1 this month/), "and says where Rekha sees it");
await shot(priya, "cook-and-thanks");
await priya.keyboard.press("Escape");

// The salary: last month's is due (the cook has worked here for a while), with a UPI ID to pay to.
await db.query("delete from public.cook_payments where household_id = $1", [home.id]);
await db.query("update public.links set created_at = now() - interval '45 days', consent_at = now(), monthly_pay_inr = 6000 where household_id = $1", [home.id]);
await db.query("insert into public.meals (household_id, date, meal, picked_at, cooked_at) values ($1, (date_trunc('month', private.today_ist()) - interval '1 day')::date, 'dinner', now(), now())", [home.id]);
await db.query("update public.cooks set upi_id = 'rekha@okaxis' where id = $1", [cook]);
await house();
const cookTray = await priya.locator(".cook-tray").innerText();
ok(/Salary, ₹6,000/.test(cookTray), "House shows the salary");
ok((await asks(priya)).some((t) => /^Pay Rekha for/.test(t)), "and the strip asks for last month's");
await priya.getByRole("link", { name: /^Salary, / }).click();
await priya.waitForURL(/\/money$/);
await sees(priya.getByAltText("UPI QR code to pay Rekha"), "the cook's UPI QR shows");
await sees(priya.getByText("rekha@okaxis"), "and the UPI ID");
await sees(priya.getByText(/was due on 1 /), "last month's was due on the 1st");
await shot(priya, "salary-due", true);
await btn(priya, "Paid already? Mark as paid").click();
await sees(sheet(priya).getByText(/How did you pay Rekha/), "it asks UPI or cash");
await sheet(priya).getByRole("button", { name: "Mark as paid", exact: true }).click();
await sees(priya.getByText("Waiting for Rekha"), "marked as paid, waiting for Rekha to confirm");
await shot(priya, "salary-marked-paid", true);
const paid = await w.one("select amount_inr, method, paid_by, received_at from public.cook_payments where household_id = $1", [home.id]);
ok(paid.amount_inr > 0 && paid.method === "upi" && paid.paid_by === home.me && !paid.received_at, "saved: how much, how, and by whom");
await db.query("update public.cook_payments set received_at = now() where household_id = $1", [home.id]);
await priya.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await priya.reload();
await sees(priya.getByText("Rekha confirmed"), "Rekha's “Mil gaya” shows here");
await shot(priya, "salary-confirmed", true);
await btn(priya, "Back").click();
await priya.waitForURL(/\/house$/);
ok(true, "and back is House");

// The bottom bar: still there for the first bit of a page, then away and back a little with each bit of scrolling.
await priya.setViewportSize({ width: 390, height: 480 });
await priya.goto(`${APP}/groceries`); // Meals is too short to scroll
await priya.locator(".groc").waitFor();
await priya.waitForTimeout(800);
/** How much of the bar shows, from 0 to 1. */
const bar = () => priya.evaluate(() => { const r = document.querySelector(".dock").getBoundingClientRect(); return Math.max(0, Math.min(1, (innerHeight - r.top) / r.height)); });
const by = async (px) => { await priya.evaluate((y) => window.scrollBy(0, y), px); await priya.waitForTimeout(40); return bar(); };
ok((await by(150)) === 1, "a short scroll leaves the bar alone");
const down = [await by(70), await by(35), await by(35)];
ok(down[0] > down[1] && down[1] > down[2] && down[2] > 0, `further down it slides away bit by bit: ${down.map((n) => n.toFixed(2)).join(", ")}`);
await by(120);
await priya.waitForTimeout(700);
ok((await bar()) === 0, "and then it is gone");
await priya.screenshot({ path: `${w.OUT}/bar-gone.png` });
const up = [await by(-60), await by(-50), await by(-50)];
ok(up[0] < up[1] && up[1] < up[2] && up[0] < 0.5 && up[2] < 1, `scrolling up brings it back bit by bit: ${up.map((n) => n.toFixed(2)).join(", ")}`);
await priya.waitForTimeout(700);
ok((await bar()) === 1, "and it settles fully in place");
await w.done();
