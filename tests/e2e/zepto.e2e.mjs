// Clicks through ordering from Zepto in a phone-sized browser, against the stand-in Zepto in
// `pnpm dev:stack` (no real orders): connect, pick the address, build the cart from the list,
// change a brand, see the bill, pay, and the spend on Money.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Screenshots go to build/e2e-shots/zepto/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = process.env.SHOTS ?? "build/e2e-shots/zepto";
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
page.on("dialog", (d) => d.accept());
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
};
const click = (text) => page.getByRole("button", { name: text, exact: false }).first().click();
const see = (text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });

await page.goto(APP);
await page.getByText("Set up my home").click();
await page.fill("#home", "Sharma ghar");
await page.fill("#name", "Priya");
await click("Continue");
await page.waitForURL(/setup\/1/);
await click("Next: your cook");
await page.waitForURL(/setup\/2/);
await page.fill("#cname", "Rekha");
await page.fill("#cphone", "98000 00077");
await page.fill("#carr", "10:30");
await click("Finish setup");
await click("Yes, that's right");
await page.waitForURL(/tour/);
for (let i = 0; i < 3; i++) await click("Next");
await click("Next: show Rekha");
await click("Done");
await page.waitForURL(APP + "/");

// Three things on the list.
await page.goto(`${APP}/list`);
for (const item of ["Onion", "Paneer", "Tomato"]) {
  await page.getByRole("textbox").first().fill(item);
  await page.getByRole("button", { name: `+ ${item}`, exact: true }).click();
  await page.waitForTimeout(300);
}

await page.goto(`${APP}/kitchen`);
await see("Order from Zepto");
await shot("kitchen-connect");
await page.getByText("Order from Zepto").click();
await see("Connect Zepto");
await shot("connect");
await click("Connect Zepto"); // the stand-in signs in at once and returns to the app
await see("Where should Zepto deliver?");
await see("Home");
await shot("address");
await page.getByRole("button", { name: /Home/ }).click();
await see("In your Zepto cart");
await shot("cart-empty");
await click("more from your list");
await see("Change brand or pack");
await shot("cart-filled");
await page.getByRole("button", { name: "Change brand or pack" }).nth(1).click();
await see("Zepto's list for paneer");
await see("Amul Fresh Paneer");
await shot("brands");
await page.getByRole("button", { name: /Amul Fresh Paneer/ }).click();
await see("Added by Priya");
await page.goto(`${APP}/kitchen`);
await see("in your Zepto cart, about");
await shot("kitchen-cart");
await page.goto(`${APP}/zepto`);
await click("See Zepto's bill");
await see("To pay Zepto");
await shot("bill");
await page.getByRole("button", { name: /^Pay ₹/ }).click();
await see("Waiting for the payment");
await shot("pay");
await fetch("http://localhost:54321/fake-zepto/paid", { method: "POST" }); // the person pays in their UPI app
await see("Zepto usually arrives in about 10 minutes");
await shot("paid");
await page.goto(`${APP}/money`);
await see("This month on Zepto");
await shot("money");
await page.goto(`${APP}/`);
await see("Paid: Zepto is bringing 3 items");
await shot("today");
await browser.close();
console.log(`Zepto ordering clicked through. ${n} screenshots in ${OUT}/`);
