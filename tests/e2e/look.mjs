// Looks at the screen that is open the way a person would, and lists what looks wrong:
//   - two texts, or a button and a picture, on top of each other
//   - a text or button that is cut off, or outside the screen
//   - a button that something else covers, so a tap doesn't reach it
//   - a coloured box with empty room left under what is in it
//   - a bar with see-through parts, so the page shows through its words
//   - things side by side whose prices or buttons don't stand level
// It works for any screen: nothing here knows what is on it. `data-look-ok` on an element says that
// covering what is under it is meant. Lines of news (.toast) come and go, so they may cover things too.
const inPage = () => {
  const found = new Set();
  const W = document.documentElement.clientWidth;
  const H = window.innerHeight;
  const say = (e) => `"${(e.innerText || e.getAttribute?.("aria-label") || e.placeholder || e.className?.baseVal || e.className || e.tagName).toString().replace(/\s+/g, " ").trim().slice(0, 40)}"`;
  const css = (e) => getComputedStyle(e);
  const up = function* (e) {
    for (; e && e !== document.documentElement; e = e.parentElement) yield e;
  };
  const shown = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const layer = (e) => [...up(e)].find((x) => ["fixed", "sticky"].includes(css(x).position)) ?? null;
  const top = document.querySelector(".sheet") ?? document.querySelector("[role=dialog]") ?? [...document.querySelectorAll(".g-over")].at(-1) ?? document.body;
  /** What is left of a box after every scrolling or clipping parent, and the parents that cut it. */
  const cutBy = (e, r) => {
    const box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    let scrolls = false;
    for (const p of up(e)) {
      const s = css(p);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const b = p.getBoundingClientRect();
      if (/auto|scroll/.test(s.overflowX + s.overflowY)) scrolls = true;
      box.left = Math.max(box.left, b.left);
      box.right = Math.min(box.right, b.right);
      box.top = Math.max(box.top, b.top);
      box.bottom = Math.min(box.bottom, b.bottom);
    }
    return { ...box, scrolls, gone: box.right - box.left < 2 || box.bottom - box.top < 2 };
  };
  const over = (a, b) => ({ x: Math.min(a.right, b.right) - Math.max(a.left, b.left), y: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) });

  // Every line of text, as it is on the screen.
  const texts = [];
  const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let t; (t = walk.nextNode()); ) {
    const e = t.parentElement;
    if (!t.data.trim() || !shown(e) || e.closest("svg, [aria-hidden=true], option, script, style")) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const size = parseFloat(css(e).fontSize);
    for (const r of range.getClientRects()) {
      if (r.width < 2) continue;
      const seen = cutBy(e, r);
      const hide = [...up(e)].find((p) => css(p).textOverflow === "ellipsis" || css(p).webkitLineClamp !== "none");
      const shows = seen.bottom - Math.max(r.top, seen.top);
      if (hide && css(hide).webkitLineClamp !== "none" && !seen.scrolls && shows > (r.height - size) / 2 + 2 && r.bottom - seen.bottom > size * 0.4) found.add(`a sliver of a hidden line shows under ${say(e)}`);
      const inButton = e.closest("button, .btn, .tray-btn, .strip-pill");
      if (!seen.scrolls && !hide && (seen.gone || r.right - seen.right > 2 || seen.left - r.left > 2 || r.bottom - seen.bottom > size * 0.3 || seen.top - r.top > size * 0.3)) found.add(`${say(e)} is cut off`);
      if (hide && inButton?.matches(".btn, .tray-btn, .strip-pill, .chip") && hide.scrollWidth > hide.clientWidth + 1) found.add(`the button ${say(e)} ends in dots`);
      if (!seen.scrolls && (r.left < -1 || r.right > W + 1) && !hide) found.add(`${say(e)} runs off the side of the screen`);
      if (seen.gone) continue;
      // The letters fill about two thirds of their line.
      const slack = Math.max(0, r.height - size * 0.8) / 2;
      texts.push({ e, node: t, layer: layer(e), left: seen.left, right: seen.right, top: Math.max(seen.top, r.top + slack), bottom: Math.min(seen.bottom, r.bottom - slack) });
    }
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const [a, b] = [texts[i], texts[j]];
      if (a.node === b.node || a.layer !== b.layer) continue;
      const o = over(a, b);
      if (o.x > 3 && o.y > 3) found.add(`${say(a.e)} and ${say(b.e)} are on top of each other`);
    }

  // Words and buttons against the big pictures (the plate): a round picture is round.
  const words = [...texts, ...[...top.querySelectorAll("button, a, input")].filter((e) => shown(e) && e.innerText?.trim()).map((e) => ({ e, layer: layer(e), ...cutBy(e, e.getBoundingClientRect()) }))];
  for (const pic of top.querySelectorAll("svg, img, video")) {
    const r = pic.getBoundingClientRect();
    const seen = cutBy(pic.parentElement, r);
    if (Math.min(r.width, r.height) < 90 || !shown(pic) || seen.gone) continue;
    const round = pic.matches(".thali, .plate, .ing-img, .plates-img");
    const [cx, cy, rad] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2, r.width * 0.45];
    for (const w of words) {
      if (w.layer !== layer(pic) || w.e.contains(pic) || w.e.closest("[data-look-ok]")) continue;
      const o = over(w, seen);
      if (o.x <= 2 || o.y <= 2) continue;
      if (round) {
        const [nx, ny] = [Math.max(w.left, Math.min(cx, w.right)), Math.max(w.top, Math.min(cy, w.bottom))];
        if (Math.hypot(nx - cx, ny - cy) > rad - 2) continue;
      }
      found.add(`${say(w.e)} covers the picture`);
    }
  }

  // Bars that stay in place: solid behind their words.
  const solid = (s) => s.opacity === "1" && /^rgb\(|^rgba\(.*, 1\)$|^color\((?!.*\/)/.test(s.backgroundColor);
  // A bar whose top fades into the page: solid from the bottom up to the first stop of its fade.
  const inSolidPart = (t) => {
    const stop = css(t.layer).backgroundImage.match(/^linear-gradient\(to top, rgb\([^)]*\) ([\d.]+)%/);
    const r = t.layer.getBoundingClientRect();
    return stop && t.top >= r.bottom - (r.height * Number(stop[1])) / 100;
  };
  for (const t of texts) {
    if (!t.layer || t.layer.matches(".sheet-back, .sheet") || inSolidPart(t)) continue;
    const under = texts.find((u) => u.layer !== t.layer && !u.layer && over(t, u).x > 2 && over(t, u).y > 2);
    if (!under) continue;
    let ok = false;
    for (const p of up(t.e)) {
      if (css(p).opacity !== "1") break;
      if (solid(css(p))) { ok = true; break; }
      if (p === t.layer) break;
    }
    if (!ok) found.add(`${say(under.e)} shows through behind ${say(t.e)}`);
  }

  // A coloured box ends where its content ends: no room kept for something that isn't there.
  for (const box of top.querySelectorAll(".tray, .card")) {
    if (!shown(box)) continue;
    const b = box.getBoundingClientRect();
    const low = Math.max(...[...box.querySelectorAll("*")].filter((e) => shown(e) && (e.matches("svg, img, video, input") || (e.matches("button, a") && css(e).backgroundColor !== "rgba(0, 0, 0, 0)") || [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))).map((e) => e.getBoundingClientRect().bottom));
    if (Number.isFinite(low) && b.bottom - low > 32) found.add(`${Math.round(b.bottom - low)} pixels of empty space at the bottom of the box ${say(box)}`);
  }

  // Cards side by side: the same line of each (its price, its count, its button) stands level.
  const STATE = ["on", "two", "still", "warn", "ok", "mu", "me"];
  const kind = (e) => [...e.classList].filter((k) => !STATE.includes(k)).join(".");
  for (const grid of top.querySelectorAll("*")) {
    if (css(grid).display !== "grid" || css(grid).gridTemplateColumns.split(" ").length < 2 || !shown(grid)) continue;
    const cells = [...grid.children].filter((c) => shown(c) && c.children.length > 1).map((c) => ({ c, r: c.getBoundingClientRect() }));
    for (const { c, r } of cells) {
      const next = cells.find((x) => x.r.left > r.right - 2 && Math.abs(x.r.top - r.top) < 2);
      const seen = new Set();
      for (const e of next ? c.querySelectorAll("b, small, button, a, [role=group], .g-price, .g-pack, .st") : []) {
        const key = `${e.tagName}.${kind(e)}`;
        if (seen.has(key) || !shown(e) || e.closest("[data-look-ok]")) continue;
        seen.add(key);
        const other = [...next.c.querySelectorAll(e.tagName)].find((x) => shown(x) && kind(x) === kind(e));
        const off = other ? Math.abs(other.getBoundingClientRect().top - e.getBoundingClientRect().top) : 0;
        if (off > 3) found.add(`${say(e)} and ${say(other)} are side by side but ${Math.round(off)} pixels out of line`);
      }
    }
  }

  // Every button, link and box: scrolled into view, a tap on it must reach it.
  const taps = [...top.querySelectorAll("button, a[href], input, select, textarea, [role=button]")].filter((e) => shown(e) && !e.disabled && css(e).pointerEvents !== "none");
  const dockWas = document.body.style.getPropertyValue("--dock-away");
  for (const e of taps) {
    let r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (!e.closest(".dock, .bottom-bar")) e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    document.body.style.setProperty("--dock-away", "0"); // the bar as it is once it is back
    r = e.getBoundingClientRect();
    const own = e.closest("label") ?? (e.id ? document.querySelector(`label[for="${e.id}"]`) : null) ?? e;
    const spots = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.25], [0.5, 0.75]].map(([x, y]) => [r.left + r.width * x, r.top + r.height * y]);
    const missed = spots.map(([x, y]) => (x < 0 || y < 0 || x > W || y > H ? document.body : document.elementFromPoint(x, y))).filter((hit) => !hit || !(hit.closest("[data-look-ok], .toast") || own.contains(hit) || e.contains(hit) || hit.contains(e) && hit.closest("label, a, button")));
    if (missed.length >= 2) found.add(`${say(e)} can't be tapped properly: ${missed[0] && missed[0] !== document.body ? say(missed[0]) : "the edge of the screen"} is in the way`);
    else if (own === e && Math.max(r.width, r.height) < 24) found.add(`${say(e)} is only ${Math.round(r.width)} by ${Math.round(r.height)}: too small for a thumb`);
  }
  if (dockWas) document.body.style.setProperty("--dock-away", dockWas);
  else document.body.style.removeProperty("--dock-away");
  if (document.documentElement.scrollWidth > window.innerWidth + 1) found.add("wider than the screen, it scrolls sideways");
  return [...found];
};

/** What looks wrong on the screen that is open now, in words. Empty when it is fine. */
export async function look(page) {
  await page.evaluate(() => document.fonts.ready);
  // What flies in has landed: only the gentle floating, which never ends, is still moving.
  await page
    .waitForFunction(() => !document.querySelector(".fly-stage") && document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity), null, { timeout: 6000 })
    .catch(() => {});
  const y = await page.evaluate(() => window.scrollY);
  const wrong = await page.evaluate(inPage);
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await page.waitForTimeout(60);
  return wrong;
}
