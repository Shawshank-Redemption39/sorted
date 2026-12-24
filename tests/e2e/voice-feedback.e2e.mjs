// A voice note about the app: hold a blank part of the screen, record (Chrome's pretend microphone
// beeps), listen back, record again, send. Then a phone that refuses the microphone, and typing.
// Needs: pnpm db:local, pnpm dev:stack, the web app on :5173. Pictures go to build/e2e-shots/voice/.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const APP = process.env.APP_URL ?? "http://localhost:5173";
const OUT = "build/e2e-shots/voice";
mkdirSync(OUT, { recursive: true });
const db = new pg.Client({ host: "localhost", port: Number(process.env.SORTED_PG_PORT ?? 54329), user: "postgres", database: "sorted_dev" });
await db.connect();
const problems = [];
const check = (ok, what) => (console.log(`${ok ? "ok" : "XX"}  ${what}`), ok || problems.push(what));

async function open(args) {
  const browser = await chromium.launch({ args });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-IN", timezoneId: "Asia/Kolkata" })).newPage();
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  const name = `Voice ghar ${Date.now()}`;
  await page.goto(`${APP}/create`);
  await page.fill("#home", name);
  await page.fill("#name", "Veer");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/setup\/1/);
  const home = (await db.query("update public.households set setup_step = 3 where name = $1 returning id", [name])).rows[0].id;
  await page.goto(`${APP}/week`);
  await page.waitForTimeout(1500);
  await page.mouse.move(6, 300);
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();
  await page.getByRole("heading", { name: "Tell us what you think" }).waitFor();
  return { browser, page, home, shot: (n) => page.screenshot({ path: `${OUT}/${n}.png` }) };
}

{
  const { browser, page, home, shot } = await open(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]);
  const mic = page.getByRole("button", { name: "Record a voice note", exact: true });
  const stop = page.getByRole("button", { name: "Stop recording" });
  await page.waitForTimeout(300);
  await shot("1-tap-to-speak");
  await mic.click();
  await page.waitForTimeout(4000);
  await shot("2-recording");
  await stop.click();
  const send = page.getByRole("button", { name: "Send voice note" });
  await send.waitFor();
  await shot("3-listen-and-send");
  await page.getByRole("button", { name: "Listen to it" }).click();
  await page.getByRole("button", { name: "Pause" }).waitFor();
  await page.getByRole("button", { name: "Listen to it" }).waitFor();
  check(true, "it plays back to the end");

  await page.getByRole("button", { name: "Record again" }).click();
  await stop.waitFor();
  await page.waitForTimeout(2500);
  // A stray tap outside while recording: the microphone stops and the note is still there.
  await page.mouse.click(200, 60);
  await page.waitForTimeout(700);
  await page.goto(`${APP}/week#`).catch(() => {});
  await page.evaluate(() => window.dispatchEvent(new Event("sorted-feedback")));
  await send.waitFor();
  check(true, "a tap outside keeps the note");
  await send.click();
  await page.getByText("Thanks. Your feedback was sent.").waitFor();
  await page.waitForTimeout(300);
  await shot("4-sent");
  const saved = (await db.query("select f.screen, f.voice_seconds s, v.wav from public.app_feedback f join private.app_feedback_voice v on v.feedback_id = f.id where f.household_id = $1", [home])).rows;
  check(saved.length === 1 && saved[0].screen === "/week" && saved[0].s >= 2 && saved[0].s <= 4, `one note saved, ${saved[0]?.s} seconds, from ${saved[0]?.screen}`);
  const w = saved[0].wav;
  const loudest = Math.max(...new Int16Array(w.buffer.slice(w.byteOffset + 44, w.byteOffset + w.length)).map(Math.abs));
  check(loudest > 1000, `the beeps are in the recording (loudest ${loudest} of 32767)`);
  // Cancel throws the note away, also when the microphone is still on.
  const again = () => page.evaluate(() => window.dispatchEvent(new Event("sorted-feedback")));
  await again();
  await mic.click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(800);
  await again();
  check(await mic.isVisible(), "cancel while recording leaves nothing behind");
  await mic.click();
  await stop.click();
  await page.getByText("That was too short.").waitFor();
  check(true, "a tap and a tap again says it was too short");
  await browser.close();
}
{
  const { browser, page, home, shot } = await open([]);
  await page.getByRole("button", { name: "Record a voice note", exact: true }).click();
  await page.locator(".error").waitFor();
  await shot("5-no-microphone");
  console.log("    ", await page.locator(".error").innerText());
  await page.getByRole("button", { name: "Type instead" }).click();
  await page.fill("#fb", "The week is easy to read");
  await shot("6-typing");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await page.getByText("Thanks. Your feedback was sent.").waitFor();
  const saved = (await db.query("select message, voice_seconds from public.app_feedback where household_id = $1", [home])).rows;
  check(saved.length === 1 && saved[0].message === "The week is easy to read" && saved[0].voice_seconds === null, "typing still works when the microphone is refused");
  await browser.close();
}
await db.end();
if (problems.length) {
  console.error("\nProblems:\n" + problems.join("\n"));
  process.exit(1);
}
console.log("\nAll good");
