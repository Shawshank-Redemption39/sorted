// The cook's side in a phone-sized browser: WhatsApp se login, Aaj, a meal (Shuru, Kuch khatam, Ban
// gaya), Kal and the check, chhutti, Mere ghar, Hisaab and settings.
// Needs: pnpm dev:stack and the web app (see README.md). Pictures: build/e2e-shots/cook/.
import { execFileSync } from "node:child_process";
import { APP, cookSays, newNumber, walk } from "./lib.mjs";

const w = await walk("cook");
const number = newNumber();
const cook = (text) => cookSays(number, text);
const seed = (...more) => execFileSync("npx", ["tsx", "tests/e2e/cook-seed.ts", `+91${number}`, ...more], { encoding: "utf8" });
const { ok } = w;
seed();
cook("Sharma");
cook("Haan");
seed("another");

const page = await w.phone();
const shot = (name) => w.shot(page, name, true);
const tap = (text) => page.getByRole("button", { name: text }).first().click();
const see = (text) => w.sees(page.getByText(text), `shows "${text}"`);

// Signing in: the welcome screen has a way in for the cook, who starts on WhatsApp.
await page.goto(APP);
await page.getByRole("button", { name: "Skip" }).click(); // the opening story
await page.getByText("Main cook hoon").click();
await page.waitForURL(/\/cook$/);
await see("WhatsApp se login");
ok((await page.getByRole("link", { name: /WhatsApp kholo/ }).getAttribute("href")).includes("?text=Login"), "the button opens WhatsApp with Login typed");
await shot("login");
await tap("हिन्दी");
await see("WhatsApp से लॉगिन");
await tap("Hinglish");

// A wrong link says so in the cook's words.
await page.goto(`${APP}/#cook-login=not-a-real-link`);
await page.getByText("Yeh link purana ho gaya").waitFor();
ok(!page.url().includes("cook-login"), "the link's secret leaves the address bar");

// The bot's reply to "Login" carries the link.
const link = cook("Login").match(/http\S+#cook-login=[0-9a-f]+/)?.[0];
ok(link, "the bot replied with a login link");
await page.goto(link);
await page.getByText("Namaste ji").waitFor();
await see("Sharma ghar");
await see("Mehta ghar");
await see("Gupta ghar ne aapko Sorted par joda hai");
ok(!(await page.content()).includes("Chole"), "a home the cook hasn't said Haan for shows no menu");
await shot("aaj");

// Something the family didn't note: the cook picks the home, taps a vegetable and sends it.
await tap("Kuch mangwana hai");
await page.getByRole("button", { name: "Sharma ghar" }).click();
await page.getByText("Kya mangwana hai?").waitFor();
await page.locator("button.chip:has(.sign-in)").first().click();
await shot("kuch-mangwana");
await tap("Bhej do");
await page.getByText("Ghar walon ko bata diya").waitFor();

// One meal: the dishes and what they need, then the buttons.
await page.getByText("Aloo gobi, Dal tadka, Roti").click();
await see("Chahiye");
await tap("Poora saaman dekho");
await page.getByText("Masale").first().waitFor();
await shot("meal");
// Each dish is confirmed by name: a yes stays on the dish, "not clear" shows what goes in it and a video.
await page.getByRole("button", { name: "Theek hai" }).first().click();
await w.sees(page.locator(".pill.go", { hasText: "Pakka" }), "the dish says Pakka");
await page.getByRole("button", { name: "Samajh nahi aaya" }).first().click();
await see("lagta hai.");
ok((await page.getByRole("link", { name: /Video dekho/ }).first().getAttribute("href")).includes("youtube.com"), "not clear gives a recipe video");
await shot("dish-by-name");
await tap("Shuru karo");
await page.getByRole("button", { name: "Ban gaya" }).waitFor();
await tap("Kuch khatam");
await page.getByText("Kya khatam hai?").waitFor();
await page.getByPlaceholder("Cheez dhundho").fill("dahi");
await page.locator("button.chip:has(.sign-in)").first().click();
await shot("kuch-khatam");
await tap("Bhej do");
await page.getByText("Ghar walon ko bata diya").waitFor();
await tap("Ban gaya");
await page.getByText("Kitna bana?").waitFor();
await page.getByRole("button", { name: "Kam", exact: true }).first().click();
await shot("kitna-bana");
await tap("Bhej do");
await page.waitForURL(/\/cook$/);
await page.locator(".pill.go", { hasText: "Ban gaya" }).first().waitFor();
// The cook made tomorrow's dish instead and says which, and the two days change places. Tapping the original puts them back.
await page.getByText("Aloo gobi, Dal tadka, Roti").click();
await tap("Kuch aur banaya");
await see("Aaj kya bana? Chuniye.");
await shot("kuch-aur-banaya");
await page.getByRole("button", { name: /Matar paneer/ }).click();
await page.getByText("Aaj kya bana? Chuniye.").waitFor({ state: "hidden" });
await page.locator(".page .dish-name", { hasText: "Matar paneer" }).first().waitFor();
ok(!(await page.locator(".page .dish-name").allInnerTexts()).includes("Aloo gobi"), "today's lunch now shows what was really made");
await shot("swapped");
await tap("Kuch aur banaya");
await page.getByRole("button", { name: /Aloo gobi/ }).click();
await page.getByText("Aaj kya bana? Chuniye.").waitFor({ state: "hidden" });
await page.locator(".page .dish-name", { hasText: "Aloo gobi" }).first().waitFor();
await page.goBack();
await page.waitForURL(/\/cook$/);

// Kal: tomorrow for every home, and the check.
await page.getByRole("link", { name: "Kal", exact: true }).click();
await see("Matar paneer, Roti");
await see("Abhi tay nahi hua");
await shot("kal");
await page.getByRole("link", { name: /Sharma ghar: Saaman check karo/ }).click();
await page.getByRole("button", { name: /Paneer/ }).click();
await page.getByRole("button", { name: /Tamatar/ }).click();
await page.getByRole("button", { name: /Tamatar/ }).click();
await shot("check");
await tap("Bhej do · 2 cheez");
await page.waitForURL(/\/cook\/kal$/);
await page.getByText("Sharma ghar: Check ho gaya").waitFor();
await see("abhi nahi aaya");

// Chhutti.
await page.getByText(/^Nahi aa/).click();
await page.getByRole("button", { name: /Mehta ghar/ }).click();
await shot("chhutti");
await tap("Chhutti bhej do");
await page.getByText("Chhutti bata di").waitFor();
await tap("Aaj");

// Mere ghar: a Haan for the new home.
await page.getByRole("link", { name: "Mere ghar" }).click();
await shot("mere-ghar");
await tap("Haan");
await page.getByText("3 ghar").waitFor();

// Hisaab: Mehta marked this month paid, the cook ticks Mil gaya, and saves a UPI ID.
await page.getByRole("link", { name: "Hisaab" }).click();
await see("₹10,500");
await see("Ghar ne UPI se bheja");
await tap("Mil gaya");
await page.locator(".line.go", { hasText: "Mil gaya" }).waitFor();
await page.fill("#upi", "rekha@okaxis");
await tap("Save karo");
await page.getByText("Save ho gaya").waitFor();
await shot("hisaab");

// Settings: the language follows the cook.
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
await page.getByText("WhatsApp se login").waitFor();
ok(true, "signed out");

await w.done();
