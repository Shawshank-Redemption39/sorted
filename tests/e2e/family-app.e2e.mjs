// Clicks through the family app on two phones: set up a home, a family member and a cook join,
// the admin approves them, kitchen stock changes and undo. Needs `pnpm dev:stack` and the web app
// running on :5173 against it. Screenshots go to build/e2e-shots.
import { mkdirSync } from "node:fs";
mkdirSync("build/e2e-shots", { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
import { execSync } from "node:child_process";
const BASE = "http://localhost:5173";
const shot = (p, n) => p.screenshot({ path: `build/e2e-shots/${n}.png`, fullPage: true });
const psql = (sql) => execSync(`psql -h localhost -p 54329 -U postgres -d sorted_dev -Atc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const browser = await chromium.launch({ channel: "chrome" });
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const errors = [];
async function newPhone(name) {
  const ctx = await browser.newContext(phone);
  const p = await ctx.newPage();
  p.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
  p.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  return p;
}
const step = (s) => console.log("•", s);
try {
  const a = await newPhone("admin");
  await a.goto(BASE);
  await a.getByText("Your kitchen, sorted.").waitFor();
  await shot(a, "01-welcome");
  await a.getByRole("link", { name: "Set up my home" }).click();
  await a.getByLabel("What do you call your home?").fill("Sharma home");
  await a.getByLabel("Your name").fill("Priya");
  await shot(a, "02-create");
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByText("About your home").waitFor();
  await a.getByRole("button", { name: "More" }).click();
  await a.getByRole("button", { name: /The night before/ }).click();
  await shot(a, "03-setup1");
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByText("What do you usually eat?").waitFor();
  await a.getByRole("button", { name: "Gujarati" }).click();
  for (const d of ["Dal tadka", "Jeera rice", "Aloo gobi"]) await a.getByRole("button", { name: new RegExp(`^${d}`) }).first().click().catch(() => step(`no dish ${d}`));
  await shot(a, "04-setup2");
  await a.getByRole("button", { name: /^Continue/ }).click();
  await a.getByText("What does your home eat?").waitFor();
  await a.getByRole("button", { name: /Vegetarian, eggs are okay/ }).click();
  await a.getByRole("button", { name: "Mushroom" }).click();
  await a.getByRole("button", { name: "Wed" }).click();
  await shot(a, "05-setup3");
  await a.getByRole("button", { name: "Continue" }).click();
  await a.getByText("What's in your kitchen?").waitFor();
  await a.getByText("Tomato", { exact: true }).waitFor();
  const tomato = a.locator(".list-row", { has: a.getByText("Tomato", { exact: true }) });
  for (let i = 0; i < 6; i++) await tomato.getByRole("button", { name: "More" }).click();
  const milk = a.locator(".list-row", { has: a.getByText("Milk", { exact: true }) });
  await milk.getByRole("button", { name: "More" }).click().catch(async () => await milk.getByRole("button", { name: "Some" }).click());
  await a.getByRole("button", { name: "Staples" }).click();
  const atta = a.locator(".list-row", { has: a.getByText(/^Wheat flour|^Atta/) }).first();
  await atta.getByRole("button", { name: "Some" }).click();
  const rice = a.locator(".list-row", { has: a.getByText(/^Rice$/) }).first();
  await rice.getByRole("button", { name: "Plenty" }).click();
  await shot(a, "06-setup4");
  await a.getByRole("button", { name: /Save 4 items/ }).click();
  await a.getByText("Bring in your cook and family").waitFor();
  await shot(a, "07-setup5");
  const code = psql("select house_code from households limit 1");
  step(`house code ${code}`);
  await a.getByRole("button", { name: "Finish setup" }).click();
  await a.getByText(/Good (morning|afternoon|evening), Priya/).waitFor();
  await shot(a, "08-home");

  // Family member joins
  const b = await newPhone("rohan");
  await b.goto(`${BASE}/join?code=${code}`);
  await b.getByLabel("Your name").fill("Rohan");
  await shot(b, "09-join");
  await b.getByRole("button", { name: "Ask to join" }).click();
  await b.getByText("Waiting for the admin").waitFor();
  await shot(b, "10-waiting");

  // Cook asks to join through the bot (server side)
  psql(`set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.cook_request_join('+919812345678','${code}','Rekha');`);

  await a.reload();
  await a.getByText(/2 people are waiting to join/).waitFor({ timeout: 20000 });
  await shot(a, "11-home-waiting");
  await a.locator(".nav a[href=\"/settings\"]").click();
  await a.getByText("Rohan").first().waitFor();
  await shot(a, "12-settings");
  await a.getByRole("button", { name: "Let them in" }).click();
  await b.getByText(/Good (morning|afternoon|evening), Rohan/).waitFor({ timeout: 20000 });
  step("Rohan approved and in");
  // approve cook
  const cookCard = a.locator(".card", { has: a.getByText("Rekha") });
  await cookCard.locator('input[type="time"]').first().fill("08:30");
  await cookCard.locator('input[type="time"]').nth(1).fill("10:00");
  await cookCard.getByRole("button", { name: "Approve Rekha" }).click();
  await a.getByText(/Cooking here/).waitFor();
  await shot(a, "13-cook-approved");

  // Kitchen
  await a.locator(".nav a[href=\"/kitchen\"]").click();
  await a.getByRole("button", { name: "Staples" }).click();
  await a.locator(".list-row", { hasText: /Wheat flour|Atta/ }).first().click();
  await a.getByText("How much is there now?").waitFor();
  await a.locator(".sheet").getByRole("button", { name: "Running out" }).click();
  await shot(a, "14-item-sheet");
  await a.locator(".sheet").getByRole("button", { name: "Save" }).click();
  await a.locator(".toast").waitFor();
  await shot(a, "15-kitchen-toast");
  await a.getByRole("button", { name: /^Running low/ }).click();
  await a.locator(".list-row", { hasText: /Wheat flour/ }).waitFor();
  await shot(a, "16-running-low");
  await a.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await a.locator(".card.flat .list-row", { hasText: /Wheat flour/ }).waitFor({ state: "detached", timeout: 10000 });
  step("undo restored the level");
  // Bought tomatoes
  await a.getByPlaceholder(/Search/).fill("tamatar");
  await a.locator(".list-row", { hasText: "Tomato" }).first().click();
  await a.locator(".sheet").getByRole("button", { name: /Add 1/ }).click();
  await a.locator(".toast").waitFor();
  await a.getByPlaceholder(/Search/).fill("");
  await shot(a, "17-kitchen-history");
  step("stock: " + psql("select item_id||'='||coalesce(count::text,'')||'/'||coalesce(gauge::text,'') from current_stock order by 1").replace(/\n/g, ", "));
  step("changes: " + psql("select reason||':'||item_id||':'||coalesce(by_name,'') from stock_changes order by created_at").replace(/\n/g, ", "));

  // Rohan signs out and comes back with the same name: straight in
  await b.locator(".nav a[href=\"/settings\"]").click();
  await b.getByRole("button", { name: "Sign out of this phone" }).click();
  await b.getByText("Your kitchen, sorted.").waitFor();
  await b.goto(`${BASE}/join?code=${code.toLowerCase()}`);
  await b.getByLabel("Your name").fill("rohan");
  await b.getByRole("button", { name: "Ask to join" }).click();
  await b.getByText(/Good (morning|afternoon|evening), Rohan/).waitFor({ timeout: 15000 });
  step("Rohan back in without approval");
  await shot(b, "18-rohan-home");

  // Make Rohan admin
  await a.locator(".nav a[href=\"/settings\"]").click();
  await a.locator(".list-row", { hasText: "Rohan" }).click();
  await a.getByRole("button", { name: "Make admin" }).click();
  await a.locator(".list-row", { hasText: "Rohan" }).getByText("Admin").waitFor();
  step("Rohan is admin");
  console.log("PASS");
} catch (e) {
  console.log("FAIL", e.message);
} finally {
  console.log("console errors:", errors.length ? errors.join("\n") : "none");
  await browser.close();
}
