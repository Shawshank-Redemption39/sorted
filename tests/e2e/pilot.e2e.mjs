// A new family's first hour, from the opening story to the first thing bought: the story, every step of
// setup, "You're set", picking a day's food and approving it, the cook's first visit on WhatsApp (played
// with cook-says.ts), and the shopping list with its Bought.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Pictures: build/e2e-shots/pilot/.
import { APP, ask, btn, cookSays, homeName, homeOf, laterToAll, openDate, setUpHome, sheet, tab, walk } from "./lib.mjs";

const w = await walk("pilot");
const { ok, sees, shot } = w;
const page = await w.phone();
const HOME = homeName("Sharma");

// The story: the chat comes in bubble by bubble, then what Sorted does about it.
await page.goto(APP);
await sees(page.getByText("The daily kitchen chase."), "a new person sees the story first");
await page.waitForTimeout(4200);
ok((await page.locator(".chat .bubble").count()) === 6, "the whole chat is there");
await shot(page, "story-chat");
await btn(page, "There's an easier way").click();
await sees(page.getByText("Your kitchen, planned two days ahead."), "then what Sorted does about it");
await shot(page, "story-promise");
await btn(page, "Set up my home").click();

const { number } = await setUpHome(page, { home: HOME, story: "seen", at: (name) => shot(page, name, /^step/.test(name)) });
const t0 = Date.now();
await page.locator(".mcal").first().waitFor();
ok(true, `Meals opens after setup, with something to do (${Date.now() - t0} ms)`);
ok((await page.locator(".nav a").allInnerTexts()).map((t) => t.replace(/\s*\d+$/, "").trim()).join() === "Meals,Groceries,House", "three tabs: Meals, Groceries, House");
await laterToAll(page);
await shot(page, "meals-day-0");
const home = await homeOf(w, HOME);

// Pick: /pick opens the day the family should pick for now.
await page.goto(`${APP}/pick`);
await page.waitForURL(/pick\/\d/);
const date = page.url().match(/pick\/([\d-]+)/)[1];
const pick = async (meal, dishes) => {
  await page.goto(`${APP}/pick/${date}/${meal}`);
  await page.locator(".card-dish").first().waitFor();
  for (const x of await page.locator(".picked .chip").all()) await page.locator(".picked .chip").first().click();
  for (const d of dishes) {
    await page.getByPlaceholder(/Search dishes/).fill(d);
    await page.locator(".card-dish").filter({ has: page.getByText(d, { exact: true }) }).first().click();
  }
  await shot(page, `pick-${meal}`);
  await btn(page, /^Save /).click();
  await page.waitForURL(/tomorrow\//);
};
await pick("lunch", ["Matar paneer", "Roti"]);
await pick("dinner", ["Rajma", "Jeera rice"]);
const saved = (await w.db.query("select m.meal, string_agg(d.name, ', ' order by d.position) as food from public.meals m join public.meal_dishes d on d.meal_id = m.id where m.household_id = $1 and m.date = $2 group by m.meal order by m.meal", [home.id, date])).rows;
ok(JSON.stringify(saved) === JSON.stringify([{ meal: "dinner", food: "Rajma, Jeera rice" }, { meal: "lunch", food: "Matar paneer, Roti" }]), "both meals are saved as picked");
await btn(page, /^Approve /).click();
await page.waitForURL(`${APP}/**`);
await page.waitForTimeout(800);
await page.goto(APP);
await page.locator(".next-meal").waitFor();
await openDate(page, date);
await sees(page.locator(".coming").getByText(/^Matar paneer/), "what was picked shows on its day in Meals");
await shot(page, "meals-picked", true);

// The cook arrives and talks to Sorted.
const WORD = HOME.replace(/ ghar$/, "");
console.log(cookSays(number, WORD));
console.log(cookSays(number, "Haan"));
console.log(cookSays(number, "paneer nahi hai, rajma thoda hai"));
console.log(cookSays(number, "Haan"));
await page.reload();
await page.locator(".next-meal").waitFor();
await ask(page, "Rekha asked for 2 things");
ok(true, "what the cook said reaches the family's Meals");
await shot(page, "meals-after-cook-check");

// The list: from Groceries, with who said it and why; Bought takes it off.
await tab(page, "Groceries");
await page.getByRole("link", { name: /Shopping list/ }).click();
await page.waitForURL(/list/);
await sees(page.locator(".g-row", { hasText: "Paneer" }).getByText(/Rekha says it ran out/), "the list has paneer: it ran out");
await sees(page.locator(".g-row", { hasText: "Rajma" }).getByText(/Rekha says it is running low/), "and rajma: running low");
await shot(page, "list");
await btn(page, "Paneer: bought").click();
await sees(page.getByText("Bought lately"), "Bought moves it down to Bought lately");
await page.waitForTimeout(800);
ok((await w.one("select bought_at is not null as b from public.shopping_items where household_id = $1 and name ilike 'paneer%'", [home.id])).b, "and it is saved as bought");
await shot(page, "list-one-bought");

// Your own page.
await tab(page, "Meals");
await page.getByRole("link", { name: "Your profile" }).click();
await sees(page.getByText(`Signed in to ${HOME}`), "your first letter opens your own page");
await shot(page, "you");
ok((await sheet(page).count()) === 0, "with nothing open over it");
await w.done();
