// A small cart on Zepto's bill, against the stand-in Zepto (no real orders), with the numbers of a real
// bill: 3 things for ₹67 became ₹130 (delivery ₹35, packaging ₹13, small cart ₹15), and Zepto also wrote
// "Free delivery" on it. The bill says what the fees are and fills the cart with what the home needs.
// Needs a freshly started dev stack: ZEPTO_FREE_FROM=199 ZEPTO_SMALL_CART=1 pnpm dev:stack
import { APP, PHONE, btn, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto-small-cart", { phone: { ...PHONE, viewport: { width, height } } });
const { db, ok, sees, shot } = w;
const page = await w.phone();
page.on("dialog", (d) => d.accept());
const see = (text, what) => sees(page.getByText(text), what);

const HOME = homeName("Mehra");
await setUpHome(page, { home: HOME });
await laterToAll(page);
const home = await homeOf(w, HOME);
await db.query("select public.zepto_srv_daily_take($1, 'fill')", [home.id]);
for (const [id, name] of [["onion", "Onion"], ["curd", "Curd"], ["tomato", "Tomato"], ["green_peas", "Green peas"]])
  await db.query("insert into private.kitchen_events (household_id, item_id, name, what, how, source_key, at) values ($1, $2, $3, 'low', 'family', 'say:' || gen_random_uuid(), now())", [home.id, id, name]);

// Potato ₹32, methi ₹19 and lemon ₹16: ₹67.
await page.goto(`${APP}/groceries`);
await btn(page, "Search, or type a list").click();
await page.getByLabel("Search, or type a whole list").fill("potato, methi, lemon");
await btn(page, "Add all 3 to the list").click();
await btn(page.locator(".strip"), "See prices").click();
await btn(page.locator(".sheet"), "Connect Zepto").click();
await page.getByRole("dialog", { name: "How connecting Zepto works" }).getByRole("button", { name: "Close" }).click();
await page.waitForTimeout(10_500);
await btn(page, /^Connect Zepto$/).click();
await see("Where should Zepto deliver?", "Zepto is connected");
await page.locator(".zp-card button.zp-row").filter({ hasText: "Home" }).click();
await page.waitForTimeout(800);
await page.goto(`${APP}/zepto`);
await btn(page, "Build cart from my list").click();
await sees(page.locator(".zitem").nth(2), "three things in the cart");
await btn(page, "Remove Chips").click(); // the stand-in's leftover
await page.getByText("Chips").first().waitFor({ state: "detached" });

const help = page.getByRole("region", { name: "Zepto's fees" });

// First as a home that needs nothing (its kitchen facts come back empty): no extras, only that waiting saves.
await page.addInitScript(() => localStorage.removeItem("sorted-screens")); // the kitchen is read again on every open
const kitchen = "**/rpc/kitchen_facts**";
await page.route(kitchen, (r) => r.fulfill({ json: { eaters: 2, items: [], events: [], needs: [] }, headers: { "access-control-allow-origin": "*" } }));
await page.reload();
await btn(page, /^See Zepto's bill/).click();
await sees(help.getByText("If this can wait, ordering more at once may save about ₹50."), "nothing needed: waiting is what saves");
ok((await help.getByRole("button").count()) === 0, "and nothing is pushed");
await shot(page, "nothing-needed", true);
await page.unroute(kitchen);
await btn(page.locator(".zp-top"), "Edit cart").click();
await page.reload();

await btn(page, /^See Zepto's bill/).click();
await sees(page.getByText("Hold to pay ₹130"), "the same bill: ₹67 became ₹130");
await sees(help.getByText("₹63 of this ₹130 is Zepto's fees"), "the bill says how much of it is fees");
await sees(help.getByText(/Add about ₹132 more and delivery may be free, and the small cart fee may go too/), "and what would end them");
ok((await page.locator(".zp-line").filter({ hasText: "Free delivery" }).count()) === 0, "no Free delivery beside a delivery fee");
await shot(page, "fees", true);
await help.getByRole("button", { name: /^Add all \d · ₹/ }).click();
await sees(page.locator(".zp-line").filter({ hasText: "Delivery fee" }).getByText("Free"), "one tap adds them all, and delivery is free");
await page.waitForTimeout(1500);
ok((await page.getByText("Small cart fee").count()) === 0 && (await help.count()) === 0, "the small cart fee is gone, and nothing more is offered");
await shot(page, "filled", true);

ok((await db.query("select 1 from public.zepto_orders where household_id = $1", [home.id])).rowCount === 0, "nothing was ordered");
await w.done();
