// Connecting Zepto when the address has to be pasted back (what real homes do today): the guide film,
// the steps one at a time, and a phone that reloads Sorted halfway, which must not lose the sign-in.
// Needs: a dev stack started with ZEPTO_PASTE=1, and the web app (see README.md). It connects the
// stand-in's one Zepto account, so don't run it beside zepto.e2e.mjs. Pictures: build/e2e-shots/zepto-connect/.
import { APP, btn, homeName, homeOf, laterToAll, setUpHome, sheet, walk } from "./lib.mjs";

const w = await walk("zepto-connect");
const { db, ok, sees, shot } = w;
const priya = await w.phone({ permissions: ["clipboard-read", "clipboard-write"] });
const media = [];
priya.on("request", (r) => /zepto-guide\.mp4/.test(r.url()) && media.push(r.url()));
const HOME = homeName("Sharma");
await setUpHome(priya, { home: HOME });
await laterToAll(priya);
const home = await homeOf(w, HOME);
const CONNECT = `${APP}/groceries?connect=1`;

// From Groceries: "Your Zepto account", and what connecting gives, before anything opens.
await priya.goto(`${APP}/groceries`);
await priya.getByRole("button", { name: /Your Zepto account/ }).click();
await sees(sheet(priya).getByText(/nothing is ordered until you tap Pay/), "Groceries says what connecting does first");
ok(media.length === 0, "neither Meals nor Groceries fetches the film");
await btn(sheet(priya), "Connect Zepto").click();

// The film opens by itself the first time, and after that waits behind a card.
const film = priya.getByRole("dialog", { name: "How connecting Zepto works" });
await sees(film, "the film opens by itself the first time");
await priya.waitForTimeout(2000);
await shot(priya, "first-visit-film");
ok(media.length > 0, "it loads only then");
ok(await film.locator("video").evaluate((v) => v.muted && v.readyState >= 1), "muted, and loaded");
await film.getByRole("button", { name: "Close" }).click();
await sees(priya.getByText("See how it works"), "closing it leaves the Connect screen, with a card for the film");
ok((await film.count()) === 0, "and the film is gone");
await priya.reload();
await priya.getByText("See how it works").waitFor();
await priya.waitForTimeout(800);
ok((await film.count()) === 0, "it doesn't pop up a second time");
await priya.getByText("See how it works").click();
await sees(film, "the card opens it again");
await film.getByRole("button", { name: /Got it/ }).click();
await sees(priya.getByText("Step 1 of 3"), "Got it closes the film and starts the connect");
ok((await film.count()) === 0, "with nothing over it");
await shot(priya, "step-1");

// The phone reloads Sorted while Priya is on Zepto's page: the step is kept.
const link = priya.getByRole("link", { name: "Open Zepto sign-in", exact: true });
const href = await link.getAttribute("href");
await link.click();
await priya.getByText("Step 2 of 3").waitFor();
await priya.reload();
await sees(priya.getByText("Step 2 of 3"), "a reload stays on step 2");
await shot(priya, "step-2-after-reload");
await priya.goto(APP);
await priya.locator(".today").waitFor();
await priya.goto(CONNECT);
await sees(priya.getByText("Step 2 of 3"), "going to Meals and coming back is still step 2");
// A sign-in too old to finish starts over, with the button the words name.
await priya.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("sorted-zepto-signin"));
  localStorage.setItem("sorted-zepto-signin", JSON.stringify({ ...s, at: s.at - 10 * 60_000 }));
});
await priya.reload();
await sees(btn(priya, "Connect Zepto"), "after 10 minutes it starts from the beginning");
await btn(priya, "Connect Zepto").click();
await priya.getByText("Step 1 of 3").waitFor();
const fresh = await link.getAttribute("href");
await link.click();
const address = (await fetch(fresh, { redirect: "manual" })).headers.get("location");
const old = (await fetch(href, { redirect: "manual" })).headers.get("location");
await priya.reload();
await priya.evaluate((t) => navigator.clipboard.writeText(t), address);
await btn(priya, "Paste and connect").click();
await sees(priya.getByText("Where should Zepto deliver?"), "the address copied before the reload connects Zepto");
// The address step can show a moment before the answer to Paste and connect is back.
await priya.waitForFunction(() => localStorage.getItem("sorted-zepto-signin") === null).catch(() => ok(false, "nothing is left on the phone once connected"));
await shot(priya, "connected-pick-address");
await priya.locator(".zp-card button.zp-row").first().click();
await sees(priya.getByRole("heading", { name: "You're all set" }), "picking the address ends on You're all set");
await shot(priya, "all-set");
await btn(priya, "Continue").click();
await sees(priya.getByRole("heading", { name: "Aisles" }), "and Continue opens Groceries, now Zepto's shop");
await priya.goto(`${APP}/zepto`);
await priya.getByRole("link", { name: "Shop on Zepto" }).click();
await sees(priya.getByRole("heading", { name: "Aisles" }), "an empty cart leads to Groceries");
await priya.goto(`${APP}/zepto`);
await btn(priya, "Change").click();
await priya.locator(".zp-card button.zp-row").first().click();
await sees(priya.getByText("Nothing here. Your list has nothing to buy."), "changing the address later goes back to the cart, with no All set");

// An address from a sign-in that was replaced: back to the Connect button, with the reason.
await db.query("delete from private.zepto_connections where household_id = $1", [home.id]);
await priya.waitForTimeout(10_500); // what is on the phone counts as fresh for 10 seconds
await priya.goto(CONNECT);
await btn(priya, "Connect Zepto").click();
await link.click();
await priya.evaluate((t) => navigator.clipboard.writeText(t), old);
await btn(priya, "Paste and connect").click();
await sees(priya.getByText("That sign-in took too long"), "an address that can't work any more says why");
await sees(btn(priya, "Connect Zepto"), "and goes back to Connect Zepto");
await shot(priya, "start-again");

// Started from the prompt on Meals: Continue goes back to Meals.
await db.query("delete from private.zepto_connections where household_id = $1", [home.id]);
await priya.waitForTimeout(10_500);
await priya.evaluate((id) => localStorage.setItem(`sorted-first-prompts-${id}`, '["family","cook"]'), home.id);
for (const [press, where] of [["Continue", ".today"], ["Go to Groceries", ".groc"]]) {
  await priya.goto(APP);
  await btn(sheet(priya), "Connect Zepto").click();
  await btn(priya, "Connect Zepto").click();
  await link.click();
  const at = (await fetch(await priya.getByRole("link", { name: "Open Zepto sign-in again" }).getAttribute("href"), { redirect: "manual" })).headers.get("location");
  await priya.evaluate((t) => navigator.clipboard.writeText(t), at);
  await btn(priya, "Paste and connect").click();
  await priya.getByText("Where should Zepto deliver?").waitFor();
  await priya.locator(".zp-card button.zp-row").first().click();
  await priya.getByRole("heading", { name: "You're all set" }).waitFor();
  await btn(priya, press).click();
  await sees(priya.locator(where), `from Meals' prompt: ${press} works`);
  await db.query("delete from private.zepto_connections where household_id = $1", [home.id]);
  await priya.evaluate((id) => localStorage.setItem(`sorted-first-prompts-${id}`, '["family","cook"]'), home.id);
  await priya.waitForTimeout(10_500);
}
await w.done();
