// Buttons and back lead where a person expects: setup goes on where it was left, the phone's back never
// walks into it again, a pop-up closes and leaves its page alone, and everything started in Meals ends in
// Meals, on the same place in the list. Dish names open themselves and nothing covers them.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Pictures: build/e2e-shots/back/.
import { APP, PHONE, btn, coming, homeName, homeOf, laterToAll, openDate, sheet, tab, walk } from "./lib.mjs";

const w = await walk("back", { phone: { ...PHONE, isMobile: true, hasTouch: true } });
const { ok } = w;
const page = await w.phone();
const HOME = homeName("Back");
const at = () => new URL(page.url()).pathname + new URL(page.url()).search;
const settle = () => page.waitForTimeout(900);
const says = async (text) => (await page.locator("body").innerText()).includes(text);
const appBack = async () => (await page.getByRole("button", { name: "Back", exact: true }).click(), settle());
// A pop-up takes the phone's back a moment after it shows; nobody's thumb is quicker than that, but this script is.
const phoneBack = async () => (await settle(), await page.goBack(), settle());
const save = async () => (await page.locator(".bottom-bar .btn").first().click(), settle());
/** Names that something else sits on top of, so a thumb on them would open the wrong thing. */
const covered = (names) =>
  page.evaluate(
    (q) =>
      [...document.querySelectorAll(q)].flatMap((a) => {
        a.scrollIntoView({ block: "center" });
        const own = a.closest("a, button");
        return [...a.getClientRects()].flatMap((r) => [0.15, 0.5, 0.85].map((y) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height * y))).filter((e) => !own.contains(e)).map(() => a.textContent);
      }),
    names,
  );

// A new home, with setup left halfway more than once.
await page.goto(APP);
await btn(page, "Skip").click();
await page.getByRole("link", { name: "Set up my home" }).click();
await page.locator("#home").fill(HOME);
await page.locator("#name").fill("Asha");
await btn(page, "Continue").click();
await page.getByText("Who eats at home?").waitFor();
await btn(page, "Next").click();
await page.getByText("How does your home eat?").waitFor();
await page.goto(APP);
await settle();
ok(at() === "/setup/taste", "reopening the app in setup goes on from the same step");
await btn(page, "Next").click();
await page.locator(".dish-tile").first().waitFor();
await page.locator(".search").fill("zzzz");
await settle();
ok((await page.locator(".dish-tile").count()) === 0 && (await says("No dish matches")), "a search for nonsense finds no dish");
await page.locator(".search").fill("");
for (let k = 0; k < 4; k++) await page.locator(".dish-tile").nth(k).click();
await page.reload();
await page.locator(".dish-tile").first().waitFor();
ok(await says("4 of 5 picked"), "ticked dishes survive a reload before they are saved");
await btn(page, "Next").click();
await page.locator("#cname").waitFor();
await page.goto(`${APP}/setup/dishes`);
await page.locator(".dish-tile").first().waitFor();
await settle();
ok(await says("4 of 5 picked"), "and saved ones show when the step is opened again");
await btn(page, "Next").click();
await page.locator("#cname").fill("Rekha");
for (const meal of ["Lunch", "Dinner"]) await page.getByRole("button", { name: meal, exact: true }).click();
await page.getByRole("button", { name: "Sun", exact: true }).click(); // no day off, so tomorrow is always a cooking day
await btn(page, "Next").click(); // no number yet: nothing to check
await btn(page, "Send link later").click();
await page.getByText("You're set :)").waitFor();
await page.waitForTimeout(1500); // Sorted fills in its ideas
await save();
await page.locator(".next-meal").waitFor();
await laterToAll(page);
await phoneBack();
ok(!at().includes("setup"), "the phone's back after setup doesn't reopen setup");

// Pop-ups: on Meals, one meal's sheet and "Who's eating" out of it; on House, a payment.
await w.db.query("update public.households set created_at = now() - interval '30 days' where name = $1", [HOME]);
const tomorrow = (await w.one("select (private.today_ist() + 1)::text as d")).d;
const home = await homeOf(w, HOME);
await home.plan(tomorrow, "lunch", ["rajma", "plain_rice"]);
await home.plan(tomorrow, "dinner", ["dal_tadka", "roti"]);
const approved = (yes) => w.db.query("update public.meals set suggested = false, approved_by = $3, approved_at = case when $3::uuid is null then null else now() end where household_id = $1 and date = $2", [home.id, tomorrow, yes ? home.me : null]);
await approved(true);
/** The page of tomorrow's food, from its Approve in Meals. */
const openTomorrow = async () => {
  await openDate(page, tomorrow);
  // Late in the evening tomorrow's lunch is the next meal, and the big plate has the day's Approve.
  await page.locator(".coming, .next-meal").getByRole("link", { name: "Approve" }).click();
};
/** Tomorrow's lunch or dinner, through the calendar. */
const openMeal = async () => {
  await openDate(page, tomorrow);
  await coming(page).locator("button.meal-line").first().click();
  await sheet(page).locator(".meal-sheet").waitFor();
};
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await page.goto(APP);
await openMeal();
await phoneBack();
ok(at() === "/" && !(await sheet(page).count()), "the phone's back closes a meal and stays on Meals");
await openMeal();
await sheet(page).getByRole("button", { name: "Who's eating" }).click();
await sheet(page).getByText(/^Done, cook for/).waitFor();
await phoneBack();
ok(at() === "/" && !(await sheet(page).count()), "and one back closes Who's eating, opened from the meal");
await tab(page, "House");
await btn(page, "All payments").click();
await sheet(page).waitFor();
await phoneBack();
ok(at() === "/house" && !(await sheet(page).count()), "on House too");
await phoneBack();
ok(at() === "/", "and the next back is the tab before");

// Dish names on a meal: whole and tappable, and a dish comes back to Meals.
await openMeal();
await sheet(page).locator(".dish-link").nth(1).waitFor();
await settle(); // the sheet has slid up
const hidden = await covered(".sheet .dish-link");
ok(!hidden.length, `no dish name on a meal is covered${hidden.length ? `: ${hidden}` : ""}`);
const second = await sheet(page).locator(".dish-link").nth(1).innerText();
await sheet(page).locator(".dish-link").nth(1).click();
await page.waitForURL(/dish\//);
ok((await page.locator(".top h1").innerText()) === second, `a tap on ${second} opens ${second}`);
await appBack();
ok(at() === "/" && !(await sheet(page).count()), "‹ on a dish returns to Meals");

// What starts in Meals ends in Meals.
await openMeal();
await sheet(page).getByRole("link", { name: "Change dish" }).click();
await page.waitForURL(/\/pick\//);
await appBack();
ok(at() === "/", "‹ on Pick, opened from a meal, returns to Meals");
await approved(false);
await page.waitForTimeout(10_500);
await page.goto(APP);
await openTomorrow();
await page.getByText(/^Approve .+\?$/).waitFor();
await appBack();
ok(at() === "/", "‹ on Approve returns to Meals");
await openTomorrow();
await page.getByRole("link", { name: "Change", exact: true }).first().click();
await page.locator(".card-dish").nth(3).click();
await save(); // picking never approves: it leads to "Approve {Day}?"
await btn(page, /^Approve /).click();
await page.getByText("What's at home?").waitFor();
await page.locator(".bottom-bar .btn").click();
await settle();
ok(at() === "/" && (await says("added for ")), "picking, approving and what it needs, all from Meals, ends in Meals and says what was added");
const far = (await home.day(20)).d;
await openDate(page, far);
await coming(page).getByText("Pick lunch").click();
await page.locator(".card-dish").nth(1).click();
await btn(page, /^Next/).click();
await page.waitForURL(/dinner/);
await page.locator(".card-dish").nth(2).click();
await save();
await settle();
await page.goto(APP);
await openDate(page, far);
ok(!/Pick/.test(await coming(page).innerText()), "a day far ahead, picked from the calendar, says what it is");
await page.screenshot({ path: `${w.OUT}/far-day-saved.png` });

// Taste and diet: under your initial, two steps, and back to it.
await page.getByRole("link", { name: "Your profile" }).click();
await page.getByRole("link", { name: /Taste and diet/ }).click();
await btn(page, "Next").click();
await page.locator(".dish-tile").first().waitFor();
await save();
ok(at() === "/settings", "Taste and diet, changed in two steps, ends where it was opened");

// To Groceries and the list, and back the same way.
await page.goto(APP);
await tab(page, "Groceries");
await settle();
ok(at() === "/groceries", "the tab opens Groceries");
await page.getByRole("link", { name: /Shopping list/ }).click();
await settle();
await appBack();
ok(at() === "/groceries", "‹ on the shopping list returns to Groceries");
await page.getByRole("link", { name: /At home/ }).click();
await settle();
await appBack();
ok(at() === "/groceries", "and ‹ on At home");
await phoneBack();
ok(at() === "/", "and the phone's back from there returns to Meals");
await tab(page, "House");
await page.getByRole("link", { name: /salary/i }).click();
await page.waitForURL(/money/);
await appBack();
ok(at() === "/house", "‹ on the salary returns to House");
await w.done();
