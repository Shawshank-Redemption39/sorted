// Stocking up inside the Zepto cart, against the stand-in Zepto (no real orders). A home Sorted knows and
// a new one: the small line under a food while there is one of it, and "Stock up on these too".
// Needs a dev stack that was just started: pnpm dev:stack
import { APP, PHONE, btn, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto-stock-up", { phone: { ...PHONE, viewport: { width, height } } });
const { db, ok, sees, shot } = w;
const page = await w.phone();
page.on("dialog", (d) => d.accept());

const HOME = homeName("Mehra");
await setUpHome(page, { home: HOME });
await laterToAll(page);
const home = await homeOf(w, HOME);
await db.query("select public.zepto_srv_daily_take($1, 'fill')", [home.id]);
await db.query("update public.households set eaters = 3, diet = 'nonveg', no_onion_garlic = false where id = $1", [home.id]);
// Chole takes a pinch of tea, which would count as tea the home drinks: it isn't on this home's plan.
await db.query("delete from public.meal_dishes d using public.meals m where m.id = d.meal_id and m.household_id = $1 and d.dish_id = 'chole'", [home.id]);
// Every open of the app reads the kitchen again.
await page.addInitScript(() => localStorage.removeItem("sorted-screens"));

await page.goto(`${APP}/groceries`);
await btn(page, "Search, or type a list").click();
await page.getByLabel("Search, or type a whole list").fill("egg, onion, tomato");
await btn(page, "Add all 3 to the list").click();
await btn(page.locator(".strip"), "See prices").click();
await btn(page.locator(".sheet"), "Connect Zepto").click();
await page.getByRole("dialog", { name: "How connecting Zepto works" }).getByRole("button", { name: "Close" }).click();
await page.waitForTimeout(10_500);
await btn(page, /^Connect Zepto$/).click();
await sees(page.getByText("Where should Zepto deliver?"), "Zepto is connected");
await page.locator(".zp-card button.zp-row").filter({ hasText: "Home" }).click();
await page.waitForTimeout(800);
await page.goto(`${APP}/zepto`);
await btn(page, "Build cart from my list").click();
await sees(page.locator(".zitem").nth(2), "three things in the cart");
await btn(page, "Remove Chips").click(); // the stand-in's leftover
await page.getByText("Chips").first().waitFor({ state: "detached" });
await page.waitForTimeout(1500);

const row = (name) => page.locator(".zitem").filter({ hasText: name });
const line = (name) => row(name).locator(".zp-stock.on");
const also = page.getByRole("region", { name: "Stock up on these too" });
const inAlso = (name) => also.locator(".zp-also-item").filter({ hasText: name });
const height_ = async (name) => (await row(name).locator(".zp-stock").boundingBox()).height;

// A new home: only the number of people is known.
await page.reload();
await sees(line("Eggs").getByText("3 people often need more than this in a week. Add more to stock up for later."), "a new home: said for three people, not as something seen");
ok((await line("Onion").count()) === 0 && (await line("Tomato").count()) === 0, "a kilo is enough for three, so onion and tomato say nothing");
await sees(also, "one more part of the same cart");
ok((await also.locator("strong").allInnerTexts()).join() === "Chicken,Potato,Toor dal", "with three things most homes use, none of them in the cart");
ok((await page.locator(".zcart ~ .zp-also").count()) === 1, "right under the cart");
await shot(page, "new-home", true);

// A home Sorted knows: eggs every three days and onion every four, both finished. Tomato once a week.
const bought = async (id, name, g, days) => {
  for (const d of days) await db.query("insert into private.kitchen_events (household_id, item_id, name, what, amount_g, how, source_key, at) values ($1, $2, $3, 'bought', $4, 'zepto', 'say:' || gen_random_uuid(), now() - make_interval(days => $5))", [home.id, id, name, g, d]);
  await db.query("insert into private.kitchen_events (household_id, item_id, name, what, how, source_key, at) values ($1, $2, $3, 'out', 'family', 'say:' || gen_random_uuid(), now())", [home.id, id, name]);
};
await bought("egg", "Eggs", 300, [33, 30, 27, 24, 21, 18, 15, 12, 9, 6, 3]);
await bought("onion", "Onion", 1000, [32, 28, 24, 20, 16, 12, 8, 4]);
await bought("tomato", "Tomato", 1000, [35, 28, 21, 14, 7]);
await bought("chicken", "Chicken", 500, [30, 23, 16, 9, 4]);
await bought("potato", "Potato", 1000, [29, 23, 17, 11]);
await bought("toor_dal", "Toor dal", 1000, [58, 40, 20]);
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await page.evaluate(() => localStorage.removeItem("sorted-screens"));
await page.reload();
const words = "You usually need more than this in a week. Add more to stock up for later.";
await sees(line("Eggs").getByText(words), "a home we know: what it usually needs");
await sees(line("Onion").getByText(words), "onion too");
ok((await line("Tomato").count()) === 0, "one kilo of tomato lasts the week: nothing said");
ok((await also.locator("strong").allInnerTexts()).join() === "Chicken,Potato,Toor dal", "what it buys again and again and has finished");
await page.waitForTimeout(3600);
await shot(page, "home-we-know", true);

// Gone at two, back at one, and the plus stays under the thumb.
const plus = row("Eggs").getByRole("button", { name: "One more" });
await plus.evaluate((e) => e.scrollIntoView({ block: "center" })); // clear of the dock, so the tap itself scrolls nothing
const before = await plus.boundingBox();
ok((await height_("Eggs")) > 20, "the line is open at one");
await plus.click();
await sees(row("Eggs").locator(".zp-qty b", { hasText: "2" }), "one more");
await page.waitForTimeout(500);
ok((await height_("Eggs")) < 1 && (await plus.getAttribute("class")) === null, "at two, the line and the highlight are gone");
const after = await plus.boundingBox();
ok(Math.abs(after.y - before.y) < 1 && Math.abs(after.x - before.x) < 1, `and the plus hasn't moved (${after.x - before.x}, ${after.y - before.y})`);
await sees(line("Onion"), "onion keeps its own");
await shot(page, "two-packs-of-eggs", true);
await row("Eggs").getByRole("button", { name: "One less" }).click();
await sees(line("Eggs").getByText(words), "back at one, the line is back");

// The other part: nothing counts before plus, and it stays where it was.
const bill = page.locator(".dock .btn");
const total = async () => Number((await bill.innerText()).replace(/\D/g, ""));
const was = await total();
await inAlso("Potato").getByRole("button", { name: "Add Potato" }).click();
await sees(inAlso("Potato").locator(".zp-qty b", { hasText: "1" }), "one tap adds potato, in its place");
ok((await total()) === was + 32, "and the bill button counts it");
await page.waitForTimeout(2500);
ok((await inAlso("Potato").count()) === 1 && (await row("Potato").count()) === 0, "it is still there once Zepto has it, and only once");
await sees(page.locator(".zitem").nth(2), "three lines and the potato below: four things in one cart");
await shot(page, "potato-added", true);
await page.reload();
await sees(row("Potato"), "next time it is a thing in the cart like any other");
await row("Potato").getByRole("button", { name: /^Remove / }).click();
await page.waitForTimeout(2500);
await page.reload();
await sees(also, "the part is still there");
await page.waitForTimeout(800);
ok((await inAlso("Potato").count()) === 0, "but what was taken out isn't pushed again");

// Coffee planned at breakfast, never bought through Sorted: offered too. Its milk isn't.
await home.plan((await home.day(1)).d, "breakfast", ["kanda_poha", "coffee"]);
await page.waitForTimeout(10_500);
await page.evaluate(() => localStorage.removeItem("sorted-screens"));
await page.reload();
await sees(inAlso("Coffee"), "coffee at breakfast is something to stock up on");
ok((await inAlso("Milk").count()) === 0, "milk, which spoils, isn't");
await shot(page, "coffee-at-breakfast", true);

// No budget left for the week: nothing extra is offered.
await db.query("update public.households set food_budget_week_inr = 100 where id = $1", [home.id]);
await page.waitForTimeout(10_500);
await page.evaluate(() => localStorage.removeItem("sorted-screens"));
await page.reload();
await sees(row("Eggs"), "a home whose food budget is used up");
await page.waitForTimeout(1500);
ok((await also.count()) === 0 && (await page.locator(".zp-stock.on").count()) === 0, "is offered nothing more");
await shot(page, "budget-used", true);

ok((await db.query("select 1 from public.zepto_orders where household_id = $1", [home.id])).rowCount === 0, "nothing was ordered");
await w.done();
