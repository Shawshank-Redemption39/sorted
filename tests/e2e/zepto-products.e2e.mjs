// Finding and choosing on Zepto, for a home that has bought Licious chicken before (no real orders): what
// it buys comes first in both searches, a product's own page with others beside it, another pack, the page
// behind that stays still, and an unpaid order that can still be added to.
// Needs a fresh dev stack started with ZEPTO_LICIOUS=1. SCREEN="360x780" runs it on another size.
import { API, APP, PHONE, btn, homeName, homeOf, laterToAll, setUpHome, sheet, strip, tab, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto-products", { phone: { ...PHONE, viewport: { width, height } } });
const { db, ok, sees, shot } = w;
const page = await w.phone();
page.on("dialog", (d) => d.accept());

const HOME = homeName("Mehra");
await setUpHome(page, { home: HOME });
await laterToAll(page);
const home = await homeOf(w, HOME);
await db.query("select public.zepto_srv_daily_take($1, 'fill')", [home.id]);
await db.query("update public.households set eaters = 4, diet = 'nonveg', no_onion_garlic = false where id = $1", [home.id]);
const box = page.getByLabel("Search, or type a whole list");
await page.goto(`${APP}/groceries`);
await btn(page, "Search, or type a list").click();
await box.fill("chicken, curd, tomato");
await btn(page, "Add all 3 to the list").click();
await btn(strip(page), "See prices").click();
await btn(sheet(page), "Connect Zepto").click();
await page.getByRole("dialog", { name: "How connecting Zepto works" }).getByRole("button", { name: "Close" }).click();
await page.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await btn(page, /^Connect Zepto$/).click();
await page.locator(".zp-card button.zp-row").filter({ hasText: "Home" }).click();
await page.waitForTimeout(800);

const search = page.getByRole("region", { name: "Search" });
const results = async () => (await search.locator(".g-row .g-t b").allInnerTexts()).join(" | ");
const LICIOUS_FIRST = /^Licious Chicken Boneless Cubes \| (Licious [^|]+\| ){3}Zorabian/;
/** Turns the wheel over what is open; the page behind must not move. */
const stays = async (over, what) => {
  const was = await page.evaluate(() => scrollY);
  const at = await over.boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  ok((await page.evaluate(() => scrollY)) === was, what);
};

// Groceries: the photo opens the product, the plus adds.
await page.goto(`${APP}/groceries`);
const row = page.locator(".g-tray .g-row").filter({ hasText: "Chicken" });
await sees(row.getByText("Licious, Boneless, 450 g"), "the list has the chicken this home buys, by its brand");
await shot(page, "groceries", true);
await page.evaluate(() => scrollTo(0, 300));
await page.evaluate(() => scrollTo(0, 60));
await row.getByRole("button", { name: "Chicken: photo and details" }).click();
const similar = sheet(page).getByRole("region", { name: "Similar" });
const goes = sheet(page).getByRole("region", { name: "Goes with chicken" });
await sees(similar.locator(".g-tile").first().getByText(/^Licious/), "similar products start with the same brand");
ok((await similar.locator(".g-tile b").allInnerTexts()).every((t) => /chicken/i.test(t)), "and are all chicken");
await sees(goes.locator(".g-tile").nth(1), "with what it is cooked with below");
ok(!(await goes.locator(".g-tile b").allInnerTexts()).some((t) => /chicken/i.test(t)), "which is not chicken");
await sees(sheet(page).getByText("You buy this"), "it says this home buys it");
await shot(page, "product");
await stays(sheet(page), "scrolling the product leaves the page behind where it was");
await shot(page, "product-further-down");
await sheet(page).locator(".g-sbody").evaluate((e) => (e.scrollTop = 0));
await btn(sheet(page).getByRole("group", { name: "Pack size" }), "900 g").click();
await sees(sheet(page).locator(".g-cost b", { hasText: "₹499" }), "another size changes the price");
await btn(sheet(page).getByRole("group", { name: "Pack size" }), "450 g").click();
await similar.locator(".g-pic").first().click();
await sees(sheet(page).getByRole("heading", { name: "Licious Chicken Curry Cut" }), "a similar one opens in its place");
await btn(sheet(page), "Back to the product before").click();
await sees(sheet(page).getByRole("heading", { name: "Licious Chicken Boneless Cubes" }), "and back returns");
await btn(goes, /^Add /).click();
await btn(sheet(page), "Add to cart").click();
await sees(btn(sheet(page), /^View cart, ₹/), "both go in, and the cart is one tap away");
await shot(page, "product-in-cart");
await page.goBack();
await sheet(page).waitFor({ state: "detached" });
await sees(strip(page).getByText(/^2 items/), "the phone's back closes the product, not the page");
ok(/\/groceries$/.test(page.url()), "and stays on Groceries");
await page.waitForTimeout(2500);

// "See all" is the search, already filled in; back returns.
await row.getByRole("button", { name: "Chicken: photo and details" }).click();
await btn(similar, "See all").click();
await sees(search.getByText("More from Licious"), "See all opens the search on chicken");
await btn(search, "Back").click();
await search.waitFor({ state: "detached" });
ok((await sheet(page).count()) === 0 && /\/groceries$/.test(page.url()), "and back is Groceries");

// The search from Groceries.
await btn(page, "Search, or type a list").click();
await sees(search.getByText("You buy these"), "search opens on what this home buys");
await shot(page, "search-open");
await box.fill("chicken");
await sees(search.getByText("More from Licious"), "chicken: what it buys, then more from that brand");
await search.getByText(/^Looking/).waitFor({ state: "detached" });
ok(LICIOUS_FIRST.test(await results()), `Licious first: ${await results()}`);
await sees(btn(search, "See similar to Licious Chicken Keema"), "a sold out one offers what is similar");
await shot(page, "search-chicken");
await btn(search, "Curry cut").click();
await search.getByText(/^Looking/).waitFor({ state: "detached" });
await page.waitForTimeout(300);
ok((await results()) === "Licious Chicken Curry Cut | Zorabian Chicken Curry Cut", `one kind only, Licious first: ${await results()}`);
await btn(search, "All").click();
await search.getByText(/^Looking/).waitFor({ state: "detached" });
await btn(search, "See similar to Licious Chicken Keema").click();
await sees(sheet(page).getByText("Pick a similar one above"), "sold out is said plainly");
await shot(page, "sold-out");
await stays(sheet(page), "scrolling a product found in the search leaves everything behind still");
await btn(sheet(page), "Close").click();
await stays(search, "and scrolling the search doesn't move the page behind it");

// Its cart is in sight, and opens.
await btn(search, "Add Licious Chicken Curry Cut").click();
await sees(search.getByRole("region", { name: "Your cart" }).getByText(/^3 items/), "the cart counts along under the search");
await page.waitForTimeout(2500);
await search.getByRole("link", { name: "View cart" }).click();
await sees(page.locator(".zp-item").nth(2), "and opens the cart with all three");
ok((await page.locator(".zp-item").first().boundingBox()).height < 115, "a thing in the cart is one short line");
await shot(page, "cart", true);

// The same search from the cart, in the same order: this is where Licious came 7th of 8.
await btn(page, "Add something else").click();
await box.fill("chicken");
await search.getByText(/^Looking/).waitFor({ state: "detached" });
await sees(search.getByText("More from Licious"), "the cart's search is the same one");
ok(LICIOUS_FIRST.test(await results()), `Licious first here too: ${await results()}`);
await search.locator(".g-open").first().click();
await stays(sheet(page), "scrolling a product from the cart's search leaves the cart still");
await btn(sheet(page), "Close").click();
await page.goBack();
await search.waitFor({ state: "detached" });
await sees(page.getByRole("heading", { name: "Your cart" }), "the phone's back closes the search and stays on the cart");

// Another pack for something in the cart; double taps and changing one's mind.
const cubes = page.locator(".zp-item").filter({ hasText: "Boneless Cubes" });
await cubes.getByRole("button", { name: /Change$/ }).click();
await sees(sheet(page).getByRole("radio").first().getByText("You buy this"), "Change opens on what it is now");
await shot(page, "change");
await btn(sheet(page), "Keep this one").click();
await cubes.getByRole("button", { name: /Change$/ }).click();
await sheet(page).getByRole("radio", { name: /900 g/ }).click();
await btn(sheet(page), "Use this, ₹499").dblclick();
await sees(cubes.getByText("900 g"), "the other pack takes its place at once");
await page.waitForTimeout(3000);
ok((await page.locator(".zp-item").filter({ hasText: "Boneless Cubes" }).count()) === 1, "and only once");
await btn(cubes, "One more").dblclick();
await sees(cubes.locator(".zp-qty b", { hasText: "3" }), "two quick taps are two more");
await btn(cubes, "One less").dblclick();
await btn(cubes, /^Remove /).click();
await btn(page, "Undo").click();
await sees(cubes.getByText("900 g"), "Undo brings it back");
await page.waitForTimeout(3000);
await cubes.getByRole("button", { name: /photo and details$/ }).click();
await sees(sheet(page).getByRole("region", { name: "Similar" }).locator(".g-tile").first(), "a photo in the cart opens the same product page");
await btn(sheet(page), /^View cart/).click();
await sheet(page).waitFor({ state: "detached" });

// No internet: what was tapped is taken back, with a word, and nothing is lost.
await page.context().setOffline(true);
await btn(cubes, "One more").click();
await sees(page.getByText(/No internet/).first(), "with no internet the cart says so");
await sees(cubes.locator(".zp-qty b", { hasText: "1" }), "and goes back to what Zepto has");
await page.context().setOffline(false);
await page.waitForTimeout(500);

// Start to paid, with something added while the order waited for its money.
const hold = async () => {
  const at = await page.getByRole("button", { name: /Hold to pay/ }).boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
};
const chips = btn(page, "Remove Chips");
if (await chips.count()) await chips.click();
await page.getByText("Chips").first().waitFor({ state: "detached" });
await btn(page, /^See Zepto's bill/).click();
await page.getByRole("button", { name: /Hold to pay/ }).waitFor();
await shot(page, "bill", true);
await hold();
await sees(page.getByText("Waiting for your payment"), "a held thumb places the order");
await btn(page, "Back").click();
await sees(page.getByText(/is waiting to be paid/), "back is the cart, with the order on top");
await shot(page, "unpaid", true);
await btn(page, "Add or change things").click();
await sees(cubes, "its things are back in the cart");
await btn(page, "Add more things").click();
await sees(page.getByRole("heading", { name: "Groceries" }), "and Groceries is a tap away");
await page.locator(".g-aisles").getByRole("button", { name: "Meat and fish" }).click();
await sees(page.getByRole("region", { name: "Meat and fish" }).locator(".g-tile").first().getByText("Licious Chicken Boneless Cubes"), "the meat aisle starts with what this home buys");
await shot(page, "aisle-meat");
await strip(page).getByRole("link", { name: "View cart" }).click();
await btn(page, /^See Zepto's bill/).click();
await page.getByRole("button", { name: /Hold to pay/ }).waitFor();
await hold();
await sees(page.getByText("Waiting for your payment"), "ordered again");
await btn(page, "Back").click();
await fetch(`${API}/fake-zepto/paid`, { method: "POST" }); // paid in the UPI app, without coming back to Pay
await page.reload();
await sees(page.getByText("Ticked off your list"), "the cart finds out by itself that it is paid");
await shot(page, "paid", true);
await tab(page, "Groceries");
await sees(strip(page).getByText(/^Paid ₹/), "and Groceries says so");
await w.done();
