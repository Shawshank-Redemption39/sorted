// What every walk-through here shares: the addresses, a phone-sized Chrome, the local database, a way
// to say what is being checked, and setting up a home by tapping through setup like a new family.
//
// Each run makes its own home and its own cook's number, so scripts can run one after the other, or two
// at a time, on one `pnpm dev:stack`. (Zepto's stand-in has one account, so only one Zepto script at a time.)
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const pg = require("pg");
import { look } from "./look.mjs";

export const APP = (process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, "");
export const API = (process.env.API_URL ?? "http://localhost:54321").replace(/\/$/, "");
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" };

/** The iPhone sizes every screen is looked at on: the small SE, an SE, and the one the script runs on. */
const LOOK_SIZES = [{ width: 320, height: 568 }, { width: 375, height: 667 }];
/** Set LOOK_SIZES="360x640,1280x800" to look at other sizes instead; each one's picture is then kept too. */
const MORE_SIZES = (process.env.LOOK_SIZES ?? "").split(",").filter(Boolean).map((s) => s.split("x").map(Number)).map(([width, height]) => ({ width, height }));

/** A cook's number nobody else has: "98" and eight digits that change with every run. */
let numbers = 0;
export const newNumber = () => `98${String((Date.now() + ++numbers * 7919) % 100_000_000).padStart(8, "0")}`;

/** The cook writes to Sorted on WhatsApp; gives back what the bot answered. */
export const cookSays = (number, text) =>
  execFileSync("npx", ["tsx", "tests/e2e/cook-says.ts", `+91${number}`, text], { encoding: "utf8", env: { ...process.env, APP_URL: `${APP}/` } });

/** Starts one walk-through. `name` is also the folder its pictures go to. */
export async function walk(name, { launch = {}, phone = PHONE } = {}) {
  const OUT = `build/e2e-shots/${name}`;
  mkdirSync(OUT, { recursive: true });
  const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: process.env.SORTED_DB ?? "sorted_dev" });
  await db.connect();
  // BROWSER=webkit runs in Safari's engine.
  const browser = await playwright[process.env.BROWSER ?? "chromium"].launch({ ...launch, env: { ...process.env, LD_PRELOAD: "" } });
  const errors = [];
  const pages = [];
  const bugs = [];
  const odd = [];
  let n = 0;
  const w = {
    OUT,
    db,
    browser,
    errors,
    /** The first row a question to the database gives. */
    one: async (sql, params = []) => (await db.query(sql, params)).rows[0],
    /** Another phone, with nothing on it yet. */
    phone: async (more = {}) => {
      const page = await (await browser.newContext({ ...phone, ...more })).newPage();
      // The phone's clock, moved by this many hours, when the backend runs on a moved clock too (README.md).
      const shift = Number(process.env.CLOCK_SHIFT_HOURS ?? 0) * 3_600_000;
      if (shift)
        await page.addInitScript((ms) => {
          const Real = Date;
          globalThis.Date = class extends Real {
            constructor(...a) {
              super(...(a.length ? a : [Real.now() + ms]));
            }
            static now = () => Real.now() + ms;
          };
        }, shift);
      page.setDefaultTimeout(12_000);
      // Safari's engine calls a request cut short by opening another page an error of the page.
      page.on("pageerror", (e) => / due to access control checks\.$/.test(e.message) || errors.push(e.message));
      pages.push(page);
      return page;
    },
    shot: async (page, what, full = false) => {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${what}.png`, fullPage: full });
      await w.look(page, what);
    },
    /** Does anything overlap, get cut off or can't be tapped (look.mjs)? At this size and on small iPhones. Said at the end. */
    look: async (page, what, sizes = MORE_SIZES.length ? MORE_SIZES : LOOK_SIZES) => {
      const mine = page.viewportSize();
      const at = async (size) => {
        for (const wrong of await look(page)) {
          odd.push(`${what} (${size.width}x${size.height}): ${wrong}`);
          console.error(`LOOKS WRONG: ${odd.at(-1)}`);
        }
      };
      await at(mine);
      for (const size of sizes) {
        await page.setViewportSize(size);
        await page.waitForTimeout(150);
        if (MORE_SIZES.length) await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}-${what}-${size.width}x${size.height}.png`, scale: "css" });
        await at(size);
      }
      await page.setViewportSize(mine);
    },
    ok: (cond, what) => {
      if (!cond) throw new Error(`Not as expected: ${what}`);
      console.log(`ok: ${what}`);
    },
    /** A check the app fails today because of a known bug: said loudly, and the run ends red, but the rest still runs. */
    bug: (cond, what) => {
      if (cond) return w.ok(true, what);
      bugs.push(what);
      console.error(`BUG IN THE APP: ${what}`);
    },
    /** Waits for it to show; fails with these words when it doesn't. */
    sees: async (where, what) => {
      await where.first().waitFor().catch(() => {
        throw new Error(`Not as expected: ${what}`);
      });
      console.log(`ok: ${what}`);
    },
    done: async () => {
      await browser.close();
      await db.end();
      w.ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
      if (odd.length) {
        console.error(`\nThese look wrong on the screen:\n${odd.map((b) => `- ${b}`).join("\n")}`);
        process.exit(1);
      }
      if (bugs.length) {
        console.error(`\nEverything else is good, but the app gets this wrong:\n${bugs.map((b) => `- ${b}`).join("\n")}`);
        process.exit(1);
      }
      console.log(`\nAll good. Pictures in ${OUT}/`);
    },
  };
  // A step that goes wrong stops the run; what each phone showed then is kept.
  const fail = async (e) => {
    console.error(e);
    for (const [i, p] of pages.entries()) {
      if (p.isClosed()) continue;
      console.error(`phone ${i + 1} was at ${p.url()}`);
      const words = await p.evaluate(() => [...document.querySelectorAll(".sheet, .toast, .strip, .g-over, .page")].map((e) => `[${e.className}] ${e.innerText.replace(/\s+/g, " ").slice(0, 500)}`)).catch(() => []);
      console.error(`and showed:\n${words.join("\n")}`);
      await p.screenshot({ path: `${OUT}/failed-${i + 1}.png` }).catch(() => {});
    }
    if (errors.length) console.error("page errors:", errors);
    process.exit(1);
  };
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
  return w;
}

export const btn = (page, name) => page.getByRole("button", { name }).first();
/** Today has one round button to everything else, More. From there a page is one tap away. */
const ROW = { Week: "This week" };
export async function tab(page, name) {
  await page.goto(`${APP}/more`);
  await page.locator(".more-links").getByRole("link", { name: ROW[name] ?? name, exact: true }).click();
}
export const strip = (page) => page.locator(".strip");
/** Opens a date in the calendar on This week: only its meals show below. */
export async function openDate(page, date) {
  if (new URL(page.url()).pathname !== "/week") await page.goto(`${APP}/week`);
  await page.locator(".mcal").waitFor();
  const at = page.locator(`#day-${date}`);
  if (!(await at.count())) await page.locator(".mcal-month").click();
  if ((await at.getAttribute("aria-pressed")) !== "true") await at.click();
  await page.locator(`#day-${date}[aria-pressed=true]`).waitFor();
}
/** The meals under the calendar. */
export const coming = (page) => page.locator(".wk-field");
/** A day's line to its Approve page, on This week. */
export const approveLink = (page, date) => page.locator(`#meals-${date}`).getByRole("link", { name: /Suggested · Check|Needs OK · Approve/ });
export const sheet = (page) => page.locator(".sheet");

/** The one-at-a-time prompts a new home meets on Today ("Who else is in your home?", …): later, each of them. */
export async function laterToAll(page) {
  await page.locator(".today").waitFor();
  for (let quiet = 0; quiet < 2; ) {
    const later = page.locator(".sheet").getByRole("button", { name: "Later", exact: true });
    if (await later.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
      await later.click();
      quiet = 0;
    } else quiet++;
  }
}

/**
 * A new family taps through setup, up to Today. The cook has no day off unless `off` says so, so the
 * same days are cooking days whichever day this runs. `at` gets each step's name, for pictures.
 * `story`: "skip" the opening story; "seen-before" on this phone, so it doesn't show; "seen" when the page is already past it.
 */
export async function setUpHome(page, { home, name = "Priya", cook = "Rekha", number = newNumber(), arrives = "10:30", meals = ["Lunch", "Dinner"], off = [], story = "skip", at = async () => {} }) {
  if (story !== "seen") {
    await page.goto(APP);
    if (story === "skip") await btn(page, "Skip").click();
    await page.getByRole("link", { name: "Set up my home" }).click();
  }
  await page.locator("#home").waitFor();
  await at("add-your-home");
  await page.locator("#home").fill(home);
  await page.locator("#name").fill(name);
  await btn(page, "Continue").click();
  await page.getByText("Who eats at home?").waitFor();
  await at("step1-who-eats");
  await btn(page, "Next").click();
  await page.getByText("How does your home eat?").waitFor();
  await at("step2-taste");
  await btn(page, "Next").click();
  const tiles = page.locator(".plate-pick.three .pp");
  await tiles.first().waitFor();
  for (let k = 0; k < 4; k++) await tiles.nth(k).click();
  await at("step3-dishes");
  await btn(page, "Next").click();
  await page.locator("#cname").fill(cook);
  await page.locator("#cphone").fill(number);
  for (const m of meals) await page.getByRole("button", { name: m, exact: true }).click();
  await page.locator("#carr").fill(arrives);
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    const day = page.getByRole("button", { name: d, exact: true });
    if (((await day.getAttribute("aria-pressed")) === "true") !== off.includes(d)) await day.click();
  }
  await at("step4-cook");
  await btn(page, "Next").click();
  await at("is-this-the-number");
  await btn(page, "Yes, that's right").click();
  await page.getByText(`Send ${cook} the link`).waitFor();
  await at("send-the-link");
  await btn(page, "Send link later").click();
  await page.getByText("You're set.").waitFor();
  // Sorted fills in its ideas while this screen is up.
  await page.waitForTimeout(1500);
  await at("youre-set");
  await page.locator(".dock .btn").click();
  await page.locator(".today").waitFor();
  return { number };
}

/** The home just made, by its name: its id, its code, and who set it up. */
export async function homeOf(w, name) {
  const h = await w.one("select id, house_code from public.households where name = $1 order by created_at desc limit 1", [name]);
  const me = await w.one("select id, auth_user_ids[1] as uid from public.members where household_id = $1 order by created_at limit 1", [h.id]);
  const day = async (plus) => await w.one("select (private.today_ist() + $1::int)::text as d, trim(to_char(private.today_ist() + $1::int, 'FMDay')) as name", [plus]);
  /** Runs a database function as this person, the way the app does. */
  const as = async (sql, params = []) => {
    await w.db.query("begin");
    try {
      await w.db.query("set local role authenticated");
      await w.db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: me.uid, role: "authenticated" })]);
      const r = await w.db.query(sql, params);
      await w.db.query("commit");
      return r.rows;
    } catch (e) {
      await w.db.query("rollback");
      throw e;
    }
  };
  return { id: h.id, code: h.house_code, me: me.id, day, as, plan: (date, meal, dishes) => as("select public.plan_meal($1, $2, $3, $4)", [h.id, date, meal, JSON.stringify(dishes.map((dish_id) => ({ dish_id })))]) };
}

/** What Pick has chosen so far, from its bar at the bottom. */
export const pickedNames = async (page) => ((await page.locator(".bar-sum").count()) ? (await page.locator(".bar-sum b").innerText()).split(", ") : []);
/** Takes everything off the meal being picked. */
export async function clearPicked(page) {
  await page.waitForTimeout(500);
  if (!(await page.locator(".bar-sum").count())) return;
  await page.locator(".bar-sum").click();
  for (let left = await page.locator(".picked .item").count(); left; left--) await page.locator(".picked-x").first().click();
  await page.locator(".sheet").waitFor({ state: "detached" });
  await page.waitForTimeout(400); // the shield against a double tap
}

/** A name no other run has used, still easy to say. */
export const homeName = (base) => `${base} ${String(Date.now() % 1_000_000).padStart(6, "0")} ghar`;

/** Opens one of the things waiting on More, by its words. */
export async function waiting(page, words) {
  await page.goto(`${APP}/more`);
  const it = page.locator(".more-ask", { hasText: words });
  await it.first().waitFor();
  return it.first();
}

/** Everything the bar at the bottom of the page has waiting, most urgent first; it is left on the first one. */
export async function asks(page) {
  const bar = strip(page);
  if (!(await bar.count())) return [];
  const next = bar.getByRole("button", { name: "Show the next thing" });
  const title = async () => (await bar.locator(".strip-text > b").innerText()).trim();
  const many = await next.count();
  const total = many ? Number((await bar.locator(".strip-kicker").innerText()).match(/of (\d+)/)[1]) : 1;
  const all = [];
  for (let i = 0; i < total; i++) {
    all.push(await title());
    if (many) await next.click();
  }
  return all;
}

/** Turns the strip to the ask with these words and gives it back. */
export async function ask(page, words) {
  const bar = strip(page);
  const it = bar.filter({ has: page.locator(".strip-text > b", { hasText: words }) });
  for (let i = 0; i < 12 && !(await it.count()); i++) {
    const next = bar.getByRole("button", { name: "Show the next thing" });
    if (!(await next.count())) break;
    await next.click();
  }
  if (!(await it.count())) throw new Error(`Not as expected: the strip never says ${words}; it has: ${(await asks(page)).join(" | ") || "nothing"}`);
  return it;
}

/** The phone's clock at this time today in India, so evening things can be checked in the morning. Call it before the page opens anything, and again to move on. */
const moved = new WeakSet();
export async function clockAt(page, time) {
  const at = new Date(`${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T${time}:00+05:30`);
  if (moved.has(page)) return page.clock.setSystemTime(at);
  moved.add(page);
  await page.clock.install({ time: at });
  // The screens the phone keeps are dropped on every open, so what a script changes in the database shows at once.
  await page.addInitScript(() => localStorage.removeItem("sorted-screens"));
}
