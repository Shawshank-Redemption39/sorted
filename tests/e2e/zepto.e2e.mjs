// Ordering from Zepto, against the stand-in Zepto of `pnpm dev:stack` (no real orders): from a typed list,
// connect and pick the address, the shop in Groceries (packs, aisles, search), the cart (swap a brand,
// quantities, what Sorted added), Zepto's bill, paying, and an order left unpaid.
// Needs: a freshly started dev stack (the stand-in has one account and one cart) and the web app, see
// README.md. SCREEN="320x568" runs the same taps on another size. Pictures: build/e2e-shots/zepto/.
import { API, APP, PHONE, ask, btn, cookSays, homeName, homeOf, laterToAll, setUpHome, sheet, strip, tab, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto", { phone: { ...PHONE, viewport: { width, height } } });
const { bug, db, ok, sees, shot } = w;
const page = await w.phone();
page.on("dialog", (d) => d.accept());
const see = (text, what) => sees(page.getByText(text), what);
const count = (name) => page.getByRole("group", { name: `How many ${name}`, exact: true });
/** The strip above Groceries: what is in the cart, and what it costs. */
const cartSays = async (words) => {
  await strip(page).getByText(words).first().waitFor();
  ok(true, `the strip says ${words}`);
};
const hold = async () => {
  const box = await page.getByRole("button", { name: /Hold to pay/ }).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
};

const HOME = homeName("Mehra");
const { number } = await setUpHome(page, { home: HOME });
await laterToAll(page);
const home = await homeOf(w, HOME);
// The 7 pm fill counts as done for today, so a run in the evening sees the same cart as one at noon.
await db.query("select public.zepto_srv_daily_take($1, 'fill')", [home.id]);

// Three things typed at once are the list, before any Zepto; the strip offers prices.
await page.goto(`${APP}/groceries`);
await btn(page, "Search, or type a list").click();
const box = page.getByLabel("Search, or type a whole list");
await box.fill("onion, paneer, tomato");
await btn(page, "Add all 3 to the list").click();
await sees(strip(page).getByText("3 items"), "a typed list is on the list, and the strip counts it");
await sees(page.locator(".g-tray").getByText("Your list"), "Groceries shows it as your list");
await shot(page, "list-before-zepto", true);
await btn(strip(page), "See prices").click();
await btn(sheet(page), "Connect Zepto").click();
await page.getByRole("dialog", { name: "How connecting Zepto works" }).getByRole("button", { name: "Close" }).click();
await shot(page, "connect", true);
await page.waitForTimeout(10_500); // a real sign-in takes longer than what is on the phone counts as fresh (10 seconds)
await btn(page, /^Connect Zepto$/).click(); // the stand-in signs in at once and returns to the app
await see("Where should Zepto deliver?", "signed in, and back in the app to pick the address");
await shot(page, "address");
await page.locator(".zp-card button.zp-row").filter({ hasText: "Home" }).click();
await page.waitForTimeout(800);

// Groceries is the shop: each thing on the list as the pack Zepto has, with its price.
await page.goto(`${APP}/groceries`);
const line = (name) => page.locator(".g-tray .g-row").filter({ has: page.getByText(name, { exact: true }) });
await sees(line("Paneer").getByText("₹99"), "paneer shows as the pack this home bought before");
await sees(btn(page, /^Add all 3, ₹/), "one tap would add the whole list, at the price it says");
await sees(page.getByRole("button", { name: /^Delivering to Home/ }), "and where it goes");
await shot(page, "your-list");
// Not wanted after all: the ✕ takes it off the list, and Undo puts it back.
await btn(page, "Take Onion off the list").click();
await sees(page.getByText("Onion taken off the list"), "the ✕ takes one thing off the list");
await sees(btn(page, /^Add all 2, ₹/), "and the rest stay");
ok((await line("Onion").count()) === 0, "it is gone from the page");
// The page shows it at once and saves it a moment later.
const onionLeft = async () => (await w.one("select count(*)::int as n from public.shopping_items where household_id = $1 and item_id = 'onion' and removed_at is null", [home.id])).n;
for (let i = 0; i < 40 && (await onionLeft()) > 0; i++) await page.waitForTimeout(100);
ok((await onionLeft()) === 0, "and from the home's list");
await btn(page, "Undo").click();
await sees(btn(page, /^Add all 3, ₹/), "Undo puts it back");
await shot(page, "groceries-list", true);
await line("Paneer").locator(".g-open").click();
await sees(sheet(page).getByRole("radio", { name: /Amul Fresh Paneer/ }), "a tap shows the other packs");
await sheet(page).getByRole("radio", { name: /Amul Fresh Paneer/ }).click();
await shot(page, "packs");
await sheet(page).getByRole("button", { name: "Close" }).click();
await sees(line("Paneer").getByText("₹95"), "and the one picked is the one shown");

// An aisle: Add, plus, minus, and out again; adverts are left out.
await page.locator(".g-aisles").getByRole("button", { name: "Vegetables" }).click();
const aisle = page.getByRole("region", { name: "Vegetables" });
await sees(aisle.getByText("Potato"), "an aisle shows what Zepto has");
ok((await page.getByText("Onion Farm Select").count()) === 0, "without Zepto's adverts");
await btn(aisle, "Add Potato").click();
await cartSays("1 item, ₹32");
await btn(aisle, "One more Potato").click();
await cartSays("1 item, ₹64"); // one thing, two of it: the cart and the bill count the same way
await sees(page.locator(".g-under .g-tile").filter({ hasText: "Potato" }).locator(".g-step span", { hasText: /^2$/ }), "and Groceries knows it as the potato it asks about");
await shot(page, "aisle");
await btn(aisle, "One less Potato").click();
await cartSays("1 item, ₹32");
await btn(aisle, "Take out Potato").click();
await strip(page).getByText("1 item").waitFor({ state: "detached" });
ok(true, "minus at one takes it out");
await btn(aisle, /^Sort/).click();
await sheet(page).getByRole("radio", { name: "Lowest price" }).click();
await btn(sheet(page), "Show").click();
await sheet(page).waitFor({ state: "detached" });
const prices = (await aisle.locator(".g-tile:not(.out) .g-price").allInnerTexts()).map((t) => Number(t.replace(/\D/g, "")));
ok(prices.length > 2 && prices.every((p, i) => !i || prices[i - 1] <= p), `sorted by price: ${prices.join(", ")}`);
await shot(page, "aisle-sorted");

// Search: Zepto's own things while typing, everyday words, and a whole list with amounts.
await btn(aisle, "Search").click();
await see("You buy these often", "search opens on what this home buys");
await sees(page.getByRole("region", { name: "Search" }).getByText("Milky Mist Paneer"), "from its Zepto orders");
const found = page.getByRole("region", { name: "Search" }).locator(".g-row");
await box.fill("ketchup");
await sees(found.getByText("Kissan Tomato Ketchup"), "typing finds Zepto's products, with nothing to press");
await box.fill("pyaaz");
await sees(found.getByText("Onion", { exact: true }), "pyaaz finds onion");
await shot(page, "search");
await box.fill("2 kg potato, ketchup");
await btn(page, /^Add all 2, ₹/).waitFor();
await sees(found.filter({ hasText: "Potato" }).getByText("1 kg, 2 packs"), "a typed list with amounts: 2 kg of potato is two packs");
bug((await found.filter({ hasText: "ketchup" }).locator(".g-price").innerText()) === "₹90", "ketchup in a typed list is ketchup (₹90), not the cheapest thing with one of its words (1 kg of tomatoes, ₹44)");
await shot(page, "search-a-list");
await btn(page, /^Add all 2, /).click();
await see("Added 2 things", "and goes in with one tap");
await btn(page, "Undo").click();
await strip(page).getByText(/items?, ₹/).waitFor({ state: "detached" });
ok(true, "Undo takes it out again");
await page.waitForTimeout(2500); // the change reaches Zepto's cart

// The cart. What was in the real Zepto cart before shows here, ahead of any bill.
await page.goto(`${APP}/zepto`);
await see("Order on Zepto", "the cart opens");
await sees(page.getByRole("region", { name: "Left in your Zepto cart" }).getByText("Chips").first(), "what is left in the real Zepto cart from before is named (no Chips? start a fresh dev stack)");
await shot(page, "cart-leftovers", true);
await btn(page, "Build cart from my list").click();
await sees(page.locator(".zp-item").nth(2), "the list goes in the cart in one tap");
await sees(page.locator(".zp-item").filter({ hasText: "Tomato" }).getByText("Top rated on Zepto · 4.4★ from 1.2k ratings"), "the best rated there is says so");
ok((await page.locator(".zp-item").filter({ hasText: "Onion" }).getByText("Top rated").count()) === 0, "onion doesn't: the half kilo is rated higher");
ok((await btn(page, /more from your list$/).count()) === 0, "all of the list is in it");
await shot(page, "cart-filled", true);
// What Sorted adds by itself is called out as not the person's own, with a way to undo it.
await db.query("update public.zepto_cart_lines set added_by = 'Sorted' where household_id = $1", [home.id]);
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await page.reload();
await see(/Sorted added these 3, not you/, "what Sorted added is said plainly");
await see("Undo: remove what Sorted added", "with an undo for all of it");
await shot(page, "cart-added-by-sorted", true);
await page.goto(`${APP}/groceries`);
await cartSays("Sorted added 3 of them");
await db.query("update public.zepto_cart_lines set added_by = 'Priya' where household_id = $1", [home.id]);
await page.waitForTimeout(10_500);

// Swap a brand, and always buy it.
await page.goto(`${APP}/zepto`);
const tomato = page.locator(".zp-item").filter({ hasText: "Tomato" });
await tomato.getByRole("button", { name: "Remove", exact: true }).click();
await sees(btn(page, "Add 1 more from your list"), "with something taken out, the cart offers it back from the list");
await btn(page, "Undo").click();
await sees(tomato, "Undo puts it back");
await page.waitForTimeout(2500);
await sees(tomato.getByText("Top rated on Zepto · 4.4★ from 1.2k ratings"), "with its stars");
await btn(page, /Paneer\. Swap the brand or pack/).click();
await see(/Everything Zepto has near you right now/, "Swap shows everything Zepto has");
await page.locator(".zp-pick").filter({ hasText: "Amul Fresh Paneer" }).click();
await page.getByRole("switch", { name: "Always buy this brand" }).click();
await shot(page, "brands", true);
await btn(page, /^Use Amul Fresh Paneer/).click();
await see("Items on Zepto", "back in the cart");
await sees(page.locator(".zp-item").getByText("Amul Fresh Paneer"), "with the brand picked");
await page.waitForTimeout(600);
ok((await db.query("select 1 from public.zepto_usuals where household_id = $1 and variant_id = 'v-paneer-amul'", [home.id])).rowCount > 0, "and it is the one bought from now on");
// Searching in the cart shows every pack, cheapest first, and adds nothing until one is tapped.
await page.getByLabel(/Add something else from Zepto/).or(page.getByPlaceholder("Add something else from Zepto")).first().fill("paneer");
await see(/best price first/, "a search in the cart lists every pack, best price first");
await sees(page.locator(".zp-optwrap").first().getByText("Best price"), "and marks the best price");
await shot(page, "cart-search");
await page.getByPlaceholder("Add something else from Zepto").fill("");
ok((await page.locator(".zp-item").count()) === 3, "looking has added nothing");
// One more; out, with Undo; and the list can put it back.
const onion = page.locator(".zp-item").filter({ hasText: "Onion" });
await onion.getByRole("button", { name: "One more" }).click();
await sees(onion.locator(".zp-qty b", { hasText: "2" }), "one tap for one more");
await onion.getByRole("button", { name: "Remove", exact: true }).click();
await see(/Removed Onion/, "one tap to remove");
await btn(page, "Add 1 more from your list").click();
await sees(onion, "and the list puts it back");
ok((await page.locator("nav").count()) === 0, "no tabs on the cart: one job on the screen");
await page.goto(`${APP}/groceries`);
await cartSays(/^3 items, ₹/);
await see("Your list is in the cart", "Groceries folds the list: it is in the cart");
await btn(page, /^Your list is in the cart/).click();
await shot(page, "groceries-in-the-cart", true);
// A dear cart still fits the strip on the smallest iPhone.
await db.query("update public.zepto_cart_lines set price_paise = price_paise + 176899 where household_id = $1 and variant_id = 'v-onion-1kg' and order_id is null", [home.id]);
await page.setViewportSize({ width: 320, height: 568 });
await page.waitForTimeout(10_500);
await page.reload();
await cartSays("3 items, ₹1,946.99");
ok((await strip(page).getByText("3 items, ₹1,946.99").evaluate((e) => e.getClientRects().length && e.getBoundingClientRect().height)) < 60, "on two lines at most: the amount and what it is");
await shot(page, "dear-cart-small-phone");
await db.query("update public.zepto_cart_lines set price_paise = price_paise - 176899 where household_id = $1 and variant_id = 'v-onion-1kg' and order_id is null", [home.id]);
await page.setViewportSize({ width, height });
await page.waitForTimeout(10_500);

// Zepto's bill: fees, and what isn't from this order, named, out with one tap. Only a held thumb pays.
await page.goto(`${APP}/zepto`);
await btn(page, /^See Zepto's bill/).click();
await see("Also in your Zepto cart, not from this order", "the bill names what isn't from this order");
await shot(page, "bill-with-extras", true);
await btn(page, "Remove Chips").click();
await page.getByText("Also in your Zepto cart").waitFor({ state: "detached" });
ok(true, "one tap takes it out");
await page.getByRole("button", { name: /Hold to pay/ }).waitFor();
await shot(page, "bill", true);
await page.getByRole("button", { name: /Hold to pay/ }).click();
await see("Keep your thumb on it to pay", "a quick tap says to hold");
await page.waitForTimeout(500);
const orders = async () => (await db.query("select status, total_paise from public.zepto_orders where household_id = $1 order by created_at", [home.id])).rows;
ok((await orders()).length === 0, "and orders nothing");
await page.waitForTimeout(2500); // the button's words go back
// Zepto may have the order but its answer never came: said once, and not blamed on someone else at home.
const answers = { pay: { ok: false, code: "pay_unsure", error: "Zepto didn't say whether it took the order. Look in the Zepto app before you pay again." }, quote: { ok: false, code: "paying", error: "Someone at home is paying right now." } };
// Answered inside the page: Safari's engine doesn't show the test what a request to the server says.
await page.evaluate((answers) => {
  const real = window.fetch;
  window.realFetch = real;
  window.fetch = async (url, init) => {
    const said = String(url?.url ?? url).endsWith("/functions/v1/zepto") && typeof init?.body === "string" && answers[JSON.parse(init.body).action];
    return said ? new Response(JSON.stringify(said), { headers: { "content-type": "application/json" } }) : real(url, init);
  };
}, answers);
await hold();
await see(/didn't say whether it took the order/, "no clear answer is said");
ok((await page.getByText(/didn't say whether it took the order/).count()) === 1, "once");
await shot(page, "not-confirmed", true);
await btn(page, "Back to cart").click();
await btn(page, /^See Zepto's bill/).click();
await see(/still hasn't said whether it took your order/, "asked again too soon: it is their own order that is unanswered");
ok((await page.getByText("Someone at home is paying").count()) === 0, "not someone else paying");
await page.evaluate(() => void (window.fetch = window.realFetch));
await btn(page, /^See Zepto's bill/).click();
await page.getByRole("button", { name: /Hold to pay/ }).waitFor();
await hold();
await see("Waiting for your payment", "a held thumb places the order");
ok((await orders()).length === 1, "one order");
await shot(page, "pay", true);
await fetch(`${API}/fake-zepto/paid`, { method: "POST" }); // the person pays in their UPI app
await see("Ticked off your list", "the screen turns to paid by itself");
await shot(page, "paid", true);
await btn(page, "Something missing or damaged?").click();
await btn(sheet(page), "Put back on list").click();
await see("It's back on your shopping list", "something missing goes back on the list");
await page.keyboard.press("Escape");
await sheet(page).waitFor({ state: "detached" });
await tab(page, "Groceries");
await sees(strip(page).getByText(/^Paid ₹/), "Groceries says it is paid and on the way");
await tab(page, "House");
await btn(page, "All payments").click();
await btn(sheet(page), /^Zepto orders/).click();
await sees(sheet(page).getByText("This month on Zepto, through Sorted"), "House keeps what was in each order");
await sees(sheet(page).getByText(/Amul Fresh Paneer/), "with the names");
await shot(page, "house-zepto-orders");
await page.keyboard.press("Escape");

// The cook adds something: Groceries says who asked, and one tap adds it and says yes.
cookSays(number, HOME);
cookSays(number, "Haan");
cookSays(number, "gobi khatam hai");
cookSays(number, "Haan"); // the bot reads it back first
await page.goto(APP);
await page.locator(".next-meal").waitFor();
await page.waitForTimeout(10_500);
await page.reload();
await ask(page, /^Rekha asked for/);
await page.goto(`${APP}/groceries`);
await sees(page.getByRole("heading", { name: "Rekha asked for 1" }), "what the cook asked for is under the cook's name");
const gobi = page.locator(".g-tray .g-tile").filter({ hasText: "Cauliflower" });
await sees(gobi.getByText("₹45"), "with Zepto's price");
await shot(page, "cook-asked", true);
await gobi.getByRole("button", { name: "Add Cauliflower" }).first().click();
await cartSays("1 item, ₹45");
await page.waitForTimeout(2500);
await page.goto(`${APP}/zepto`);
await see(/added by Rekha/, "the cart says who asked for it");
await shot(page, "cart-added-by-cook", true);

// An order left unpaid must not take over "View cart": new things open the cart, with a note.
await btn(page, /^See Zepto's bill/).click();
await page.getByRole("button", { name: /Hold to pay/ }).waitFor();
await hold();
await see("Waiting for your payment", "a second order waits for payment");
await btn(page, "Back").click();
await tab(page, "Groceries");
await sees(strip(page).getByText(/^Pay Zepto ₹/), "Groceries says so");
await page.locator(".g-aisles").getByRole("button", { name: "Vegetables" }).click();
await btn(aisle, "Add Potato").click();
await cartSays("1 item, ₹32");
await page.waitForTimeout(2500);
ok((await strip(page).boundingBox()).y < height, "the cart bar shows in an aisle opened from far down the page");
await strip(page).getByRole("link", { name: "View cart" }).click();
await see("Order on Zepto", "View cart opens the cart, not the unpaid order");
await see(/is still waiting for payment/, "with a note about the order");
await sees(page.locator(".zp-item").getByText("Potato"), "and the new thing in it");
await shot(page, "cart-with-unpaid-order", true);
await page.getByText(/is still waiting for payment/).click();
await see("Waiting for your payment", "the note opens the order");
await btn(page, /^Not paying now/).click();
await sees(page.locator(".zp-item").getByText("Cauliflower"), "dropping it puts its things back");
await sees(page.locator(".zp-item").getByText("Potato"), "beside what was added since");
await shot(page, "cart-after-drop", true);
await w.done();
