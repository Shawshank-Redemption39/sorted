// Zepto's bill for every kind of cart, against the stand-in Zepto (no real orders): what it says about
// the fees, when it rightly stays quiet, and what is left of the week's food budget before paying.
// Needs a freshly started dev stack: ZEPTO_FREE_FROM=199 ZEPTO_SMALL_CART=1 ZEPTO_REFUSE=v-curd pnpm dev:stack
import { APP, PHONE, btn, homeName, homeOf, laterToAll, setUpHome, walk } from "./lib.mjs";

const [width, height] = (process.env.SCREEN ?? "390x844").split("x").map(Number);
const w = await walk("zepto-bill-cases", { phone: { ...PHONE, viewport: { width, height } } });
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
await sees(page.locator(".zp-item").nth(2), "three things in the cart");
await btn(page, "Remove Chips").click(); // the stand-in's leftover
await page.getByText("Chips").first().waitFor({ state: "detached" });

await page.addInitScript(() => localStorage.removeItem("sorted-screens")); // everything is read again on every open
const help = page.getByRole("region", { name: /Zepto's fees|Free delivery/ });
const budget = page.getByRole("group", { name: "Food budget" });
const fee = { d: ["Delivery fee", 35], f: ["Delivery fee", 0], p: ["Packaging fee", 13], s: ["Small cart fee", 15], surge: ["Surge fee", 20], note: ["Free delivery", 0] };

/** The same ₹67 cart, with these lines on Zepto's bill in place of the stand-in's own. */
let lines = null;
await page.route("**/functions/v1/zepto", async (r) => {
  if (!lines || r.request().method() !== "POST" || r.request().postDataJSON()?.action !== "quote") return r.continue();
  const res = await r.fetch();
  const body = await res.json();
  if (body.quote) {
    body.quote.bill = [["Item total", 67], ...lines].map(([label, n]) => ({ label, paise: n * 100 }));
    body.quote.total_paise = body.quote.bill.reduce((s, l) => s + l.paise, 0);
  }
  await r.fulfill({ response: res, json: body });
});
const bill = async (ls = null) => {
  lines = ls;
  await page.goto(`${APP}/zepto`);
  await btn(page, /^See Zepto's bill/).click();
  await page.getByText(/^Hold to pay/).waitFor();
  await page.waitForTimeout(2500); // prices for the suggestions
};
const quiet = async (what) => ok((await help.count()) === 0, what);

await bill();
ok((await budget.count()) === 0, "no budget set: nothing about a budget");
await bill([fee.f, fee.p]);
await quiet("free delivery and packaging only: quiet");
await shot(page, "packaging-only", true);
await bill([fee.f, fee.p, fee.s]);
await sees(help.getByText(/Add about ₹32 more and the small cart fee may go\. Things/), "a member with free delivery still pays a small cart fee, and is told that");
await shot(page, "member", true);
await bill([fee.d, fee.p, fee.surge, fee.note]);
await sees(help.getByText("₹68 of this ₹135 is Zepto's fees"), "a busy hour's fee is counted with the rest");
ok((await page.getByText("Free delivery", { exact: true }).count()) === 0, "and no Free delivery beside the fee");

const setBudget = (inr) => db.query("update public.households set food_budget_week_inr = $2 where id = $1", [home.id, inr]);
await setBudget(2000);
await db.query("insert into public.zepto_orders (household_id, zepto_order_id, status, total_paise, paid_at) values ($1, 'paid-before', 'paid', 60000, now())", [home.id]);
await bill();
await sees(budget.getByText("₹1,400"), "₹2,000 a week, ₹600 paid to Zepto: ₹1,400 left");
await sees(budget.getByText("₹1,270"), "₹1,270 after this ₹130 order");
await sees(help.getByRole("button", { name: /^Add all/ }), "and room for the things the home needs");
await shot(page, "budget", true);

await setBudget(780); // ₹180 left, ₹50 after this order
await bill();
await sees(budget.getByText("₹50", { exact: true }), "a tight week: ₹50 after this order");
const prices = (await help.locator(".zp-line > b").allInnerTexts()).map((t) => Number(t.replace(/\D/g, "")));
ok(prices.length > 0 && prices.reduce((a, b) => a + b, 0) <= 50, `only what fits in the ₹50 is offered (${prices.join(" + ")})`);
await shot(page, "tight", true);

await setBudget(700); // ₹100 left
await bill();
await sees(budget.getByText("₹30 over"), "₹30 over after this order, said calmly");
ok((await help.getByRole("button").count()) === 0, "nothing more is offered");
await sees(help.getByText(/If this can wait/), "only that waiting saves the fees");
ok(await page.getByText("Hold to pay ₹130").isVisible(), "and they can still pay");
await shot(page, "over", true);

// Sold out at the last moment: Zepto refuses the curd, the rest goes in, and it isn't offered again.
await setBudget(null);
await bill();
await help.getByRole("button", { name: /^Add all/ }).click();
await see(/Couldn't add Curd/, "curd is sold out: said by name");
await page.waitForTimeout(3000);
ok((await help.getByRole("button", { name: "Add Curd" }).count()) === 0, "and it isn't offered again");
await shot(page, "sold-out", true);

// Well past free delivery.
await page.goto(`${APP}/zepto`);
for (let i = 0; i < 6; i++) await page.locator(".zp-item").first().getByRole("button", { name: /more|add one|increase|\+/i }).first().click();
await page.waitForTimeout(2500);
await bill();
await sees(page.locator(".zp-line").filter({ hasText: "Delivery fee" }).getByText("Free"), "a big cart: delivery is free");
await quiet("and nothing is suggested");
ok((await db.query("select 1 from public.zepto_orders where household_id = $1 and zepto_order_id <> 'paid-before'", [home.id])).rowCount === 0, "nothing was ordered");
await w.done();
