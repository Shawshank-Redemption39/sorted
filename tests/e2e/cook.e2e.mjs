// Clicks through the cook's side in a phone-sized browser: WhatsApp se login, Aaj, a meal
// (Shuru, Kuch khatam, Ban gaya), Kal and the check, chhutti, Mere ghar, Hisaab and settings.
// Needs a fresh `pnpm dev:stack` and the web app on :5173. Screenshots go to build/e2e-shots/cook/.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/cook";
mkdirSync(OUT, { recursive: true });
const COOK = "+919800000011";
const tsx = (...args) => execFileSync("npx", ["tsx", ...args], { encoding: "utf8" });
const cook = (text) => tsx("tests/e2e/cook-says.ts", COOK, text);
const ok = (cond, what) => {
  if (!cond) throw new Error(`Expected: ${what}`);
  console.log(`ok  ${what}`);
};

tsx("tests/e2e/cook-seed.ts");
cook("Sharma");
cook("Haan");
tsx("tests/e2e/cook-seed.ts", COOK, "another");

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
let n = 0;
const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
};
const tap = (text) => page.getByRole("button", { name: text, exact: false }).first().click();
const see = async (text) => {
  const el = page.getByText(text, { exact: false }).first();
  await el.waitFor({ timeout: 8000 }).catch(() => {});
  ok(await el.isVisible(), `shows "${text}"`);
};

// Signing in: the welcome screen has a way in for the cook, and she starts on WhatsApp.
await page.goto(APP);
await page.getByRole("button", { name: "Skip" }).click(); // the opening story
await page.getByText("Main cook hoon").click();
await page.waitForURL(/\/cook$/);
await see("WhatsApp se login");
// The WhatsApp button shows only when this copy of the app has Sorted's number (VITE_SORTED_WHATSAPP).
if (await page.getByRole("link", { name: /WhatsApp kholo/ }).count())
  ok((await page.getByRole("link", { name: /WhatsApp kholo/ }).getAttribute("href")).includes("?text=Login"), "the button opens WhatsApp with Login typed");
else await see("Jis number par Sorted se aapka menu aata hai");
await shot("login");
await tap("हिन्दी");
await see("WhatsApp से लॉगिन");
await tap("Hinglish");

// A wrong link says so in her words.
await page.goto(`${APP}/#cook-login=not-a-real-link`);
await page.getByText("Yeh link purana ho gaya").waitFor();
ok(!page.url().includes("cook-login"), "the link's secret leaves the address bar");

// The bot's reply to "Login" carries her link.
const link = cook("Login").match(/http\S+#cook-login=[0-9a-f]+/)?.[0];
ok(link, "the bot replied with a login link");
await page.goto(link);
await page.getByText("Aaj kya banana hai?").waitFor();
await see("Sharma ghar");
await see("Mehta ghar");
await see("Gupta ghar ne aapko Sorted par joda hai");
ok(!(await page.content()).includes("Chole"), "a home she hasn't said Haan for shows no menu");
await shot("aaj");

// Something the family didn't note: the cook picks the home, taps a vegetable and sends it.
await tap("Kuch mangwana hai");
await page.getByRole("button", { name: "Sharma ghar" }).click();
await page.getByText("Kya mangwana hai?").waitFor();
await page.getByRole("button", { name: /\+ / }).first().click();
await shot("kuch-mangwana");
await tap("Bhej do");
await page.getByText("Ghar walon ko bata diya").waitFor();

// One meal: the dishes and what they need, then her buttons.
await page.getByRole("link", { name: /Aloo gobi, Dal tadka, Roti/ }).first().click();
await see("Chahiye");
await tap("Poora saaman dekho");
await page.getByText("Masale").first().waitFor();
await shot("meal");
// Each dish is confirmed by name: a yes stays on the dish, "not clear" shows what goes in it and a video.
await page.getByRole("button", { name: "Theek hai" }).first().click();
await page.locator(".st.ok", { hasText: "Pakka" }).first().waitFor();
await page.getByRole("button", { name: "Samajh nahi aaya" }).first().click();
await see("lagta hai.");
ok((await page.getByRole("link", { name: /Video dekho/ }).first().getAttribute("href")).includes("youtube.com"), "not clear gives a recipe video");
await shot("dish-by-name");
await tap("Shuru karo");
await page.getByRole("button", { name: "Ban gaya" }).waitFor();
await tap("Kuch khatam");
await page.getByText("Kya khatam hai?").waitFor();
await page.getByPlaceholder("Cheez dhundho").fill("dahi");
await page.getByRole("button", { name: /\+ / }).first().click();
await shot("kuch-khatam");
await tap("Bhej do");
await page.getByText("Ghar walon ko bata diya").waitFor();
await tap("Ban gaya");
await page.getByText("Kitna bana?").waitFor();
await page.getByRole("button", { name: "Kam", exact: true }).first().click();
await shot("kitna-bana");
await tap("Bhej do");
await page.waitForURL(/\/cook$/);
await page.locator(".st.ok", { hasText: "Ban gaya" }).first().waitFor();
// Tomorrow's dish was made instead: the cook says which, and the two days change places. Tapping the original puts them back.
await page.getByText("Aloo gobi, Dal tadka, Roti").click();
await tap("Kuch aur banaya");
await see("Aaj kya bana? Chuniye.");
await shot("kuch-aur-banaya");
await page.getByRole("button", { name: /Matar paneer/ }).click();
await page.getByText("Aaj kya bana? Chuniye.").waitFor({ state: "hidden" });
await page.locator(".page h1", { hasText: "Matar paneer" }).first().waitFor();
ok(!(await page.locator(".page h1").first().innerText()).includes("Aloo gobi"), "today's lunch now shows what was really made");
await shot("swapped");
await tap("Kuch aur banaya");
await page.getByRole("button", { name: /Aloo gobi/ }).click();
await page.getByText("Aaj kya bana? Chuniye.").waitFor({ state: "hidden" });
await page.locator(".page h1", { hasText: "Aloo gobi" }).first().waitFor();
await page.goBack();
await page.waitForURL(/\/cook$/);

// Kal: tomorrow for every home, and the check.
await page.getByRole("link", { name: /^Kal ka menu/ }).first().click();
await see("Matar paneer, Roti");
await see("Abhi tay nahi hua");
await shot("kal");
await page.getByRole("link", { name: /Sharma ghar: Saaman check karo/ }).click();
await page.getByRole("button", { name: /Paneer/ }).click();
await page.getByRole("button", { name: /Tamatar/ }).click();
await page.getByRole("button", { name: /Tamatar/ }).click();
await shot("check");
await tap("Sharma ghar ko batao · 2");
await page.getByText("Bata diya. Shukriya!").waitFor();
await see("Sharma ghar ko bata diya");
await tap("Theek hai");
await page.waitForURL(/\/cook\/kal$/);
await page.getByText("Sharma ghar: Check ho gaya").waitFor();
await see("abhi nahi aaya");

// Chhutti.
await page.getByRole("link", { name: /Chhutti batao/ }).click();
await page.getByRole("button", { name: /Mehta ghar/ }).click();
await shot("chhutti");
await tap("Chhutti bhej do");
await page.getByText("Chhutti bata di").waitFor();
await tap("Aaj");

// Mere ghar: her Haan for the new home.
await page.getByRole("link", { name: /^Mere ghar/ }).first().click();
await shot("mere-ghar");
await tap("Haan");
await page.getByText("3 ghar").waitFor();

// Hisaab: Mehta marked this month paid, she ticks Mil gaya, and saves her UPI ID.
await page.goto(`${APP}/cook`);
await page.getByRole("link", { name: /^Hisaab/ }).click();
await see("₹10,500");
await see("Ghar ne UPI se bheja");
await tap("Mil gaya");
await page.locator(".st.ok", { hasText: "Mil gaya" }).waitFor();
await page.fill("#upi", "rekha@okaxis");
await tap("Save karo");
await page.getByText("Save ho gaya").waitFor();
await shot("hisaab");

// Settings: her language follows her.
await page.goto(`${APP}/cook/settings`);
await tap("ಕನ್ನಡ");
await page.getByText("ಭಾಷೆ").waitFor();
await page.goto(`${APP}/cook`);
await page.getByText("ಇಂದು").first().waitFor();
await shot("aaj-kannada");
await page.goto(`${APP}/cook/settings`);
await tap("Hinglish");
await page.getByText("Bhasha").waitFor();
await shot("settings");
await tap("Logout");
await page.getByText("Logout karna hai?").waitFor();
await page.locator(".sheet").getByRole("button", { name: "Logout" }).click();
await page.getByText("WhatsApp se login").waitFor();
ok(true, "signed out");

await browser.close();
console.log(`\nAll good. Screenshots in ${OUT}/`);
