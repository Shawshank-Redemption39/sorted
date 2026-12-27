// Pick first, then Approve: Priya picks the first day's lunch and dinner and approves the day, what it
// needs goes on the list, and Groceries counts it. The next day is approved as Sorted suggested it.
// Rahul joins and asks to change a meal Priya approved; Priya allows it, then keeps the next one as it is.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/approve-food/.
import { APP, ask, asks, btn, clockAt, coming, homeName, homeOf, laterToAll, openDate, setUpHome, sheet, strip, walk } from "./lib.mjs";

const w = await walk("approve-food");
const { bug, db, ok, sees, shot } = w;
const priya = await w.phone();
// Evening: Rekha has been today, so the first day is the family's to check, and the second is Rekha's.
await clockAt(priya, "20:00");
const HOME = homeName("Sharma");
await setUpHome(priya, { home: HOME });
await laterToAll(priya);
const home = await homeOf(w, HOME);
const [first, second] = [await home.day(1), await home.day(2)];
const main = (page) => page.locator(".bottom-bar .btn").first();
const approved = async (d) => (await w.one("select count(*)::int as n from public.meals where household_id = $1 and date = $2 and approved_by = $3", [home.id, d, home.me])).n;

// The first day: lunch, then dinner, then Approve; picking alone never approves.
await coming(priya).getByRole("link", { name: `Approve ${first.name}` }).click();
await sees(priya.getByText(`Approve ${first.name}?`), "the first day's Approve is on Meals");
await priya.getByRole("link", { name: "Change", exact: true }).first().click();
await priya.waitForURL(/\/pick\/.*lunch$/);
await priya.locator(".bar-sum").waitFor();
await priya.getByRole("button", { name: "Raita", exact: true }).click();
await main(priya).click();
await priya.waitForURL(/\/tomorrow\/[\d-]+$/);
await sees(priya.locator(".tdish", { hasText: "Raita" }), "Change on one meal comes back to Approve with the change on it");
await priya.goto(`${APP}/pick/${first.d}/lunch?flow=1`); // the calendar's "Pick lunch"
await priya.locator(".bar-sum").waitFor();
await shot(priya, "pick-lunch");
ok((await main(priya).innerText()) === `Next: ${first.name} dinner`, "after lunch comes dinner");
await main(priya).click();
await priya.waitForURL(/\/pick\/.*dinner\?flow=1/);
await priya.locator(".bar-sum").waitFor();
await shot(priya, "pick-dinner");
ok((await main(priya).innerText()) === `Next: approve ${first.name}`, "after dinner comes the approve");
await main(priya).click();
await priya.waitForURL(/\/tomorrow\/[\d-]+$/);
await sees(priya.getByText(`Approve ${first.name}?`), "both meals on one page, to approve");
ok((await approved(first.d)) === 0, "picking has not approved anything");
await shot(priya, "approve-after-picking", true);
await btn(priya, /^See all \d+ ingredients/).click();
await sees(sheet(priya).getByText(/Rekha has no visit before tomorrow. You tick what you have after you approve./), "every ingredient, and who checks them");
await shot(priya, "ingredients-you-check");
await btn(sheet(priya), "Done").click();
await priya.waitForTimeout(500);
await main(priya).click();
await priya.waitForURL(/needs$/);
ok((await approved(first.d)) === 2, "Approve approves both meals, by Priya");
await sees(priya.getByText("What's at home?"), "then what the day needs, to tick what is at home");
const needs = priya.locator(".needs-list .item");
const things = await needs.count();
await needs.first().getByRole("button", { name: "Have" }).click();
ok((await main(priya).innerText()) === `Add ${things - 1} to the cart`, "Have takes a thing out");
await shot(priya, "what-is-at-home", true);
await main(priya).click();
await priya.waitForURL(`${APP}/`);
ok((await w.one("select count(*)::int as n from public.shopping_items where household_id = $1 and bought_at is null", [home.id])).n === things - 1, "the rest is on the list");

// The second day, as Sorted suggested it: no picking.
ok((await priya.locator(".nav a", { hasText: "Groceries" }).innerText()).includes(String(things - 1)), "and Groceries says how many");
await coming(priya).getByRole("link", { name: `Approve ${second.name}` }).click();
await sees(priya.getByText("Sorted's idea").first(), "the second day says it is Sorted's idea");
await shot(priya, "approve-cook-checks", true);
await sees(btn(priya, /^See all \d+ ingredients\s*Rekha will check them/), "and that Rekha will check what it needs");
await btn(priya, /^See all/).click();
await sees(sheet(priya).getByText(/^Rekha will check these at home .+\. You'll only be asked about what's missing\.$/), "the list says so too");
ok((await sheet(priya).locator(".item").count()) > 4, "with each ingredient");
await shot(priya, "ingredients-cook-checks");
await btn(sheet(priya), "Done").click();
await priya.waitForTimeout(500);
await main(priya).click();
await sees(priya.getByText(new RegExp(`${second.name} approved\\. Rekha will check the ingredients`)), "Rekha comes before then, so Rekha checks it: nothing more to do");
await priya.waitForURL(`${APP}/`);
ok((await approved(second.d)) === 2, "approved as it is, in one tap");
ok((await coming(priya).getByRole("link", { name: /^Approve/ }).count()) === 0, "and neither day asks for anything");
await shot(priya, "both-approved", true);

// Rahul joins with the house code; Priya lets them in (see house.e2e.mjs for that part).
const rahul = await w.phone();
await rahul.goto(`${APP}/join`);
await rahul.locator("#code").fill(home.code);
await rahul.locator("#name").fill("Rahul");
await btn(rahul, "Ask to join").click();
await rahul.getByText("Waiting for the admin").waitFor();
await db.query("update public.members set status = 'active', tour_seen_at = now() where username = 'Rahul' and household_id = $1", [home.id]);
const dinner = async () => (await db.query("select x.name from public.meal_dishes x join public.meals m on m.id = x.meal_id where m.household_id = $1 and m.date = $2 and m.meal = 'dinner' order by x.position", [home.id, second.d])).rows.map((r) => r.name);
const askFor = async (typed) => {
  await rahul.goto(`${APP}/pick/${second.d}/dinner`);
  await rahul.locator(".bar-sum").waitFor();
  await rahul.getByPlaceholder(/Search dishes/).fill(typed);
  const row = rahul.locator(".card-dish[aria-pressed=false]").first();
  const name = await row.locator(".name").innerText();
  await row.click();
  return name;
};
const was = await dinner();
const wanted = await askFor("chole");
await sees(rahul.getByText(/Priya approved this meal/), "Rahul is told Priya approved it");
await shot(rahul, "rahul-asks");
await btn(rahul, "Ask Priya").click();
await sees(rahul.getByText(/Asked Priya\. .* changes once Priya says yes/), "the change goes to Priya");
await rahul.goto(APP);
await laterToAll(rahul);
await openDate(rahul, second.d);
await sees(coming(rahul).getByText(/asked Priya for/), "the day shows Rahul it is waiting");
await shot(rahul, "rahul-waiting", true);
ok((await dinner()).join() === was.join(), "the approved dinner has not changed yet");

// Priya sees the request, and allows it.
await priya.reload();
await priya.locator(".next-meal").waitFor();
const open = async () => {
  await btn(await ask(priya, "Rahul wants a change"), /^(?!Show the next)/).click();
  await btn(sheet(priya), "Allow the change").waitFor();
};
ok((await ask(priya, "Rahul wants a change")) && (await asks(priya))[0] === "Rahul wants a change", "Rahul's request is first in Priya's strip");
await open();
await shot(priya, "priya-is-asked");
await btn(sheet(priya), "Allow the change").click();
const says = (words) => priya.getByText(words).waitFor({ timeout: 4000 }).then(() => true, () => false);
bug(await says(/^Changed /), "allowing a change says it is changed");
ok((await dinner()).includes(wanted), `and ${wanted} is in the dinner`);
await shot(priya, "priya-allowed");

// The next one Priya keeps as it is.
const now = await dinner();
const again = await askFor("rajma");
await btn(rahul, "Ask Priya").click();
await rahul.getByText(/Asked Priya\./).waitFor();
await priya.goto(APP);
await priya.locator(".next-meal").waitFor();
await open();
await btn(sheet(priya), /^Keep /).click();
bug(await says(/^Kept /), "keeping the meal says it is kept");
ok((await dinner()).join() === now.join() && !now.includes(again), "and it does");
ok((await strip(priya).getByText("Rahul wants a change").count()) === 0, "nothing is left to answer");
await w.done();
