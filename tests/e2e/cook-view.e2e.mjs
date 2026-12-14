// The cook web view: open the WhatsApp login link, see today's menu and a recipe, update stock.
// Needs `pnpm dev:stack`, the web app on :5173, and a token from public.bot_issue_login (see tests/e2e/README.md).
import { mkdirSync } from "node:fs";
mkdirSync("build/e2e-shots", { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const token = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message)); p.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
try {
  await p.goto(`http://localhost:5173/cook?t=${encodeURIComponent(token)}`);
  await p.getByText("Aaj ka menu").waitFor();
  await p.getByText("Ghar ka saamaan").waitFor();
  await p.waitForTimeout(800);
  await p.screenshot({ path: "build/e2e-shots/c1-cook.png", fullPage: true });
  await p.locator(".choice").first().click();
  await p.getByText("Recipe video dekhiye").waitFor();
  await p.waitForTimeout(500);
  await p.screenshot({ path: "build/e2e-shots/c2-recipe.png" });
  await p.keyboard.press("Escape");
  await p.locator(".list-row", { hasText: "Wheat flour" }).click();
  await p.locator(".sheet").getByRole("button", { name: "Khatam", exact: true }).click();
  await p.screenshot({ path: "build/e2e-shots/c3-item.png" });
  await p.getByRole("button", { name: /ko batayein/ }).click();
  await p.locator(".toast").waitFor();
  await p.locator(".list-row", { hasText: "Wheat flour" }).locator(".pill.out").waitFor();
  console.log("PASS");
  // reload: still signed in without token
  await p.goto("http://localhost:5173/cook");
  await p.getByText("Aaj ka menu").waitFor();
  console.log("PASS reload");
} catch (e) { console.log("FAIL", e.message); await p.screenshot({ path: "build/e2e-shots/c-fail.png" }); }
console.log("errors:", errors.join("\n") || "none");
await browser.close();
