// Food and its numbers: picking (not cooking first, staples in one tap, Hindi words find dishes), a
// dish's page (every ingredient, its amounts, a plate's calories and cost, leaving something out for
// one meal), checking what's at home, calories in each meal, and the week's food against a budget.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/food/.
import { APP, btn, clearPicked, coming, homeName, homeOf, laterToAll, openDate, setUpHome, sheet, walk } from "./lib.mjs";

const w = await walk("food");
const { db, ok, sees, shot } = w;
const page = await w.phone();
const HOME = homeName("Iyer");
await setUpHome(page, { home: HOME, name: "Meera", cook: "Lakshmi" });
await laterToAll(page);
const home = await homeOf(w, HOME);
const [today, next, after] = [await home.day(0), await home.day(1), await home.day(2)];

// Pick: dishes are on the first screen; the day, who eats and "Not cooking?" are one tap away above them.
await page.goto(`${APP}/pick/${next.d}/lunch`);
const row = page.locator(".card-dish");
await row.first().waitFor();
await page.locator(".bar-sum").waitFor();
const out = await page.getByRole("button", { name: "Not cooking?" }).boundingBox();
const first = await row.first().boundingBox();
ok(out.y < first.y, "Not cooking? sits above the list of dishes");
ok(first.y + first.height * 3 < 844 * 0.7, "and dishes show without scrolling");
await shot(page, "pick-opens");
await page.locator(".pick-title").click();
await sees(sheet(page).getByText("Which meal?"), "the title opens the day and the meal");
await shot(page, "pick-which-meal");
await btn(sheet(page), "Dinner").click();
await btn(sheet(page), "Done").click();
await page.waitForURL(new RegExp(`/pick/${next.d}/dinner`));
await sees(page.locator(".pick-title", { hasText: "dinner" }), "another meal, in place of this one");
await page.waitForTimeout(500);
await page.locator(".pick-title").click();
await page.waitForTimeout(400);
await page.goBack();
await page.waitForTimeout(500);
ok((await sheet(page).count()) === 0 && page.url().endsWith("/dinner"), "the phone's back closes the pop-up, and stays");
await page.locator(".pick-title").click();
await btn(sheet(page), "Lunch").click();
await btn(sheet(page), "Done").click();
await page.waitForURL(new RegExp(`/pick/${next.d}/lunch`));
await row.first().waitFor();
await page.waitForTimeout(500);
await page.getByRole("button", { name: /^For 4, medium spice/ }).click();
await sees(sheet(page).getByText("Cooking for 4"), "who eats and how spicy are behind one line");
await shot(page, "pick-who");
await btn(sheet(page), "Done").click();
await page.waitForTimeout(500);
await btn(page, "Not cooking?").click();
await sees(btn(sheet(page), "Eating out"), "Eating out is one tap further");
await shot(page, "pick-not-cooking");
await btn(sheet(page), "Back to dishes").click();
await page.waitForTimeout(500);
// Staples: one tap each, no typing. (What Sorted suggested is cleared first.)
await clearPicked(page);
const staple = await page.getByRole("button", { name: "Rice", exact: true }).boundingBox();
ok(staple && staple.y < first.y, "rice, roti and dal are one-tap chips above the dishes");
await page.getByRole("button", { name: "Roti", exact: true }).click();
await page.getByRole("button", { name: "Dal", exact: true }).click();
await sees(page.locator(".bar-sum", { hasText: "Roti, Dal tadka" }), "tapping Roti and Dal adds roti and dal tadka to the meal");
await shot(page, "pick-staples");
await page.locator(".bar-sum").click();
await sees(sheet(page).getByRole("button", { name: "Remove Roti" }), "a tap on what is picked lists it, to take things off");
await shot(page, "pick-picked");
await btn(sheet(page), "Done").click();
await page.waitForTimeout(500);
await page.getByRole("button", { name: "Roti", exact: true }).click();
await page.getByRole("button", { name: "Dal", exact: true }).click();
ok((await page.locator(".bar-sum").count()) === 0, "tapping them again takes them off");
const search = page.getByPlaceholder(/Search dishes/);
await search.fill("chawal");
await sees(page.getByText("Steamed rice", { exact: true }), "searching chawal finds steamed rice");
await search.fill("zzzz");
await sees(page.getByText('Nothing matches "zzzz".'), "nothing found is said");
await sees(btn(page, "Add your own dish"), "with adding your own right there");
await shot(page, "pick-nothing-found");
await search.fill("rajma");
await row.filter({ has: page.getByText("Rajma", { exact: true }) }).click();
await search.fill("jeera rice");
await row.filter({ has: page.getByText("Jeera rice", { exact: true }) }).click();
ok(/Rajma, Jeera rice\s+₹\d+ · \d+ kcal a plate/.test(await page.locator(".bar-sum").innerText()), "the pick adds up: its dishes, the cost and calories a plate");
await btn(page, /^Save /).click();
await page.waitForURL((u) => !u.pathname.startsWith("/pick"));

// The dish's page: amounts for the people eating, and a plate's calories and cost.
const dish = async (d, meal, id) => w.one("select m.id, x.position from public.meals m join public.meal_dishes x on x.meal_id = m.id where m.household_id = $1 and m.date = $2 and m.meal = $3 and x.dish_id = $4", [home.id, d, meal, id]);
const rajma = await dish(next.d, "lunch", "rajma");
await page.goto(`${APP}/dish/${rajma.id}/${rajma.position}`);
await sees(page.getByText(/^about ₹\d+ · \d+ kcal · \d+ g protein a plate/), "a plate's cost, calories and protein");
ok(/\d/.test(await page.locator(".ingr .amt").first().innerText()), "each ingredient has its amount");
await shot(page, "dish", true);
// Leave the onion out, for this meal only.
await page.locator(".ingr", { hasText: "Onion" }).getByRole("button", { name: "Leave out" }).click();
await sees(page.getByText(/^was /), "leaving something out shows the new plate against the old");
await page.getByRole("button", { name: /only$/ }).click();
ok(/rajma \(pyaz nahi\)/.test(await page.locator(".script").innerText()), "and what Lakshmi's menu will say");
await shot(page, "dish-changed", true);
await btn(page, /^Save, /).click();
await page.waitForTimeout(1200);
const saved = await w.one("select left_out from public.meal_dishes where meal_id = $1 and position = $2", [rajma.id, rajma.position]);
ok(saved.left_out?.join() === "onion", "the onion is left out of this meal");
ok((await db.query("select 1 from public.dish_changes where household_id = $1", [home.id])).rowCount === 0, "and rajma stays as it is for every other meal");

// Every ingredient: main, garnish, masalas that run out, and the everyday ones always at home.
await home.plan(after.d, "dinner", ["chicken_biryani"]);
const biryani = await dish(after.d, "dinner", "chicken_biryani");
await page.goto(`${APP}/dish/${biryani.id}/${biryani.position}`);
for (const t of ["Chicken", "Mint", "Ginger garlic paste", "Whole spices (elaichi, laung, dalchini)", "To garnish", "Masalas and pastes"]) await sees(page.getByText(t, { exact: true }), `the dish page shows ${t}`);
await sees(page.getByText(/Always at home:.*Salt/), "and names the everyday masalas as always at home");
await shot(page, "chicken-biryani", true);
await page.goto(`${APP}/check/${after.d}`);
await sees(page.getByText("Ginger garlic paste"), "checking the day asks about ginger garlic paste");
ok((await page.getByText("Salt", { exact: true }).count()) === 0, "and never about salt");
await shot(page, "check-the-day", true);

// Each meal shows a plate's calories.
await page.goto(APP);
await db.query("update public.meals set suggested = false, approved_by = $3, approved_at = now() where household_id = $1 and date = $2", [home.id, after.d, home.me]);
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await page.goto(APP);
await openDate(page, after.d);
await coming(page).locator(".meal-line").last().click();
await sees(sheet(page).getByText(/^About \d+ calories, \d+ g protein/), "each planned meal shows calories a plate");
await shot(page, "meal-calories");
await page.keyboard.press("Escape");
// Breakfast: chai and coffee are one tap each, as rice and roti are at lunch, and only there.
await db.query("update public.links set meals = '{breakfast,lunch,dinner}' where household_id = $1", [home.id]);
await page.goto(`${APP}/pick/${after.d}/breakfast`);
await row.first().waitFor();
await sees(page.getByRole("button", { name: "Chai", exact: true }), "breakfast offers chai");
ok((await page.getByRole("button", { name: "Roti", exact: true }).count()) === 0, "and not roti");
await page.waitForTimeout(800);
await clearPicked(page);
await shot(page, "breakfast-nothing-picked");
await page.getByRole("button", { name: "Coffee", exact: true }).click();
await sees(page.locator(".bar-sum", { hasText: "Coffee" }), "one tap adds coffee");
await search.fill("Kanda poha");
await row.filter({ has: page.getByText("Kanda poha", { exact: true }) }).click();
await search.fill("");
await shot(page, "breakfast-coffee");
await btn(page, /^Save /).click();
await page.waitForTimeout(1500);
ok((await db.query("select 1 from public.meals m join public.meal_dishes d on d.meal_id = m.id where m.household_id = $1 and m.date = $2 and m.meal = 'breakfast' and d.dish_id = 'coffee'", [home.id, after.d])).rowCount === 1, "and it is saved");
await page.goto(`${APP}/meals`);
await openDate(page, after.d);
await shot(page, "breakfast-on-meals");
// This week's food against a budget: what was cooked, costed; the budget is set right there.
await home.plan(today.d, "lunch", ["palak_paneer", "roti"]);
await db.query("update public.meals set started_at = now(), cooked_at = now() where household_id = $1 and date = $2 and meal = 'lunch'", [home.id, today.d]);
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await page.goto(`${APP}/house`);
const week = page.getByRole("button", { name: /^Food this week/ });
await sees(week.filter({ hasText: /about ₹[1-9]/ }), "House says about what this week's food cost");
ok(/No budget set/.test(await week.innerText()), "with no budget to start");
await week.click();
await sees(sheet(page).getByText("Meals cooked"), "a tap opens the week");
await sheet(page).getByRole("button", { name: "₹3,000", exact: true }).click();
await sees(sheet(page).getByRole("img", { name: /of ₹3,000/ }), "a tap sets the weekly budget");
await shot(page, "food-week");
await sheet(page).getByText(/^About \d+ g protein a plate/).click();
await sees(sheet(page).locator(".protein-bars"), "and protein across the meals picked opens day by day");
await shot(page, "protein");
await page.keyboard.press("Escape");
await sees(page.getByText("of your ₹3,000 budget"), "and House shows the spend against it");
ok((await w.one("select food_budget_week_inr as n from public.households where id = $1", [home.id])).n === 3000, "saved for the home");
await w.done();
