// Free delivery on Zepto's bill, against the stand-in Zepto (no real orders): a cart just short of it is
// offered what the home needs soon, one tap adds it and brings the new bill, and when Zepto still
// charges, the app says so and takes it back out.
// Needs a freshly started dev stack where delivery is free from ₹199: ZEPTO_FREE_FROM=199 pnpm dev:stack
// Run it again with ZEPTO_FREE_FROM=299 on both, for an evening when Zepto wants more than usual.
// To see it by hand: a cart of ₹139 to ₹198 on that stack, and something running low at home that costs ₹100 or less.
import { APP, PHONE, btn, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto-delivery", { phone: { ...PHONE, viewport: { width, height } } });
const { db, ok, sees, shot } = w;
const page = await w.phone();
page.on("dialog", (d) => d.accept());
const see = (text, what) => sees(page.getByText(text), what);

const HOME = homeName("Mehra");
await setUpHome(page, { home: HOME });
await laterToAll(page);
const home = await homeOf(w, HOME);
await db.query("select public.zepto_srv_daily_take($1, 'fill')", [home.id]);
// Curd is running low at home; atta is too, but at ₹269 it is never worth it to save ₹30.
for (const [id, name] of [["curd", "Curd"], ["atta", "Atta"]])
  await db.query("insert into private.kitchen_events (household_id, item_id, name, what, how, source_key, at) values ($1, $2, $3, 'low', 'family', 'say:' || gen_random_uuid(), now())", [home.id, id, name]);

await page.addInitScript(() => localStorage.removeItem("sorted-screens")); // Today has read the kitchen already: read it again

// Onion ₹39, paneer ₹99 and tomato ₹44: ₹182, so ₹17 short.
await page.goto(`${APP}/groceries`);
await btn(page, "Search, or type a list").click();
await page.getByLabel("Search, or type a whole list").fill("onion, paneer, tomato");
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

const help = page.getByRole("region", { name: "Free delivery" });
await btn(page, /^See Zepto's bill/).click();
await sees(help.getByText("Add about ₹17 and delivery may be free"), "₹182 is ₹17 short, and the bill says so");
await sees(help.getByText(/running low/), "with what is running low at home");
ok((await help.getByText("Atta").count()) === 0 && (await help.getByRole("button").count()) <= 2, "nothing dear, and two things at most");
await sees(page.getByText("Hold to pay ₹212"), "₹182 and ₹30 for delivery");
await shot(page, "short-of-free", true);
await help.getByRole("button", { name: "Add Curd" }).click();
await sees(help.getByText("Adding…"), "one tap");
ok((await page.getByText("3 items").count()) === 1, "and the old bill stays whole meanwhile");
if (process.env.ZEPTO_FREE_FROM === "299") {
  await sees(page.getByText("Zepto still charges delivery with Curd added."), "Zepto wants more tonight: said plainly");
  await sees(page.getByText("Hold to pay ₹254"), "with Zepto's own bill");
  await shot(page, "still-charged", true);
  await btn(page, "Take Curd out").click();
  await sees(page.getByText("Hold to pay ₹212"), "one tap takes it back out");
  await page.waitForTimeout(1500);
  ok((await help.count()) === 0 && (await page.getByText(/still charges/).count()) === 0, "and nothing more is offered on this bill");
  await w.done();
  process.exit(0);
}
await sees(page.getByText("Hold to pay ₹224"), "Zepto's new bill: curd in, delivery free, ₹12 more");
await sees(page.locator(".zp-line").filter({ hasText: "Delivery fee" }).getByText("Free"), "Delivery fee: Free");
ok((await page.getByText("4 items").count()) === 1 && (await help.count()) === 0, "four things, and nothing more is offered");
await shot(page, "free", true);
ok((await db.query("select 1 from public.zepto_orders where household_id = $1", [home.id])).rowCount === 0, "nothing was ordered");

// Without paneer: ₹125 is ₹74 short of ₹199. No one thing is worth it, but several needed things together are.
const fees = page.getByRole("region", { name: "Zepto's fees" });
await btn(page.locator(".zp-top"), "Edit cart").click();
await page.locator(".zitem").filter({ hasText: "Paneer" }).getByRole("button", { name: /^Remove / }).last().click();
await btn(page, /^See Zepto's bill/).click();
await sees(page.getByText("Hold to pay ₹155"), "a smaller cart pays for delivery");
await sees(fees.getByText("₹30 of this ₹155 is Zepto's fees"), "and is told what the fees come to");
await sees(fees.getByText(/Add about ₹74 more and delivery may be free\./), "and how far it is");
await shot(page, "smaller-cart", true);
await w.done();
