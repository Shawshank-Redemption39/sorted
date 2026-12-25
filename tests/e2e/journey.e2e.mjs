// The demo video of what a home does after setup, with the cook's WhatsApp beside the app:
//   Day 1 (Monday evening): plan two days, Tuesday (the family checks it) and Wednesday (the cook
//   checks it on Tuesday's visit); 7 PM the Zepto cart fills with what Tuesday needs.
//   Day 2 (Tuesday): the cook types the home's name, gets today's food and Wednesday's check, and
//   answers with a voice note; the family approves; 7 PM it is in the Zepto cart. From then on the
//   family plans one day: Thursday.
//
// The days are real days on the database's clock, so it needs a clock that can be moved:
//   apt-get install faketime          (libfaketime)
//   mkdir -p /tmp/fake && echo +0 > /tmp/fake/time && chmod 666 /tmp/fake/time
//   LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 FAKETIME_TIMESTAMP_FILE=/tmp/fake/time FAKETIME_NO_CACHE=1 pnpm db:local
//     (stop it first if it is already running: bash scripts/local-db.sh stop)
//   LD_PRELOAD=... FAKETIME_TIMESTAMP_FILE=/tmp/fake/time FAKETIME_NO_CACHE=1 SORTED_TOKEN_HOURS=96 POSTGREST_BIN=/path/to/postgrest pnpm dev:stack
//   pnpm --filter @sorted/web dev
//   node tests/e2e/journey.e2e.mjs        -> build/e2e-shots/journey/journey.mp4 (and stills)
// The browser's clock is moved with Playwright; the bot and dev:stack run with the same fake clock.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = resolve("build/e2e-shots/journey");
const TIME_FILE = process.env.FAKETIME_FILE ?? "/tmp/fake/time";
const FAKETIME = { LD_PRELOAD: "/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1", FAKETIME_TIMESTAMP_FILE: TIME_FILE, FAKETIME_NO_CACHE: "1" };
const COOK = "+919800000001";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "raw"), { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();

// ---------- The clock: the database, the bot and the browser all move together ----------

// Monday 21 Dec 2026 is day 1. Times are India time.
const IST = (day, time) => new Date(`2026-12-${day}T${time}:00+05:30`);
let ctx;
async function setClock(at) {
  writeFileSync(TIME_FILE, `+${Math.round((at.getTime() - Date.now()) / 1000)}\n`);
  if (ctx) await ctx.clock.setSystemTime(at);
}

// ---------- The cook on WhatsApp ----------

const chat = []; // { from: "cook" | "sorted", body, buttons, list, voice }
function cookSays(text) {
  const out = execFileSync("npx", ["tsx", "tests/e2e/cook-says.ts", COOK, text], { encoding: "utf8", env: { ...process.env, ...FAKETIME, COOK_SAYS_JSON: "1" } });
  const replies = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  return replies;
}

// ---------- The stage: captions, the family's phone, the cook's WhatsApp ----------

const STAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 1280px; height: 720px; overflow: hidden; font-family: "Plus Jakarta Sans", system-ui, sans-serif; background: #efe4d6; color: #2b1a12; }
  .cap { position: absolute; left: 36px; top: 40px; width: 400px; }
  .when { display: inline-block; background: #b5532f; color: #fff; font-weight: 800; font-size: 15px; padding: 7px 14px; border-radius: 999px; letter-spacing: .2px; }
  .cap h1 { font-size: 30px; line-height: 1.15; margin: 16px 0 12px; font-weight: 800; }
  .cap p { font-size: 18px; line-height: 1.45; margin: 0 0 10px; color: #4a3428; }
  .cap .rule { margin-top: 18px; background: #fff8ef; border-radius: 14px; padding: 12px 14px; font-size: 15px; line-height: 1.4; box-shadow: inset 0 0 0 2px #e9b949; }
  .phone { position: absolute; top: 22px; width: 330px; height: 676px; border-radius: 38px; background: #1c1410; padding: 12px; box-shadow: 0 18px 40px rgba(60,30,10,.25); }
  .phone .screen { width: 306px; height: 652px; border-radius: 28px; overflow: hidden; position: relative; background: #f5ede3; }
  .label { position: absolute; top: 0; width: 330px; text-align: center; font-size: 13px; font-weight: 700; color: #6b5242; }
  #fam { left: 470px; } #famlabel { left: 470px; top: 2px; }
  #wa { left: 920px; } #walabel { left: 920px; top: 2px; }
  iframe { border: 0; width: 390px; height: 831px; transform: scale(0.7846); transform-origin: 0 0; background: #f5ede3; }
  .wa { height: 100%; display: flex; flex-direction: column; background: #efeae2; font-family: system-ui, sans-serif; }
  .wa .head { background: #075e54; color: #fff; padding: 14px 14px 12px; display: flex; gap: 10px; align-items: center; }
  .wa .av { width: 34px; height: 34px; border-radius: 50%; background: #25d366; display: grid; place-items: center; font-weight: 800; }
  .wa .t { font-weight: 700; font-size: 15px; } .wa .s { font-size: 11px; opacity: .85; }
  .wa .msgs { flex: 1; overflow: hidden; padding: 10px 8px; display: flex; flex-direction: column; justify-content: flex-end; gap: 6px; }
  .b { max-width: 86%; padding: 7px 9px; border-radius: 9px; font-size: 12.5px; line-height: 1.35; white-space: pre-wrap; box-shadow: 0 1px 1px rgba(0,0,0,.12); }
  .b.in { background: #fff; align-self: flex-start; border-top-left-radius: 2px; }
  .b.out { background: #d9fdd3; align-self: flex-end; border-top-right-radius: 2px; }
  .btns { display: flex; flex-direction: column; gap: 4px; align-self: flex-start; width: 86%; }
  .btns span { background: #fff; color: #0a7cff; text-align: center; border-radius: 9px; padding: 6px; font-size: 12.5px; font-weight: 600; box-shadow: 0 1px 1px rgba(0,0,0,.12); }
  .voice { display: flex; align-items: center; gap: 8px; min-width: 190px; }
  .voice .play { width: 0; height: 0; border-left: 12px solid #54656f; border-top: 8px solid transparent; border-bottom: 8px solid transparent; }
  .voice .wave { flex: 1; height: 18px; background: repeating-linear-gradient(90deg, #8aa29a 0 2px, transparent 2px 5px); mask: linear-gradient(90deg, #000 0 100%); border-radius: 2px; }
  .heard { font-size: 10.5px; color: #667781; margin-top: 4px; font-style: italic; }
  .tap { position: absolute; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; border: 4px solid #b5532f; background: rgba(181,83,47,.18); pointer-events: none; z-index: 10; animation: pulse .7s ease-out; }
  @keyframes pulse { from { transform: scale(.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  .full { pointer-events: none; position: absolute; inset: 0; background: #2b1a12; color: #fff8ef; display: flex; flex-direction: column; justify-content: center; padding: 0 120px; z-index: 20; transition: opacity .4s; }
  .full h1 { font-size: 46px; margin: 0 0 18px; } .full p { font-size: 22px; line-height: 1.5; margin: 0 0 10px; color: #f1dccb; }
  .full .when { align-self: flex-start; margin-bottom: 18px; }
  .hide { opacity: 0; pointer-events: none; }
</style></head><body>
  <div class="cap"><span class="when" id="when"></span><h1 id="title"></h1><div id="text"></div></div>
  <div class="label" id="famlabel">Priya's phone · Sorted app</div>
  <div class="phone" id="fam"><div class="screen"><iframe id="app"></iframe></div></div>
  <div class="label" id="walabel">Rekha's phone (the cook) · WhatsApp</div>
  <div class="phone" id="wa"><div class="screen"><div class="wa"><div class="head"><div class="av">S</div><div><div class="t">Sorted</div><div class="s">business account</div></div></div><div class="msgs" id="msgs"></div></div></div></div>
  <div class="full hide" id="full"></div>
</body></html>`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const waText = (s) => esc(s).replace(/\*([^*\n]+)\*/g, "<b>$1</b>");

const browser = await chromium.launch();
ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(process.env.JOURNEY_SCALE ?? 1), locale: "en-IN", timezoneId: "Asia/Kolkata", recordVideo: { dir: join(OUT, "raw"), size: { width: 1280, height: 720 } } });
const started = Date.now();
const cuts = []; // [from, to] seconds of the recording to leave out (waiting for the 7 PM worker)
await setClock(IST(21, "18:30"));
await ctx.clock.install({ time: IST(21, "18:30") });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
// The stage is served from the app's own address, so the app inside it keeps its sign-in.
await page.route(`${APP}/__stage`, (r) => r.fulfill({ contentType: "text/html", body: STAGE }));
await page.goto(`${APP}/__stage`);
// The stand-in Zepto's product photos live at an address that doesn't exist: draw a plain tile instead.
const TINT = { onion: "#c98aa8", tomato: "#e0624a", potato: "#c9a46a", gobi: "#e9e4cf", paneer: "#f3ead2", peas: "#8bc06a", methi: "#5f9e4f", atta: "#e7cf9c", kabuli: "#d8b27a", rice: "#f2eee4", milk: "#e8f0fa", curd: "#f4f1ea", chips: "#f0c040" };
await ctx.route("https://cdn.example/**", (r) => {
  const id = r.request().url().split("/").pop().replace(/^v-/, "").replace(/\.png$/, "");
  const key = Object.keys(TINT).find((k) => id.includes(k)) ?? "rice";
  const letter = (key[0] ?? "?").toUpperCase();
  r.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="18" fill="#fbf6ee"/><circle cx="48" cy="48" r="30" fill="${TINT[key]}"/><text x="48" y="58" font-family="sans-serif" font-size="28" font-weight="700" text-anchor="middle" fill="#5a3a28">${letter}</text></svg>` });
});
const app = page.frameLocator("#app");
const frame = () => page.frames().find((fr) => fr !== page.mainFrame());
let shots = 0;
// JOURNEY_SCALE=2.6 also saves each phone on its own, sharp enough for a phone-sized reel.
const still = async (name) => {
  const id = String(++shots).padStart(2, "0");
  await page.screenshot({ path: join(OUT, `${id}-${name}.png`) });
  if (Number(process.env.JOURNEY_SCALE ?? 1) > 1) {
    await page.locator("#fam .screen").screenshot({ path: join(OUT, `phone-app-${id}-${name}.png`) });
    await page.locator("#wa .screen").screenshot({ path: join(OUT, `phone-wa-${id}-${name}.png`) });
  }
};
const wait = (ms) => page.waitForTimeout(ms);

async function caption(when, title, lines, rule) {
  await page.evaluate(
    ([w, t, h]) => {
      document.getElementById("when").textContent = w;
      document.getElementById("title").textContent = t;
      document.getElementById("text").innerHTML = h;
    },
    [when, title, lines.map((l) => `<p>${esc(l)}</p>`).join("") + (rule ? `<div class="rule">${esc(rule)}</div>` : "")],
  );
}
async function full(when, title, lines, ms) {
  await page.evaluate(
    ([h]) => {
      const f = document.getElementById("full");
      f.innerHTML = h;
      f.classList.remove("hide");
    },
    [`${when ? `<span class="when">${esc(when)}</span>` : ""}<h1>${esc(title)}</h1>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}`],
  );
  await wait(ms);
  await page.evaluate(() => document.getElementById("full").classList.add("hide"));
  await wait(500);
}
async function go(path) {
  await page.evaluate((u) => (document.getElementById("app").src = u), APP + path);
  await page.waitForTimeout(400);
  await frame()?.waitForLoadState("networkidle").catch(() => {});
  await wait(900);
}
/** Show a tap on the family's phone, then tap. */
async function tap(locator, pause = 700) {
  await locator.scrollIntoViewIfNeeded();
  await wait(250);
  const b = await locator.boundingBox();
  if (b) {
    await page.evaluate(([x, y]) => {
      const d = document.createElement("div");
      d.className = "tap";
      d.style.left = `${x}px`;
      d.style.top = `${y}px`;
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 900);
    }, [b.x + b.width / 2, b.y + b.height / 2]);
  }
  await wait(pause);
  await locator.click();
}
async function scrollApp(y) {
  await frame()?.evaluate((y) => window.scrollTo({ top: y, behavior: "smooth" }), y);
  await wait(900);
}
async function wa(entries) {
  for (const e of entries) chat.push(e);
  const html = chat
    .slice(-8)
    .map((m) => {
      if (m.from === "cook" && m.voice)
        return `<div class="b out"><div class="voice"><div class="play"></div><div class="wave"></div><span style="font-size:11px;color:#667781">0:0${Math.min(9, 3 + Math.round(m.voice.length / 12))}</span></div><div class="heard">🎤 she said: “${esc(m.voice)}”</div></div>`;
      const b = `<div class="b ${m.from === "cook" ? "out" : "in"}">${waText(m.body)}</div>`;
      const btns = [...(m.buttons ?? []), ...(m.list ? [`☰ ${m.list.button}`] : [])];
      return b + (btns.length ? `<div class="btns">${btns.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : "");
    })
    .join("");
  await page.evaluate((h) => (document.getElementById("msgs").innerHTML = h), html);
}
async function cook(text, voice) {
  await wa([{ from: "cook", body: text, voice }]);
  await wait(1400);
  const replies = cookSays(voice ? `🎤 ${voice}` : text);
  await wa(replies.map((r) => ({ from: "sorted", ...r })));
  return replies;
}
const recordedSeconds = () => (Date.now() - started) / 1000;
/** Wait for the every-minute worker in dev:stack to fill the cart; this stretch is cut from the video. */
async function waitForCart(home, count) {
  const from = recordedSeconds();
  for (let i = 0; i < 90; i++) {
    const n = (await db.query("select count(*)::int as n from public.zepto_cart_lines where household_id = $1 and order_id is null and removed_at is null", [home])).rows[0].n;
    if (n >= count) break;
    await wait(2000);
  }
  cuts.push([from, recordedSeconds()]);
}

// ---------- Before the video: setup and Zepto, done quickly off camera ----------

await full("", "Sorted: what a home does after setup", ["Priya runs the Sharma home. Rekha cooks lunch and dinner, comes at 10:30 AM, and is off on Sundays.", "Setup takes two minutes. This is everything after it."], 100);
await page.evaluate(() => document.getElementById("full").classList.remove("hide"));
await go("/");
const f = () => frame();
await app.getByRole("button", { name: "Skip" }).click(); // the opening story
await app.getByText("Set up my home").click();
await app.locator("#home").fill("Sharma ghar");
await app.locator("#name").fill("Priya");
await app.getByRole("button", { name: "Continue" }).click();
for (let i = 0; i < 20; i++) {
  await wait(800);
  const url = f().url();
  if (url === APP + "/") break;
  if (await app.getByRole("button", { name: "Yes, that's right" }).isVisible().catch(() => false)) {
    await app.getByRole("button", { name: "Yes, that's right" }).click();
    continue;
  }
  if (await app.locator("#cname").isVisible().catch(() => false)) {
    await app.locator("#cname").fill("Rekha");
    await app.locator("#cphone").fill("98000 00001");
    await app.locator("#carr").fill("10:30");
    await app.getByRole("button", { name: "Woman", exact: true }).click();
    for (const m of ["Lunch", "Dinner"]) {
      const c = app.getByRole("button", { name: m, exact: true });
      if ((await c.getAttribute("aria-pressed")) !== "true") await c.click();
    }
  }
  const tiles = app.locator(".dish-tile");
  if ((await tiles.count()) > 0 && !(await app.locator(".dish-tile.on").count())) for (let k = 0; k < 4; k++) await tiles.nth(k).click();
  if (url.includes("/setup/link")) {
    await app.locator(".btn.ghost").first().click();
    continue;
  }
  const b = app.locator(".bottom-bar .btn").first();
  if (await b.isVisible().catch(() => false)) {
    await b.click();
    continue;
  }
  await app.getByRole("button", { name: /^Next|Done/ }).first().click();
}
const home = (await db.query("select id from public.households where name = 'Sharma ghar' order by created_at desc limit 1")).rows[0].id;
// Rekha said yes on WhatsApp in the afternoon (her first message), so she is a cook Sorted can
// talk to. Earlier than now, so she isn't "here" this evening.
await setClock(IST(21, "16:00"));
cookSays("hi");
cookSays("Haan ji");
await setClock(IST(21, "18:30"));
// Zepto: the stand-in signs in at once.
await go("/zepto");
await app.getByRole("button", { name: "Connect Zepto" }).click();
await app.getByText("Where should Zepto deliver?").waitFor();
await app.getByRole("button", { name: /Home/ }).first().click();
await wait(1500);
chat.length = 0;
await wa([]);
await go("/");
await page.evaluate(() => document.getElementById("full").classList.add("hide"));
cuts.push([0, recordedSeconds()]);

// ---------- Day 1: Monday evening ----------

await caption(
  "Day 1 · Monday, 6:30 PM",
  "Setup is done. Plan two days.",
  ["Rekha already came today, so nobody can check Tuesday's food with her.", "So on the first day you plan two days: Tuesday, which you check yourself, and Wednesday, which Rekha checks tomorrow."],
  "The rule: always plan the day after tomorrow, so the cook can check it on her visit the day before.",
);
await wait(1500);
const later = app.getByRole("button", { name: "Later" });
if (await later.isVisible().catch(() => false)) await tap(later);
await wait(1200);
await still("day1-home");
await wait(3500);
await tap(app.getByRole("link", { name: /Check tomorrow/ }));
await wait(1200);

await caption("Day 1 · Monday, 6:31 PM", "Tuesday: check the suggestion", ["Sorted picked lunch and dinner for Tuesday, with roughly how much to make for 4.", "Change a dish if you like, or tap Looks good."], "Day 1 of 2");
await still("day1-tuesday");
await wait(4000);
await scrollApp(400);
await wait(1200);
await tap(app.getByRole("button", { name: "Looks good" }));
await wait(1500);

await caption("Day 1 · Monday, 6:32 PM", "Tuesday: what's at home?", ["Rekha has no visit before Tuesday's cooking, so you are the check.", "Tap Have on what's already in the kitchen. The rest goes in the Zepto cart."]);
await still("day1-tuesday-needs");
await wait(3000);
for (const thing of ["Wheat flour", "Onion"]) {
  const row = app.locator(".stack-row", { hasText: thing }).getByRole("button", { name: "Have", exact: true });
  if (await row.count()) await tap(row.first(), 500);
}
await wait(1200);
await still("day1-tuesday-needs-ticked");
await tap(app.getByRole("button", { name: /^Done/ }));
await wait(1800);

await caption("Day 1 · Monday, 6:33 PM", "Wednesday: Rekha will check it", ["Same thing for Wednesday. This time you don't check the kitchen.", "Rekha checks what these dishes need when she comes tomorrow at 10:30 AM, and tells Sorted what's missing."], "Day 2 of 2");
await still("day1-wednesday");
await wait(4500);
await scrollApp(400);
await tap(app.getByRole("button", { name: "Looks good" }));
await wait(2000);
await caption("Day 1 · Monday, 6:34 PM", "Both days are planned", ["Tuesday's things are waiting for the Zepto cart.", "Wednesday waits for Rekha's check tomorrow morning."]);
await go("/");
await still("day1-home-done");
await wait(2500);
await scrollApp(500);
await wait(2500);

// 7 PM: the cart fills by itself.
await caption("Day 1 · Monday, 7:00 PM", "7 PM: the Zepto cart fills itself", ["Sorted puts what Tuesday needs in Priya's Zepto cart, in the packs the home usually buys.", "Nothing is ordered until someone taps Pay."]);
await setClock(IST(21, "19:00"));
await waitForCart(home, 1);
await go("/");
await wait(2500);
await still("day1-7pm-home");
await go("/groceries");
await wait(1500);
const cartTab = app.getByRole("link", { name: /cart/i }).or(app.getByRole("button", { name: /cart/i })).first();
if (await cartTab.isVisible().catch(() => false)) await tap(cartTab);
await wait(2500);
await still("day1-7pm-cart");
await wait(3000);

await setClock(IST(21, "19:05"));
await caption("Day 1 · Monday, 7:05 PM", "Priya checks the bill and pays", ["Sorted reads the real Zepto bill first and names anything in the cart it didn't add.", "Pay needs a held thumb, never a quick tap. Zepto brings it in minutes."], "Sorted never orders by itself. A person always pays.");
await go("/zepto");
await tap(app.getByRole("button", { name: "See Zepto's bill" }));
await app.getByText("Hold to pay").first().waitFor({ timeout: 15000 }).catch(async (e) => {
  await page.screenshot({ path: join(OUT, "failed.png") });
  throw e;
});
await wait(2000);
const chips = app.getByRole("button", { name: "Remove Chips" });
if (await chips.isVisible().catch(() => false)) {
  await tap(chips);
  await wait(2000);
}
await still("day1-bill");
const hold = app.getByRole("button", { name: /Hold to pay/ });
await hold.scrollIntoViewIfNeeded();
const hb = await hold.boundingBox();
await page.evaluate(([x, y]) => {
  const d = document.createElement("div");
  d.className = "tap";
  d.style.left = `${x}px`;
  d.style.top = `${y}px`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2200);
}, [hb.x + hb.width / 2, hb.y + hb.height / 2]);
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await wait(1700);
await page.mouse.up();
await app.getByText("Waiting for your payment").first().waitFor({ timeout: 15000 });
await wait(2500);
await fetch("http://localhost:54321/fake-zepto/paid", { method: "POST" }); // Priya pays in her UPI app
await app.getByText("Ticked off your list").first().waitFor({ timeout: 20000 }).catch(() => {});
await wait(3000);
await still("day1-paid");

// ---------- Day 2: Tuesday ----------

await full("Day 2 · Tuesday", "The next morning", ["Rekha arrives at 10:30 AM. Tuesday's groceries came last night.", "Now she checks Wednesday's food, in her own words."], 3500);
await setClock(IST(22, "10:31"));
await go("/");
await caption("Day 2 · Tuesday, 10:31 AM", "Rekha types the home's name", ["On WhatsApp she sends “Sharma”. Sorted replies with today's food and how much, then asks if Wednesday's things are at home.", "Sorted never messages her first."]);
await wait(1500);
await cook("Sharma");
await wait(6500);
await still("day2-cook-sharma");

// What Wednesday's food needs, to say in her words.
const wed = (await db.query(
  `select distinct i.id, i.name, i.names from public.meals m join public.meal_dishes d on d.meal_id = m.id
     join public.recipes r on r.dish_id = d.dish_id and r.author_kind = 'sorted'
     join public.recipe_ingredients ri on ri.recipe_id = r.id and ri.role = 'main' join public.items i on i.id = ri.item_id
   where m.household_id = $1 and m.date = '2026-12-23'`,
  [home],
)).rows;
// Her words for things: the first that Tuesday's shopping didn't already bring.
const SAY = { cauliflower: "gobi", kabuli_chana: "kabuli chana", rice: "chawal", paneer: "paneer", tomato: "tamatar", potato: "aloo", onion: "pyaz" };
const picks = Object.keys(SAY).filter((id) => wed.some((i) => i.id === id)).slice(0, 2);
const words = picks.length === 2 ? `${SAY[picks[0]]} khatam ho gaya hai, aur ${SAY[picks[1]]} bhi nahi hai` : "gobi khatam ho gaya hai, aur tamatar bhi nahi hai";
console.log("cook says:", words);

await caption("Day 2 · Tuesday, 10:33 AM", "She answers with a voice note", ["No typing, no phone call. Rekha just says what's missing for Wednesday.", "Sorted understands her Hinglish and notes it for Wednesday."]);
await cook("", words);
await wait(6000);
await still("day2-cook-voice");
const last = chat.at(-1);
if (last?.buttons?.length && /sahi|theek|thik|haan/i.test(last.buttons.join(" ")) && /sahi hai\?|theek hai\?/i.test(last.body)) {
  await cook(last.buttons[0]);
  await wait(3000);
}

await setClock(IST(22, "10:40"));
await caption("Day 2 · Tuesday, 10:40 AM", "Priya gets it in the app", ["What Rekha asked for waits behind the round button on Today, with a count.", "One tap to approve. Nothing goes in the cart without a yes from home."]);
await go("/");
await wait(3000);
await still("day2-family-asks");
const approveAll = app.getByRole("button", { name: /Approve all/ });
if (await approveAll.isVisible().catch(() => false)) await tap(approveAll);
else await tap(app.getByRole("button", { name: "Approve" }).first());
await wait(2500);
await still("day2-approved");

await caption("Day 2 · Tuesday, 7:00 PM", "7 PM: into the Zepto cart", ["What Priya approved goes into the Zepto cart by itself.", "Approved after 7 PM? It still goes in, within a minute."]);
await setClock(IST(22, "19:00"));
const before = (await db.query("select count(*)::int as n from public.zepto_cart_lines where household_id = $1 and order_id is null and removed_at is null", [home])).rows[0].n;
await waitForCart(home, before + 1);
await go("/groceries");
await wait(1500);
const cartTab2 = app.getByRole("link", { name: /cart/i }).or(app.getByRole("button", { name: /cart/i })).first();
if (await cartTab2.isVisible().catch(() => false)) await tap(cartTab2);
await wait(3000);
await still("day2-7pm-cart");
await wait(2500);

await setClock(IST(22, "19:10"));
await caption("Day 2 · Tuesday, 7:10 PM", "From now on: one day at a time", ["Tuesday and Wednesday are planned, so today you only check Thursday, the day after tomorrow.", "Rekha checks Thursday's things on Wednesday, and the loop repeats."], "Every day: check the day after tomorrow, before the cook's next visit.");
await go("/");
await wait(3500);
await still("day2-home-thursday");
await tap(app.getByRole("link", { name: /Check Thursday/ }).first());
await wait(2500);
await scrollApp(400);
await tap(app.getByRole("button", { name: "Looks good" }));
await wait(2500);
await still("day2-thursday-set");

await full("", "That's the whole loop", ["Day 1: plan tomorrow and the day after.", "Every day after: plan only the day after tomorrow.", "Rekha checks on her visit and says what's missing, by voice if she likes. You approve. 7 PM: it's in your Zepto cart. You tap Pay."], 7000);

const video = page.video();
await ctx.close();
await browser.close();
await db.end();
writeFileSync(TIME_FILE, "+0\n");

// ---------- The video: cut the waits, make an mp4 ----------
const raw = await video.path();
const total = recordedSeconds();
const keep = [];
let at = 0;
for (const [a, b] of cuts.sort((x, y) => x[0] - y[0])) {
  if (a > at + 0.2) keep.push([at, a]);
  at = Math.max(at, b);
}
keep.push([at, total + 5]);
const filter = keep.map(([a, b], i) => `[0:v]trim=start=${a.toFixed(2)}:end=${b.toFixed(2)},setpts=PTS-STARTPTS[v${i}]`).join(";") + `;${keep.map((_, i) => `[v${i}]`).join("")}concat=n=${keep.length}:v=1:a=0[out]`;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-filter_complex", filter, "-map", "[out]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-preset", "veryfast", "-movflags", "+faststart", join(OUT, "journey.mp4")]);
for (const f of readdirSync(join(OUT, "raw"))) renameSync(join(OUT, "raw", f), join(OUT, `raw-${f}`));
console.log("video:", join(OUT, "journey.mp4"), "kept", keep.map(([a, b]) => `${a.toFixed(0)}-${b.toFixed(0)}s`).join(", "));
