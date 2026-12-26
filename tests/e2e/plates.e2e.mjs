// The big plate on Meals is never more than a quarter blank: every dish in the catalog by itself, with roti,
// with rice, and in fuller meals. The food is drawn without the plate and its pixels are counted, in the part of
// the plate that shows on the card. Needs: the web app and pnpm dev:stack (see README.md).
import { thaliSvg } from "../../apps/web/src/components/plateArt.ts";
import { APP, walk } from "./lib.mjs";
const w = await walk("plates");
const page = await w.phone();
const dishes = (await w.db.query("select name from public.dishes order by name")).rows.map((r) => r.name);
await page.goto(APP);
await page.locator("#pl-st").waitFor({ state: "attached" });
const meals = [
  ...dishes.map((d) => [d]),
  ...dishes.map((d) => [d, "Roti"]),
  ...dishes.map((d) => [d, "Steamed rice"]),
  ...dishes.map((d, i) => [d, dishes[(i * 7 + 3) % dishes.length]]),
  ...dishes.map((d, i) => [d, dishes[(i * 11 + 5) % dishes.length], "Roti"]),
  ...dishes.map((d, i) => [d, dishes[(i * 5 + 2) % dishes.length], dishes[(i * 13 + 7) % dishes.length], "Roti", "Steamed rice"]),
];
const found = await page.evaluate(async (meals) => {
  const defs = document.querySelector("#pl-st").closest("defs").outerHTML;
  const S = 100;
  const c = Object.assign(document.createElement("canvas"), { width: S, height: S }).getContext("2d", { willReadFrequently: true });
  const known = new Map();
  const out = [];
  for (const { names, svg } of meals) {
    if (!known.has(svg)) {
      const img = new Image();
      img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 300 300">${defs}${svg}</svg>`)}`;
      await img.decode();
      c.clearRect(0, 0, S, S);
      c.drawImage(img, 0, 0);
      const px = c.getImageData(0, 0, S, S).data;
      let plate = 0, blank = 0;
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const X = (x + 0.5) * 3, Y = (y + 0.5) * 3;
          if ((X - 150) ** 2 + (Y - 150) ** 2 > 121 ** 2 || X > 254) continue;
          plate++;
          if (px[(y * S + x) * 4 + 3] < 160) blank++; // a shadow is not food
        }
      known.set(svg, blank / plate);
    }
    out.push({ meal: names.join(" + "), blank: Math.round(known.get(svg) * 100) });
  }
  return out;
}, meals.map((names) => ({ names, svg: thaliSvg(names, true) })));
found.sort((a, b) => b.blank - a.blank);
console.log(`${found.length} meals. The blankest: ${found.slice(0, 6).map((x) => `${x.meal} ${x.blank}%`).join("; ")}`);
for (const n of [1, 2, 3, 5]) console.log(`${n} dishes: ${found.filter((x) => x.meal.split(" + ").length === n).slice(0, 5).map((x) => `${x.meal} ${x.blank}%`).join("; ")}`);
w.ok(found.length > 300, "every dish was looked at");
w.ok(found[0].blank <= 25, `no plate is more than a quarter blank (the most is ${found[0].blank}%)`);
await w.done();
