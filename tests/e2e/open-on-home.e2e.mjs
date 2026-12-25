// Where the app opens: always on Meals after setup or signing back in, wherever the person was when they
// signed out, and a reload never moves them to another page. Only Zepto's sign-in lands on Groceries.
// Addresses from before the three tabs (Week, Table, Kitchen) still lead somewhere sensible.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Pictures: build/e2e-shots/open-on-home/.
import { APP, btn, homeName, homeOf, laterToAll, setUpHome, sheet, walk } from "./lib.mjs";

const w = await walk("open-on-home");
const one = await w.phone();
const two = await one.context().newPage(); // a second tab of the same phone
two.setDefaultTimeout(12_000);
two.on("pageerror", (e) => w.errors.push(e.message));
/** Waits for things to settle, then checks the address. */
const isAt = async (p, want, what) => {
  await p.waitForTimeout(1500);
  const at = p.url().replace(APP, "");
  w.ok(at === want, `${what} -> ${want}${at === want ? "" : ` (got ${at})`}`);
};
async function signOut(p) {
  await p.goto(`${APP}/settings`);
  await btn(p, "Sign out on this phone").click();
  await sheet(p).getByRole("button", { name: "Stay", exact: true }).waitFor(); // it asks first
  await sheet(p).getByRole("button", { name: "Sign out", exact: true }).click();
  await p.getByRole("link", { name: "Set up my home" }).waitFor();
}

await one.goto(`${APP}/groceries`); // a page inside the app, on a phone with no home
await isAt(one, "/", "no home yet");
await setUpHome(one, { home: homeName("Sharma") });
await isAt(one, "/", "first open after setup");
await laterToAll(one);

await two.goto(`${APP}/groceries`);
await isAt(two, "/groceries", "Groceries opened by the person");
await two.reload();
await isAt(two, "/groceries", "Groceries reloaded stays put");
await two.goto(`${APP}/house`);
await two.reload();
await isAt(two, "/house", "House reloaded stays put");
for (const [old, now] of [["/week", "/"], ["/table", "/"], ["/kitchen", "/at-home"], ["/a-page-that-never-was", "/"]]) {
  await two.goto(APP + old);
  await isAt(two, now, `an old link to ${old}`);
}

await two.goto(`${APP}/groceries`);
await signOut(one);
await two.reload();
await isAt(two, "/", "the Groceries tab after signing out");
const HOME = homeName("Verma");
await setUpHome(one, { home: HOME, story: "seen-before" });
await isAt(one, "/", "a new home after signing out from You");
await laterToAll(one);
await w.shot(one, "after-setup");
await two.reload();
await isAt(two, "/", "the old Groceries tab reloaded");
await w.shot(two, "old-tab-reloaded");

const home = await homeOf(w, HOME);
await signOut(one);
await one.goto(`${APP}/join`);
await one.locator("#code").fill(home.code);
await one.locator("#name").fill("Priya");
await btn(one, /Ask to join/).click();
await isAt(one, "/", "signed back in with the house code");
await w.sees(one.locator(".next-meal"), "and it is Meals, not a wait to be let in");

await one.goto(`${APP}/groceries?connect=1`);
const film = one.getByRole("dialog", { name: "How connecting Zepto works" });
if (await film.waitFor({ timeout: 3000 }).then(() => true, () => false)) await film.getByRole("button", { name: "Close" }).click();
await btn(one, "Connect Zepto").click(); // the stand-in signs in at once and returns to the app
// It signs in within a second, so the phone's saved "not connected" still counts as fresh until the
// next 20-second refresh. A real sign-in, with its OTP, takes longer than that copy lasts.
await one.getByText("Where should Zepto deliver?").waitFor({ timeout: 25_000 });
await isAt(one, "/groceries", "back from Zepto's sign-in");
await two.goto(`${APP}/?zepto=failed`);
await isAt(two, "/groceries?zepto=failed", "a Zepto sign-in that failed");
await w.done();
