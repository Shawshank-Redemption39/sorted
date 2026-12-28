// This week: the calendar with the meals of the next seven days or of one date, who's eating one meal,
// being away for a few days, and adding a dish to any day (food someone else approved goes to them to OK).
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/week/.
import { APP, btn, homeName, homeOf, laterToAll, setUpHome, sheet, tab, walk } from "./lib.mjs";

const w = await walk("week");
const { db, ok, sees, shot } = w;
const priya = await w.phone();
const HOME = homeName("Sharma");
await setUpHome(priya, { home: HOME });
await laterToAll(priya);
const home = await homeOf(w, HOME);
const [today, tomorrow] = [(await home.day(0)).d, (await home.day(1)).d];
await home.plan(tomorrow, "lunch", ["rajma", "plain_rice"]);
await home.plan(tomorrow, "dinner", ["dal_tadka", "roti"]);
const dinner = async () => (await db.query("select d.name from public.meal_dishes d join public.meals m on m.id = d.meal_id where m.household_id = $1 and m.date = $2 and m.meal = 'dinner' order by d.position", [home.id, tomorrow])).rows.map((r) => r.name);
await priya.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await priya.goto(APP);
await tab(priya, "Week");

// Seven days, or the one that is tapped; it stays after a reload, and a second tap brings all back.
const days = priya.locator(".week-day");
const day = priya.locator(`#meals-${tomorrow}`);
const date = priya.locator(`#day-${tomorrow}`);
await sees(day, "opens on the days ahead");
ok((await days.count()) === 7, "seven of them");
await shot(priya, "seven-days", true);
await date.click();
ok((await days.count()) === 1 && (await day.count()) === 1, "a tap on a date shows only that day");
await shot(priya, "one-day", true);
await priya.reload();
await day.waitFor();
ok((await days.count()) === 1, "and still does after a reload");
await btn(priya, "Show all seven days").click();
ok((await days.count()) === 7, "one tap brings the seven back");
await date.click();
await date.click();
ok((await days.count()) === 7, "and so does a second tap on the date");
ok((await priya.locator(`#day-${today}`).getAttribute("class")).includes("today"), "today is marked");

// "For 4" under a meal opens who eats that one: a guest more, saved, and the count follows.
for (const round of [1, 2]) {
  await day.getByRole("button", { name: /^Who's eating/ }).last().click();
  await sheet(priya).getByText(/^Who's eating/).waitFor();
  if (round === 1) {
    await shot(priya, "whos-eating");
    await sheet(priya).getByRole("button", { name: "More" }).click();
    await sheet(priya).getByRole("button", { name: "Done, cook for 5" }).click();
  } else {
    await sheet(priya).getByRole("button", { name: "Fewer" }).click();
    await sheet(priya).getByRole("button", { name: "Done, cook for 4" }).click();
  }
  await sheet(priya).waitFor({ state: "detached" });
  await sees(day.getByRole("button", { name: /^Who's eating/ }).last().getByText(round === 1 ? "For 5" : "For 4"), round === 1 ? "one guest more: for 5" : "and back to 4");
  await priya.waitForTimeout(500); // the shield against a double tap
}

// Away for a few days, from Add: one go marks every meal, and "Not going after all" undoes it.
await btn(priya, "Add").click();
await sheet(priya).getByText("Away for a few days").click();
await sheet(priya).getByRole("group", { name: "First day away" }).locator(".day", { hasText: String(Number(tomorrow.slice(8))) }).first().click();
await sheet(priya).getByRole("group", { name: "Back on" }).locator(".day").nth(2).click();
await sees(sheet(priya).getByText(/for 3 days/), "the form says how long: 3 days");
await shot(priya, "away-form");
await btn(sheet(priya), "Mark away").click();
await sees(priya.getByText(/You are marked away till/), "marked away");
await sheet(priya).waitFor({ state: "detached" });
const outs = async () => (await w.one("select count(*)::int as n from public.meal_notes where household_id = $1 and kind = 'out'", [home.id])).n;
ok((await outs()) === 6, "saved: out of lunch and dinner for three days");
const line = priya.getByRole("button", { name: /You are away/ });
await line.waitFor();
ok((await line.count()) === 1, "being away is said once, above the days");
await shot(priya, "away-on-week", true);
await line.click();
await btn(sheet(priya), "Not going after all").click();
await sees(priya.getByText("You are back in every meal"), "undone");
ok((await outs()) === 0, "and nobody is out of any meal");
await priya.waitForTimeout(500);

// A dish, from Add: the day and the meal, then Pick with what is planned already on it.
const before = await dinner();
const addDish = async (typed) => {
  await btn(priya, "Add").click();
  await sheet(priya).locator(`.day`, { hasText: String(Number(tomorrow.slice(8))) }).first().click();
  await btn(sheet(priya), "Dinner").click();
  await shot(priya, `add-${typed}`);
  await sheet(priya).getByText("A dish", { exact: true }).click();
  await priya.waitForURL(`${APP}/pick/${tomorrow}/dinner`);
  await priya.locator(".bar-sum").waitFor();
  await priya.getByPlaceholder(/Search dishes/).fill(typed);
  await priya.locator(".ptile[aria-pressed=false]").first().click();
};
await addDish("chole");
await btn(priya, /^Save /).click();
await priya.waitForURL((u) => !u.pathname.startsWith("/pick"));
const after = await dinner();
ok(after.length === before.length + 1 && before.every((x, i) => after[i] === x), `added after what was planned: ${after.join(", ")}`);

// Dinner approved by someone else at home: the dish goes to them, and the meal stays as it is.
const rohan = (await w.one("insert into public.members (household_id, username, status) values ($1, 'Rohan', 'active') returning id", [home.id])).id;
await db.query("update public.meals set approved_by = $2, approved_at = now(), suggested = false where household_id = $1 and date = $3 and meal = 'dinner'", [home.id, rohan, tomorrow]);
await priya.waitForTimeout(10_500);
await priya.goto(`${APP}/week`);
await days.first().waitFor();
await addDish("aloo");
await sees(priya.getByText(/^Rohan approved this meal/), "Priya is told Rohan approved it");
await btn(priya, "Ask Rohan").click();
await priya.getByText(/Asked Rohan/).first().waitFor();
ok((await dinner()).join() === after.join(), "the approved dinner did not change");
const asked = (await db.query("select names from public.meal_change_requests where household_id = $1 and status = 'open'", [home.id])).rows;
ok(asked.length === 1 && asked[0].names.length === after.length + 1, "Rohan has one request, with the dish added");
await priya.goto(`${APP}/week`);
await sees(day.getByText(/^Waiting for Rohan to OK/), "and the day says it is waiting");
await shot(priya, "asked-the-approver", true);
await w.done();
