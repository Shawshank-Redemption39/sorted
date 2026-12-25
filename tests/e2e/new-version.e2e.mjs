// A new version is published while Sorted is open on a phone: the open app must change to it by itself,
// but never while something is open over the page or on a page where something could be lost.
// Serves its own copy of the built app, so it can publish to it.
// Needs: pnpm dev:stack and the built app in build/e2e-app (all.sh makes it; see README.md).
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";
import { homeName, laterToAll, setUpHome, sheet, walk } from "./lib.mjs";

const DIR = "build/e2e-new-version";
rmSync(DIR, { recursive: true, force: true });
cpSync(process.env.APP_DIR ?? "build/e2e-app", DIR, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer((q, r) => {
  let path = new URL(q.url, "http://x").pathname;
  if (path === "/" || !extname(path)) path = "/index.html";
  try {
    const body = readFileSync(DIR + path);
    r.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch {
    r.writeHead(404).end();
  }
});
await new Promise((up) => server.listen(5190, "localhost", up));
const HERE = "http://localhost:5190";
/** The next version: the same app with a mark in its page, and a new number for it in the list of files to fetch. */
function publish(v) {
  const page = readFileSync(`${DIR}/index.html`, "utf8").replace(/<html[^>]*>/, `<html lang="en" data-v="${v}">`);
  writeFileSync(`${DIR}/index.html`, page);
  const sw = readFileSync(`${DIR}/sw.js`, "utf8");
  const next = sw.replace(/(url:"index\.html",revision:")[^"]*|(revision:")[^"]*(",url:"index\.html")/, (_, a, b, c) => (a ? `${a}v${v}` : `${b}v${v}${c}`));
  if (next === sw) throw new Error("index.html is not in the list of files the phone keeps");
  writeFileSync(`${DIR}/sw.js`, next);
}

const w = await walk("new-version");
const { ok, sees } = w;
const phone = await w.phone();
await setUpHome(phone, { home: homeName("Fresh") });
await laterToAll(phone);
// The same person, on this script's copy of the app.
const mine = await phone.evaluate(() => Object.entries(localStorage));
await phone.addInitScript((all) => all.forEach(([k, v]) => localStorage.getItem(k) ?? localStorage.setItem(k, v)), mine);
await phone.goto(HERE);
await phone.locator(".next-meal").waitFor();
await phone.evaluate(() => navigator.serviceWorker.ready);
await phone.waitForFunction(() => navigator.serviceWorker.controller);
const version = () => phone.evaluate(() => document.documentElement.dataset.v ?? "1");
const becomes = (v) => phone.waitForFunction((x) => document.documentElement.dataset.v === x, v, { timeout: 20_000 }).then(() => true, () => false);
/** Away from Sorted for a few minutes, and back. */
const comeBack = async () => {
  await phone.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 5 * 60_000;
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

ok((await version()) === "1", "the phone has the first version");
publish(2);
await comeBack();
ok(await becomes("2"), "coming back to an open app brings the new version, with nothing to tap");
await sees(phone.locator(".next-meal"), "and Meals is there");

await phone.goto(`${HERE}/house`);
await phone.getByRole("button", { name: "All payments" }).first().click();
await sheet(phone).waitFor();
publish(3);
await comeBack();
await phone.waitForTimeout(6000);
ok((await version()) === "2" && (await sheet(phone).isVisible()), "with something open over the page, nothing changes under the person");
await phone.keyboard.press("Escape");
ok(await becomes("3"), "once it is closed, the new version comes");

await phone.goto(`${HERE}/settings`);
publish(4);
await comeBack();
await phone.waitForTimeout(6000);
ok((await version()) === "3", "a page where things are typed is left alone");
await phone.locator(".back, [aria-label='Back']").first().click();
ok(await becomes("4"), "and back on a main page the new version comes");
server.close();
await w.done();
