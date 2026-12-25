// Clicks through ordering from Zepto in a phone-sized browser, against the stand-in Zepto in
// `pnpm dev:stack` (no real orders): connect, pick the address, build the cart from the list,
// change a brand, see the bill, pay, and the spend on Money.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots go to build/e2e-shots/zepto/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = process.env.SHOTS ?? "build/e2e-shots/zepto";
mkdirSync(OUT, { recursive: true });

// SCREEN="320x568" runs the same clicks on another screen size, to check nothing stretches or squashes.
const [W, H] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
page.on("dialog", (d) => d.accept());
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(600);
  // Grow the window to the page's height first, so the floating bottom bar is drawn at the bottom.
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: W, height: Math.max(H, h) });
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
  await page.setViewportSize({ width: W, height: H });
};
const click = (text) => page.getByRole("button", { name: text, exact: false }).first().click();
const see = (text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });

await page.goto(APP);
await page.getByRole("button", { name: "Skip" }).click(); // the opening story
await page.getByText("Set up my home").click();
await page.fill("#home", "Sharma ghar");
await page.fill("#name", "Priya");
await click("Continue");
await page.getByText("Who eats at home?").waitFor();
await click("Next");
await page.getByText("How does your home eat?").waitFor();
await click("Next");
const tiles = page.locator(".plate-pick.three .pp");
await tiles.first().waitFor();
for (let k = 0; k < 4; k++) await tiles.nth(k).click();
await click("Next");
await page.fill("#cname", "Rekha");
await page.fill("#cphone", "98000 00077");
await page.fill("#carr", "10:30");
for (const m of ["Lunch", "Dinner"]) await page.getByRole("button", { name: m, exact: true }).click();
await click("Next");
await click("Yes, that's right");
await page.getByRole("button", { name: /^(Send link later|Continue)$/ }).click();
await page.getByText("You're set.").waitFor();
await page.locator(".dock .btn").click();
await page.waitForURL(APP + "/");
for (let k = 0; k < 4; k++) await page.getByRole("button", { name: "Later", exact: true }).click({ timeout: 3000 }).catch(() => {});

// Three things on the list.
await page.goto(`${APP}/list`);
for (const item of ["Onion", "Paneer", "Tomato"]) {
  await page.getByRole("textbox").first().fill(item);
  await page.getByRole("button", { name: `+ ${item}`, exact: true }).click();
  // Things that come in kinds (paneer) ask "Which paneer?" first; any kind will do here.
  if (await page.getByRole("button", { name: "Add to list" }).waitFor({ timeout: 1500 }).then(() => true, () => false)) {
    await page.getByRole("combobox").last().selectOption({ label: "Any kind" }).catch(() => {});
    await page.getByRole("button", { name: "Add to list" }).click();
  }
  await page.waitForTimeout(300);
}

await page.goto(`${APP}/kitchen`);
await see("Order from Zepto");
await shot("kitchen-connect");
await page.getByText("Order from Zepto").click();
await see("Order what's missing in one tap");
await shot("connect");
await click("Connect Zepto"); // the stand-in signs in at once and returns to the app
// The stand-in signs in within a second, so the phone's saved "not connected" shows until the next refresh.
await page.getByText("Where should Zepto deliver?").first().waitFor({ timeout: 25_000 });
await see("Home");
await shot("address");
await page.getByRole("button", { name: /Home/ }).click();

// Groceries: the shop. Buy again, an aisle, a thing from the list, a search; Add, plus, and remove.
await see("What you bought from Zepto before");
await see("Milky Mist Paneer");
await shot("groceries-buy-again");
await page.getByRole("tab", { name: "Vegetables" }).click();
await see("Potato");
if (await page.getByText("Onion Farm Select").count()) throw new Error("an advert is on the shelf");
await page.getByRole("button", { name: "Add Potato" }).click();
await see("1 item · ₹32");
await page.getByRole("group", { name: "How many Potato" }).getByRole("button", { name: "One more" }).click();
await see("2 items · ₹64");
await shot("groceries-aisle");
await page.getByText("On your list · tap one to choose its pack").waitFor();
// Each thing on the list is a tile in a strip (the tiles carry role="listitem", so not found as buttons).
await page.locator(".dish-strip button.dish-cell", { has: page.locator("b", { hasText: /^Paneer$/ }) }).click();
await see("Amul Fresh Paneer");
await shot("groceries-from-list");
await page.getByLabel("Search Zepto").fill("ketchup");
await page.getByLabel("Search Zepto").press("Enter");
await see("Kissan Tomato Ketchup");
// Typing drops suggestions down with no Search to press; tapping one puts that item first on the shelf.
await page.getByLabel("Search Zepto").fill("pan");
await page.getByRole("option", { name: "Paneer", exact: true }).click();
await see("Amul Fresh Paneer");
if (await page.getByRole("listbox").count()) throw new Error("the suggestions stayed open after a word was tapped");
await page.getByLabel("Search Zepto").fill("paneer");
await page.getByRole("option", { name: /Amul Fresh Paneer/ }).waitFor({ timeout: 8000 });
await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-groceries-suggestions.png` });
await page.getByRole("option", { name: /Amul Fresh Paneer/ }).click();
if (await page.getByRole("listbox").count()) throw new Error("the suggestions stayed open after a pick");
const firstOnShelf = await page.locator(".zp-prod strong").first().innerText();
if (!/Amul Fresh Paneer/.test(firstOnShelf)) throw new Error(`the picked item is not first on the shelf: ${firstOnShelf}`);
await shot("groceries-picked");
await page.getByRole("tab", { name: "Vegetables" }).click();
await page.getByRole("group", { name: "How many Potato" }).getByRole("button", { name: "One less" }).click();
await see("1 item · ₹32");
await page.getByRole("button", { name: "Remove Potato" }).click();
await see("Your Zepto cart is empty");
// Sort and filter what is on the shelf.
await page.getByLabel("Sort by").selectOption("low");
await page.getByRole("button", { name: "In stock" }).click();
await see("of ");
await shot("groceries-sorted");
await page.getByRole("button", { name: "In stock" }).click();
await page.getByRole("link", { name: /^Shopping list/ }).waitFor(); // still on Groceries, with its top buttons

await page.goto(`${APP}/zepto`);
await see("Your Zepto cart");
// What is left in the real Zepto cart from before shows here, before any bill.
await see("Left in your Zepto cart from before");
await see("Chips");
await shot("cart-leftovers");
await click("Build cart from my list");
await page.getByRole("button", { name: /^Swap / }).first().waitFor({ timeout: 8000 });
await page.getByText("to your Zepto cart").waitFor({ state: "detached", timeout: 9000 }).catch(() => {});
await shot("cart-filled");
// What the 7 pm fill adds is called out as not the person's own, with the names and a way to undo it.
{
  const pg = require("pg");
  const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
  await db.connect();
  await db.query("update public.zepto_cart_lines set added_by = 'Sorted' where added_by = 'Priya'");
  // Changed straight in the database: drop the copy of the screens the phone keeps, so the reload reads it.
  await page.evaluate(() => localStorage.removeItem("sorted-screens"));
  await page.reload();
  await see("not you");
  await see("Undo: remove what Sorted added");
  await shot("cart-added-by-sorted");
  await page.goto(`${APP}/groceries`);
  await see("to your cart, not you");
  await shot("groceries-added-by-sorted");
  await db.query("update public.zepto_cart_lines set added_by = 'Priya' where added_by = 'Sorted'");
  await page.evaluate(() => localStorage.removeItem("sorted-screens"));
  await db.end();
  await page.goto(`${APP}/zepto`);
  await see("See Zepto's bill");
}
await page.getByRole("button", { name: /^Swap .*Paneer/ }).first().click();
await see("Everything Zepto has near you right now");
await see("Amul Fresh Paneer");
await shot("brands");
await page.locator("button.zp-pick", { hasText: "Amul Fresh Paneer" }).first().click(); // the pack, not its photo
await page.getByRole("switch", { name: "Always buy this brand" }).click();
await shot("brands-picked");
await page.getByRole("button", { name: /^Use this/ }).click(); // "Use this · ₹…" for the brand picked above
await see("See Zepto's bill");
await see("Amul Fresh Paneer");
await shot("cart-swapped");
// Searching shows every pack, cheapest first, and adds nothing until one is tapped.
await page.getByLabel("Search Zepto").fill("paneer");
await see("cheapest first");
await see("Cheapest");
await shot("cart-search");
await page.getByLabel("Search Zepto").fill("");
// One tap for one more, one tap to remove; the list can put it back.
await page.getByRole("button", { name: "One more" }).first().click();
await page.getByRole("group", { name: /How many Onion/ }).getByText("2").waitFor({ timeout: 8000 });
await shot("cart-two-onions");
await page.getByRole("button", { name: /^Remove .*Onion/ }).first().click();
await see("Removed Onion");
await see("Add 1 more from your list");
await click("Add 1 more from your list");
await page.getByRole("group", { name: /How many Onion/ }).waitFor({ timeout: 8000 });
if (await page.locator("nav:visible").count() || (await page.getByRole("link", { name: "This week" }).count())) throw new Error("Today's top buttons (the old tab bar) are showing on the cart");
await page.goto(`${APP}/list`);
await see("In the cart"); // a list row in the Zepto cart says so
await shot("list");
await page.goto(`${APP}/kitchen`);
await see("in your Zepto cart, about");
await shot("kitchen-cart");
await page.goto(`${APP}/zepto`);
await click("See Zepto's bill");
await see("Zepto's bill");
await see("Hold to pay");
// Something in the real Zepto cart that isn't from this order is named, and comes out with one tap.
await see("Also in your Zepto cart, not from this order");
await see("Chips");
await shot("bill-with-extras");
await page.getByRole("button", { name: "Remove Chips" }).click();
await page.getByText("Also in your Zepto cart").waitFor({ state: "detached", timeout: 8000 });
await see("Hold to pay");
await shot("bill");
// A quick tap must not pay; only a held thumb does.
const hold = page.getByRole("button", { name: /Hold to pay/ });
await hold.click();
await page.waitForTimeout(500);
if (await page.getByText("Waiting for your payment").count()) throw new Error("a quick tap paid");
const box = await hold.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.waitForTimeout(1500);
await page.mouse.up();
await see("Waiting for your payment");
await shot("pay");
await fetch(`${process.env.STACK_URL ?? "http://localhost:54321"}/fake-zepto/paid`, { method: "POST" }); // the person pays in their UPI app
await see("Ticked off your list");
await shot("paid");
await click("Something missing or damaged?");
await see("Put back on list");
await shot("paid-help");
await page.goto(`${APP}/money`);
await see("Groceries this month, on Zepto through Sorted");
await shot("money");
await page.locator(".sp-amount", { hasText: "₹208" }).waitFor(); // the order counts in what the home spent
await page.goto(`${APP}/`);
await page.locator(".today").waitFor();
await shot("today");

// The cook adds something the family didn't note. They see who added it, and add it in one tap.
const cookSays = (text) => execFileSync("npx", ["tsx", "tests/e2e/cook-says.ts", "+919800000077", text], { encoding: "utf8" });
cookSays("Sharma");
cookSays("Haan");
cookSays("gobi khatam hai");
cookSays("Haan"); // the bot reads it back first
await page.goto(`${APP}/list`);
await see("Rekha asked"); // "Rekha asked · ran out"
await shot("list-added-by-cook");
await page.goto(`${APP}/groceries`);
// After 7 pm the evening fill may already have put it in the cart; before that, the family approves it in one tap.
await page.getByLabel("Search Zepto").waitFor();
await page.waitForTimeout(1500);
if (await page.getByText("Rekha asked for 1 thing on WhatsApp").count()) {
  await shot("groceries-cook-added");
  await page.getByRole("button", { name: "Approve Cauliflower" }).click(); // Approve puts it straight into the Zepto cart
  await see("Added 1 thing to your Zepto cart.");
  await page.waitForTimeout(1500); // the phone saves its copy of the screens at most once a second; the next goto reloads the page
}
await page.goto(`${APP}/zepto`);
await see("added by Rekha");
await shot("cart-added-by-cook");

// An order left unpaid must not take over "View cart": new things open the cart, with a note.
await click("See Zepto's bill");
const hold2 = page.getByRole("button", { name: /Hold to pay/ });
const box2 = await hold2.boundingBox();
await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
await page.mouse.down();
await page.waitForTimeout(1500);
await page.mouse.up();
await see("Waiting for your payment");
await page.waitForTimeout(1500); // let the phone save its copy of the screens before the reload
await page.goto(`${APP}/groceries`);
await see("is waiting for payment");
await page.getByRole("tab", { name: "Vegetables" }).click();
await page.getByRole("button", { name: "Add Potato" }).click();
await page.getByRole("link", { name: /View cart/ }).click();
await see("Your Zepto cart");
await see("is still waiting for payment");
await see("Potato");
await shot("cart-with-unpaid-order");
await page.getByText("is still waiting for payment").click();
await see("Waiting for your payment");
await click("Not paying now");
await see("Your Zepto cart");
await see("Cauliflower");
await see("Potato");
await shot("cart-after-drop");

// Disconnecting is tapped in a pop-up, and leads one page back, to Groceries: not past it to Today.
await page.waitForTimeout(1500);
await page.goto(APP);
await page.getByRole("link", { name: /^More/ }).click();
await page.getByRole("link", { name: "Groceries", exact: true }).click();
await page.getByRole("link", { name: /View cart/ }).click();
await see("Your Zepto cart");
await click("Disconnect Zepto");
await page.locator(".sheet").getByRole("button", { name: "Disconnect Zepto" }).click();
await see("Zepto is disconnected");
await page.waitForTimeout(900);
if (!new URL(page.url()).pathname.endsWith("/groceries")) throw new Error(`disconnecting Zepto led to ${page.url()}, not Groceries`);
await shot("disconnected");
await browser.close();
console.log(`Zepto ordering clicked through. ${n} screenshots in ${OUT}/`);
