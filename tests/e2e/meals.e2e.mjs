// Meals: the next meal big on top, the meals after it, the calendar, and in the strip above the tabs only
// what waits for an answer. In two homes:
//   Veer's, dinner only, at 5 PM: what each day says and where it leads, what the cook asked for, and
//   nothing left over once all is answered.
//   Priya's, lunch and dinner, at 10 PM: what a meal says while its okra goes from needed to in the cart,
//   ordered and bought; who approved it; "Was it cooked?" and its Undo; how it was; who's eating, guests
//   and a few days away; adding a dish, and asking the person who approved the meal.
// The phone's clock is moved, so it can run at any hour. Needs: pnpm db:local, pnpm dev:stack, the web app
// on :5173. Pictures: build/e2e-shots/meals/.
import { APP, ask, asks, btn, clockAt, coming, homeName, homeOf, laterToAll, openDate, setUpHome, sheet, strip, walk } from "./lib.mjs";

const w = await walk("meals");
const { ok, sees, shot, bug, db } = w;
const open = async (p) => {
  await p.goto(APP);
  await p.locator(".next-meal").waitFor();
  await p.waitForTimeout(700);
};
const kicker = async (p) => (await p.locator(".nm-words > span").first().innerText()).trim();

// ---------- Veer's home: dinner only, the cook comes at 6:30 PM, and it is 5 PM ----------
{
  const veer = await w.phone();
  await clockAt(veer, "17:00");
  const HOME = homeName("Testy");
  await setUpHome(veer, { home: HOME, name: "Veer", arrives: "18:30", meals: ["Dinner"] });
  await laterToAll(veer);
  const home = await homeOf(w, HOME);
  const [today, next, after] = [await home.day(0), await home.day(1), await home.day(2)];

  // A brand-new home's first plan is two days: the first to approve is offered, and nothing asks a second time.
  await open(veer);
  const approveLink = async () => (await coming(veer).getByRole("link", { name: /^Approve/ }).allInnerTexts()).join();
  ok((await approveLink()) === `Approve ${next.name}`, `a new home's first day, ${next.name}, is there to approve`);
  await openDate(veer, after.d);
  ok((await approveLink()) === "Approve", `and so is ${after.name}, when it is opened`);
  await veer.locator(`#day-${after.d}`).click();
  await sees(coming(veer).getByText("Coming up"), "a second tap on the date goes back to what is coming up");
  ok((await strip(veer).count()) === 0, "and no strip repeats it");
  await shot(veer, "new-home-two-days");

  // From here on this home has been planning for a while.
  await db.query("update public.households set created_at = now() - interval '30 days' where id = $1", [home.id]);
  await open(veer);
  ok((await kicker(veer)) === "Tonight", "tonight's dinner is on top, even with nothing picked");
  ok((await veer.locator(".next-meal").getByRole("link", { name: "Pick dinner" }).count()) === 1, "with one way to pick it");
  ok((await strip(veer).count()) === 0, "and no strip saying the same");
  ok((await coming(veer).locator(".meal-line").count()) === 2, "the two meals after it are under it");
  ok((await veer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), "the page doesn't slide sideways");
  await shot(veer, "first-open");
  await veer.locator(".mcal-month").click();
  ok((await veer.locator(".mcal button.mcal-d").count()) === 35, "the month opens to five weeks");
  const far = (await home.day(34)).d;
  await openDate(veer, far);
  await shot(veer, "last-days", true);
  await coming(veer).getByText("Pick dinner").click();
  await veer.waitForURL(/\/pick\/.*flow=1/);
  await btn(veer, "Back").click();
  await veer.locator(".next-meal").waitFor();
  await veer.waitForTimeout(400);
  ok((await veer.locator(`#day-${far}`).getAttribute("aria-pressed")) === "true", "and coming back finds the calendar where it was");
  await home.plan(far, "dinner", ["rajma"]);
  await veer.waitForTimeout(10_500);
  await veer.reload();
  await veer.locator(".next-meal").waitFor();
  await openDate(veer, far);
  await sees(coming(veer).getByText("Rajma"), "food picked for the last of the five weeks shows there");

  // Tonight picked, not approved: its own sheet has the Approve.
  await home.plan(today.d, "dinner", ["rajma"]);
  await open(veer);
  await shot(veer, "tonight-picked");
  await veer.locator(".nm-open").click();
  await sees(sheet(veer).getByRole("link", { name: "Approve today" }), "tonight's food can be approved from tonight's meal");
  await shot(veer, "tonight-to-approve");
  await veer.keyboard.press("Escape");

  // Approved: its ingredients are still the family's to check.
  await home.as("select public.confirm_day($1, $2)", [home.id, today.d]);
  await open(veer);
  ok((await veer.locator(".nm-words h2").innerText()) === "Rajma", "tonight's dish is on top");
  let all = await asks(veer);
  ok(all.length === 1 && all[0] === "Check today's ingredients", "the strip asks one thing: check tonight's ingredients");
  await shot(veer, "today-approved-check-it");
  await coming(veer).getByRole("link", { name: `Approve ${next.name}` }).click();
  await veer.getByText(`Approve ${next.name}?`).waitFor();
  await home.as("select public.confirm_day($1, $2)", [home.id, next.d]);
  await open(veer);
  ok(!(await approveLink()).includes(next.name), `with ${next.name} approved, nothing asks about it`);
  await shot(veer, "next-day-approved");

  // Everything answered: no strip at all.
  await db.query("update public.meals set checked_at = now(), checked_by = 'family' where household_id = $1 and date = any($2)", [home.id, [today.d, next.d]]);
  await open(veer);
  ok((await strip(veer).count()) === 0, "nothing needs anyone: no strip");
  await shot(veer, "nothing-to-do");
  await coming(veer).locator(".meal-line").first().click();
  const opened = (await veer.locator(".meal-sheet .muted").innerText()).trim();
  ok(opened === `${next.name} dinner`, `a tap on a coming meal opens that meal (${opened})`);
  await veer.keyboard.press("Escape");

  // The cook asks for something: the strip says it, and Groceries has the yes and the no.
  const asked = async (name) => db.query("insert into public.shopping_items (household_id, name, item_id, status, for_date, for_meals, source, added_by) select $1, i.name, i.id, 'out', $2, '{dinner}', 'cook', 'Rekha' from public.items i where i.name = $3", [home.id, next.d, name]);
  await asked("Paneer");
  await open(veer);
  await ask(veer, "Rekha asked for Paneer");
  ok((await asks(veer))[0] === "Rekha asked for Paneer", "what the cook asked for takes the strip");
  await shot(veer, "cook-asked");
  await strip(veer).getByRole("link", { name: "See" }).click();
  await veer.waitForURL(/groceries/);
  await sees(veer.getByRole("heading", { name: "Rekha asked for 1" }), "See opens it in Groceries, under the cook's name");
  await shot(veer, "cook-asked-in-groceries");
  await btn(veer, "Approve").click();
  await veer.waitForTimeout(1000);
  ok(!(await w.one("select public.home_facts($1)->'list'->0->>'waiting' = 'true' as waits", [home.id]).catch(() => ({}))).waits, "Approve is saved");
  await open(veer);
  all = await asks(veer);
  ok(!all.some((t) => t.includes("asked for")), "approving it clears it from the strip");
  ok(!all.some((t) => t.startsWith("Buy")), "and buying is left to Groceries");
  await asked("Curd");
  await veer.goto(`${APP}/groceries`);
  await btn(veer, "Say no to Curd").click();
  await sees(veer.getByText("Curd taken off the list"), "a no takes it off the list");
  await veer.waitForTimeout(800);
  await open(veer);
  ok(!(await asks(veer)).some((t) => t.includes("Curd")), "and off the strip");

  // Nothing from the old Today and Week is left on the page.
  const page = await veer.locator("body").innerText();
  for (const gone of ["Updates", "Share menu on WhatsApp", "Alert me on this phone", "at a glance", "Minimise", "Looks good", "Suggestions from home", "This week", "Your food", "Next week", "Taste and diet", "Send the menu"]) ok(!page.includes(gone), `no "${gone}" on Meals`);

  // The cook is off one day: the home says once what it does instead.
  await home.as("select public.set_cook_leave($1, $2, true)", [home.id, (await home.day(4)).d]);
  await open(veer);
  const offDay = veer.locator(`#day-${(await home.day(4)).d}`);
  await sees(offDay.getByText("Off", { exact: true }), "a day off says so in the calendar");
  await openDate(veer, (await home.day(4)).d);
  await shot(veer, "a-day-off");
  await coming(veer).getByText("Rekha is on leave").click();
  await btn(sheet(veer), "Eating out").click();
  await sheet(veer).waitFor({ state: "detached" });
  await sees(coming(veer).getByText("Eating out"), "and what the home does instead");
  // The cook comes after all, on a day that is off every week: said on the day itself, which then gets its meals.
  await db.query("update public.links set leave_dates = '{}', days_off = array[to_char($2::date, 'dy')] where household_id = $1", [home.id, (await home.day(4)).d]);
  await open(veer);
  await openDate(veer, (await home.day(4)).d);
  await coming(veer).getByText("Rekha is off").click();
  await shot(veer, "the-cook-is-coming");
  await btn(sheet(veer), "Rekha is coming").click();
  await sheet(veer).waitFor({ state: "detached" });
  await coming(veer).getByText("Rekha is off").waitFor({ state: "detached" });
  await sees(coming(veer).getByText(/Pick/), "the day can be picked like any other");
  ok(!(await offDay.getByText("Off", { exact: true }).count()), "and the calendar no longer says Off");
  await shot(veer, "coming-on-a-day-off");
  await veer.context().close();
}

// ---------- Priya's home: lunch and dinner, and it is 10 PM ----------
const priya = await w.phone();
await clockAt(priya, "22:00");
const HOME = homeName("Sharma");
await setUpHome(priya, { home: HOME });
await laterToAll(priya);
const home = await homeOf(w, HOME);
const [today, tomorrow, after] = [await home.day(0), await home.day(1), await home.day(2)];
await db.query("update public.households set created_at = now() - interval '30 days' where id = $1", [home.id]);
// Today: lunch and dinner planned and approved; the cook said lunch was done at 1:40 PM, and started dinner.
for (const [meal, dishes] of [["lunch", ["aloo_gobi", "roti"]], ["dinner", ["rajma"]]]) {
  await home.plan(today.d, meal, dishes);
  await db.query("update public.meals set suggested = false, picked_at = now() - interval '1 day', approved_by = $2, approved_at = now() - interval '1 day', checked_at = now() - interval '20 hours', checked_by = 'cook' where household_id = $1 and date = $3 and meal = $4", [home.id, home.me, today.d, meal]);
}
const at = (meal, set) => db.query(`update public.meals set ${set} where household_id = $1 and date = $2 and meal = '${meal}'`, [home.id, today.d]);
await at("lunch", "cooked_at = ($2::date + time '13:40') at time zone 'Asia/Kolkata', started_at = ($2::date + time '12:50') at time zone 'Asia/Kolkata'");
await at("dinner", "started_at = ($2::date + time '19:10') at time zone 'Asia/Kolkata'");
// Tomorrow: approved, checked by the cook, and okra is needed for dinner. The day after: Sorted's idea, not approved.
await db.query("update public.meals set suggested = false, approved_by = $2, approved_at = now(), checked_at = now(), checked_by = 'cook' where household_id = $1 and date = $3", [home.id, home.me, tomorrow.d]);
await db.query("insert into public.shopping_items (household_id, name, for_date, for_meals, source, status) values ($1, 'Okra', $2, '{dinner}', 'family', 'out')", [home.id, tomorrow.d]);

/** One meal of a day, opened through the calendar. */
const line = (date, n) => ({
  click: async () => {
    if (await sheet(priya).count()) await priya.keyboard.press("Escape");
    await sheet(priya).waitFor({ state: "detached" });
    await openDate(priya, date);
    await coming(priya).locator(".meal-line").nth(n).click();
  },
});
/** What a day says when it is opened. */
const day = async (date) => {
  await openDate(priya, date);
  return coming(priya).innerText();
};
const read = async (which) => {
  await which.click();
  await sheet(priya).locator(".meal-sheet").waitFor();
  const text = await sheet(priya).innerText();
  await priya.keyboard.press("Escape");
  await sheet(priya).waitFor({ state: "detached" });
  return text;
};
await open(priya);
ok((await kicker(priya)).startsWith(`${tomorrow.name} lunch`), "late in the evening, tomorrow's lunch is next");
const dinnerLine = line(tomorrow.d, 1);
ok(/^Coming up/.test(await coming(priya).innerText()) && (await coming(priya).innerText()).includes(`${tomorrow.name} dinner`), "and the dinner after it comes up next");
await shot(priya, "late-evening", true);
let words = await read(dinnerLine);
ok(/Okra is needed/.test(words), "and opened, it says Okra is needed");
ok(/Approved by you/.test(words), "and who approved it");
ok(/Approve/.test(await day(after.d)), "a day not approved says Approve");
ok(/, cooked/.test(await day(today.d)), "today opens too, and in it lunch reads cooked");
await shot(priya, "a-day");
ok(/Cooked · Rekha said done at 1:40 PM/.test(await read(line(today.d, 0))), "and opened: the cook said done, and when");
ok((await asks(priya)).filter((t) => t === "Was dinner cooked?").length === 1, "after mealtime the strip asks once: Was dinner cooked?");

// Okra goes in the Zepto cart, is ordered, then paid.
await db.query("select public.zepto_srv_line_put($1, null, $2, 'Priya')", [home.id, JSON.stringify({ variant_id: "v-okra-e2e", store_product_id: "sp-okra", product_name: "Fresh Okra (Bhindi) 250 g", price_paise: 2900, quantity: 1 })]);
await open(priya);
words = await read(dinnerLine);
ok(/Okra is in your Zepto cart/.test(words) && !/is needed/.test(words), "and it says it is in the Zepto cart");
const order = (await w.one("select public.zepto_srv_order_placed($1, $2, 'Z-E2E', 'awaiting_payment', 'CREATED', 2900, '[]', null) as id", [home.id, home.me])).id;
await open(priya);
ok(/Okra is ordered on Zepto, waiting for payment/.test(await read(dinnerLine)), "ordered: waiting for payment");
await db.query("select public.zepto_srv_order_status($1, 'paid', 'SUCCESS')", [order]);
await open(priya);
words = await read(dinnerLine);
ok(/Okra is bought/.test(words) && !/is needed/.test(words), "paid: okra is bought");

// Was dinner cooked? No, in red, with an Undo; then Yes, in green.
const dinner = () => w.one("select cooked_at is not null as c, not_cooked_at is not null as n, cooked_by from public.meals where household_id = $1 and date = $2 and meal = 'dinner'", [home.id, today.d]);
await (await ask(priya, "Was dinner cooked?")).getByRole("button", { name: "No", exact: true }).click();
await sees(priya.locator(".strip.no").getByText("Dinner marked as not cooked"), "not cooked is said in red");
await shot(priya, "not-cooked-red");
ok((await dinner()).n, "and saved");
await btn(strip(priya), "Undo").click();
await priya.locator(".strip.no").waitFor({ state: "detached" });
await ask(priya, "Was dinner cooked?");
const undone = await dinner();
ok(!undone.n && !undone.c, "Undo takes it back, and it asks again");
await (await ask(priya, "Was dinner cooked?")).getByRole("button", { name: "Yes", exact: true }).click();
await sees(priya.locator(".strip.go").getByText("Dinner marked as cooked"), "cooked is said in green");
await shot(priya, "cooked-green");
await priya.locator(".strip.go").waitFor({ state: "detached", timeout: 8000 });
ok(true, "and it leaves after a few seconds");
const said = await dinner();
ok(said.c && said.cooked_by === home.me, "saved on the meal, with who said it");
await line(today.d, 1).click();
await sees(sheet(priya).getByText(/Cooked · Priya said so at/), "the meal says who said it, and when");
await btn(sheet(priya), "Not cooked? Undo").click();
await sees(sheet(priya).getByText("Was dinner cooked?"), "it can be undone from the meal too");
await btn(sheet(priya), "No").click();
await sees(sheet(priya).getByText(/Not cooked · Priya said so at/), "and answered there");
await priya.keyboard.press("Escape");

// After the meal, how it was: on the dish, for each dish.
const rate = async (dish, how) => {
  await line(today.d, 0).click();
  await sheet(priya).getByRole("link", { name: dish }).click();
  await priya.getByRole("group", { name: "How was it?" }).getByRole("button", { name: how }).click();
  await priya.waitForTimeout(700);
  ok((await priya.getByRole("button", { name: how }).getAttribute("aria-pressed")) === "true", `${dish}: ${how}`);
  await shot(priya, `rated-${how.toLowerCase().replace(" ", "-")}`);
  await btn(priya, "Back").click();
  await priya.locator(".next-meal").waitFor();
};
await rate("Aloo gobi", "Loved it");
await rate("Roti", "Not again");
const rated = (await db.query("select d.dish_id, f.rating from public.dish_feedback f join public.meal_dishes d on d.meal_id = f.meal_id and d.position = f.position join public.meals m on m.id = f.meal_id where m.household_id = $1 order by d.position", [home.id])).rows;
ok(JSON.stringify(rated) === JSON.stringify([{ dish_id: "aloo_gobi", rating: "loved" }, { dish_id: "roti", rating: "not_again" }]), "both are saved");

// Who's eating opens on the meal tapped, every time. (The day after is approved first.)
await db.query("update public.meals set suggested = false, approved_by = $2, approved_at = now(), checked_at = now(), checked_by = 'cook' where household_id = $1 and date = $3", [home.id, home.me, after.d]);
await priya.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await open(priya);
const who = async (which) => {
  await which.click();
  await btn(sheet(priya), "Who's eating").click();
  await sheet(priya).getByText(/^Who's eating/).waitFor();
};
for (const [date, n, title] of [[tomorrow.d, 1, `${tomorrow.name} dinner`], [after.d, 0, `${after.name} lunch`], [tomorrow.d, 1, `${tomorrow.name} dinner`]]) {
  await who(line(date, n));
  const got = await sheet(priya).locator("h3").innerText();
  ok(new RegExp(`^Who's eating ${title}\\?$`, "i").test(got), `Who's eating opens on the meal tapped: ${got}`);
  await btn(sheet(priya), /^Done, cook for/).click();
  await sheet(priya).waitFor({ state: "detached" });
}
await who(dinnerLine);
await btn(sheet(priya), "More").click();
await btn(sheet(priya), "More").click();
await sheet(priya).getByRole("switch", { name: "You eating" }).click();
await sees(btn(sheet(priya), "Done, cook for 5"), "two guests and you out: cook for 5 of a home of 4");
await shot(priya, "whos-eating");
await btn(sheet(priya), "Done, cook for 5").click();
await priya.waitForTimeout(800);
ok(/2 guests/.test(await read(dinnerLine)), "the guests show on the meal");
ok((await w.one("select private.people_for($1, $2, 'dinner') as n", [home.id, tomorrow.d])).n === 5, "and the cook is told 5");
await who(dinnerLine);
await btn(sheet(priya), "Fewer").click();
await btn(sheet(priya), "Fewer").click();
await sheet(priya).getByRole("switch", { name: "You eating" }).click();
await btn(sheet(priya), "Late").click();
await sees(sheet(priya).getByText("Late, food kept aside"), "or late, with food kept aside");
await btn(sheet(priya), "On time").click();
await btn(sheet(priya), "Done, cook for 4").click();

// Away for a few days: one go marks every meal, Meals says so, and "Not going after all" undoes it.
await who(dinnerLine);
await btn(sheet(priya), "Someone's away for a few days").click();
await sheet(priya).getByRole("group", { name: "Back on" }).locator(".day").nth(2).click();
ok((await sheet(priya).locator(".line").innerText()).includes("for 3 days"), "the form says how long: 3 days");
ok((await sheet(priya).getByRole("button", { name: /^Done/ }).count()) === 0, "one main button on the several-days form");
await shot(priya, "away-form");
await btn(sheet(priya), "Mark away").click();
await sees(priya.getByText(/You are marked away till/), "Mark away says it is done");
const outs = async () => (await w.one("select count(*)::int as n from public.meal_notes where household_id = $1 and kind = 'out'", [home.id])).n;
ok((await outs()) === 6, "saved: out of lunch and dinner for three days");
ok((await sheet(priya).count()) === 0, "the sheet closes back to Meals");
const awayLine = priya.getByRole("button", { name: /You are away (from \w+ )?till/ });
await sees(awayLine, "Meals says who is away");
ok((await awayLine.count()) === 1, "once for the whole trip");
ok(new RegExp(`You are away from ${tomorrow.name} till`).test(await awayLine.innerText()), "and from when, as it hasn't begun");
await shot(priya, "away-on-the-day", true);
await awayLine.click();
await btn(sheet(priya), "Not going after all").click();
await sees(priya.getByText("You are back in every meal"), "Not going after all undoes it");
ok((await awayLine.count()) === 0 && (await outs()) === 0, "nothing says away, and nobody is out of any meal");

// The same form, from Add on Meals: no meal has to be opened first.
await btn(priya, "Add").click();
await sheet(priya).getByText("Away for a few days").click();
await sees(sheet(priya).getByRole("group", { name: "First day away" }), "Away for a few days, under Add, opens the form");
ok((await btn(sheet(priya), /Just this meal/).count()) === 0, "with no way back to a meal nobody opened");
await sheet(priya).getByRole("group", { name: "First day away" }).locator(".day").nth(1).click();
await shot(priya, "away-from-meals");
await btn(sheet(priya), "Mark away").click();
await sees(priya.getByText(/You are marked away till/), "marked away from there");
ok((await outs()) > 0 && (await sheet(priya).count()) === 0, "saved, and back on Meals");
await awayLine.click();
await btn(sheet(priya), "Not going after all").click();
await sees(priya.getByText("You are back in every meal"), "and undone");

// Anyone adds a dish to a planned meal: straight in, on top of what is there.
const food = async () => (await db.query("select d.name from public.meal_dishes d join public.meals m on m.id = d.meal_id where m.household_id = $1 and m.date = $2 and m.meal = 'dinner' order by d.position", [home.id, tomorrow.d])).rows.map((r) => r.name);
const addDish = async (typed, button) => {
  await dinnerLine.click();
  await sheet(priya).getByRole("link", { name: button }).click();
  await priya.locator(".card-dish").first().waitFor();
  await priya.getByPlaceholder(/Search dishes/).fill(typed);
  const row = priya.locator(".card-dish").first();
  const name = await row.locator(".name").innerText();
  await row.click();
  return name;
};
const before = await food();
const added = await addDish("chole", "Change dish");
await sees(priya.locator(".bar-sum", { hasText: [...before, added].join(", ") }), `Change opens with what is planned, and ${added} is added to it`);
await priya.getByPlaceholder(/Search dishes/).fill(before[0]);
ok((await priya.locator(".card-dish").filter({ has: priya.getByText(before[0], { exact: true }) }).first().getAttribute("aria-pressed")) === "true", "a dish already in the meal shows as picked, so it can't go in twice");
await shot(priya, "add-a-dish");
await btn(priya, /^Save /).click();
await priya.waitForTimeout(1000);
const now = await food();
ok(now.join() === [...before, added].join(), `added after what was planned: ${now.join(", ")}`);

// The same dinner approved by someone else at home: the change goes to them, and the meal stays as it is.
const rohan = await w.one("insert into public.members (household_id, username, status) values ($1, 'Rohan', 'active') returning id", [home.id]);
await db.query("update public.meals set approved_by = $2, approved_at = now(), suggested = false where household_id = $1 and date = $3 and meal = 'dinner'", [home.id, rohan.id, tomorrow.d]);
await open(priya);
ok(/Approved by Rohan/.test(await read(dinnerLine)), "the meal says Rohan approved it");
const more = await addDish("aloo gobi", "Ask Rohan to change it");
await sees(priya.getByText(/Rohan approved this meal/), "Pick says it goes to Rohan to OK");
await btn(priya, "Ask Rohan").click();
await sees(priya.getByText(/Asked Rohan\. .* changes once Rohan says yes/), "and that Rohan was asked");
ok(/Asked Rohan for .*waiting/.test(await read(dinnerLine)), "the meal shows what was asked");
await shot(priya, "asked-the-approver", true);
ok((await food()).join() === now.join(), "the approved dinner did not change");
const waiting = (await db.query("select names from public.meal_change_requests where household_id = $1 and status = 'open'", [home.id])).rows;
ok(waiting.length === 1 && waiting[0].names.join() === [...now, more].join(), "Rohan has one request, with the dish added");
await w.done();
