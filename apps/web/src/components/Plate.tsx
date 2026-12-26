// The food, drawn from above on steel: a katori of each dish, roti and rice as themselves, and the
// big thali on Meals (the drawings of the approved Meals, Groceries and House wireframe). The look
// comes from the dish's name, so dal looks like dal and palak paneer is green with white cubes. What
// is on the plate fills it: a dish by itself is served large, and more dishes share the room.
// It is decoration only; the dish's name is always beside it.
//
// The colours that are shared (steel, shading) are defined once per page by <PlateDefs/>, and each
// drawing is made once and kept, so a week of meals costs nothing to draw again.
import { memo } from "react";

type Spot = [x: number, y: number, turn: number, chance: number];
type Bit = (s: Spot) => string;
type Bits = [bit: Bit, count: number, reach: number][];
interface Look {
  gravy: string;
  bits: Bits;
}

const n1 = (v: number) => v.toFixed(1);
/** The same dish always gets the same scatter. */
const chance = (seed: number) => () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
function spread(count: number, reach: number, seed: number, c = 50): Spot[] {
  const q = chance(seed);
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2.39996 + seed;
    const d = reach * Math.sqrt((i + 0.5) / count) * (0.92 + q() * 0.12);
    return [c + Math.cos(a) * d, c + Math.sin(a) * d, q() * 360, q()];
  });
}

const cube = (c: string, d: string, s = 7): Bit => ([x, y, r]) =>
  `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(r)})"><rect x="${1 - s}" y="${2 - s}" width="${2 * s}" height="${2 * s - 2}" rx="3" fill="#2a0f00" opacity=".22"/><rect x="${-s}" y="${-s}" width="${2 * s}" height="${2 * s - 2}" rx="3" fill="${d}"/><rect x="${-s}" y="${-s}" width="${2 * s - 2}" height="${2 * s - 5}" rx="2.5" fill="${c}"/></g>`;
const ball = (c: string, d: string, s = 3.6): Bit => ([x, y]) =>
  `<circle cx="${n1(x + 0.7)}" cy="${n1(y + 1)}" r="${s}" fill="#2a0f00" opacity=".25"/><circle cx="${n1(x)}" cy="${n1(y)}" r="${s}" fill="${d}"/><circle cx="${n1(x - s * 0.22)}" cy="${n1(y - s * 0.25)}" r="${n1(s * 0.66)}" fill="${c}"/>`;
const bean = (c: string, d: string): Bit => ([x, y, r]) =>
  `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(r)})"><ellipse cx=".6" cy="1.2" rx="5.6" ry="3.6" fill="#2a0f00" opacity=".25"/><ellipse rx="5.6" ry="3.6" fill="${d}"/><ellipse cx="-.8" cy="-.8" rx="3.6" ry="1.7" fill="${c}"/></g>`;
const leaf = (c: string): Bit => ([x, y, r]) => `<path transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(r)})" d="M-4 0q4-4 8 0-4 4-8 0" fill="${c}"/>`;
const blob = (c: string, d: string): Bit => ([x, y, r]) =>
  `<ellipse transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(r)})" rx="8" ry="5" fill="${d}"/><ellipse transform="translate(${n1(x - 1)} ${n1(y - 1)}) rotate(${n1(r)})" rx="6" ry="3" fill="${c}"/>`;

const potato = cube("#f0c766", "#cf9a35");
const paneer = cube("#fffaf0", "#e6d3b2");
const pea = ball("#7dbb4b", "#4b8a2c");
const gobi = ball("#fbf0cf", "#e2cf97", 6.2);
const dhania = leaf("#3f7d3a");
const greens = blob("#5d9440", "#38692a");
const chilli = leaf("#a8301c");
const tomato = cube("#dd5a3a", "#a93318", 5);

/** First match wins, so the more exact names come first. */
const LOOKS: [RegExp, Look][] = [
  [/raita|kachumber/, { gravy: "#f6f0e2", bits: [[ball("#dfe9bd", "#a9c077", 3.4), 9, 28], [dhania, 8, 28], [chilli, 2, 16]] }],
  [/curd rice/, { gravy: "#f8f3e8", bits: [[ball("#ffffff", "#e3dac6", 2.2), 40, 34], [chilli, 3, 18], [dhania, 7, 26]] }],
  [/kheer|payasam|basundi/, { gravy: "#f3e3c2", bits: [[ball("#fffaf0", "#e2cfa6", 2.2), 28, 32], [leaf("#b9793a"), 6, 24], [leaf("#8aa84f"), 5, 20]] }],
  [/^(plain )?(dahi|curd)$/, { gravy: "#fbf7ee", bits: [[ball("#ffffff", "#ebe3d3", 5), 5, 20]] }],
  [/chutney/, { gravy: "#eceacb", bits: [[ball("#fbfaf0", "#d3d2a8", 2), 18, 30], [chilli, 2, 14], [ball("#4a3524", "#2f2016", 1.4), 9, 22]] }],
  [/poha chivda/, { gravy: "#e2b64f", bits: [[leaf("#f7dc92"), 30, 33], [ball("#c98a45", "#8f5a24", 3), 8, 26], [dhania, 5, 26]] }],
  [/poha/, { gravy: "#ecc552", bits: [[leaf("#fbe59a"), 30, 33], [ball("#c98a45", "#8f5a24", 3), 7, 26], [pea, 4, 24], [dhania, 7, 28]] }],
  [/upma/, { gravy: "#ecd9ac", bits: [[ball("#fbf0d2", "#d9c08a", 2), 38, 34], [pea, 5, 26], [cube("#f0a04a", "#c56a1b", 3), 6, 26], [dhania, 5, 26]] }],
  [/lemon rice/, { gravy: "#efc94a", bits: [[ball("#fff0a8", "#dcb136", 2.2), 40, 34], [ball("#c98a45", "#8f5a24", 3), 7, 26], [dhania, 6, 26]] }],
  [/biryani|pulao|pulav/, { gravy: "#e6b75c", bits: [[ball("#fff3cf", "#dfae55", 2.2), 40, 34], [pea, 7, 28], [dhania, 5, 24]] }],
  [/fish|prawn|mach(h|er)|jhinga|chingri|kolambi/, { gravy: "#c4571f", bits: [[cube("#f3dcc0", "#cfa476", 9), 5, 20], [dhania, 8, 28]] }],
  [/chicken|mutton|keema|murgh|gosht|mangsho|\bmeat/, { gravy: "#a8431c", bits: [[blob("#d08a4e", "#8d4a1f"), 11, 27], [dhania, 7, 27]] }],
  [/\begg\b|\banda\b|\bdim(er)?\b|omelet/, { gravy: "#b9501e", bits: [[ball("#fffaf0", "#e9dcc4", 10), 4, 18], [dhania, 7, 28]] }],
  [/dhokla|handvo/, { gravy: "#e9d9a8", bits: [[cube("#f3d35c", "#d3a62f", 9), 9, 26], [dhania, 7, 28]] }],
  [/palak paneer|saag paneer/, { gravy: "#4c7a2c", bits: [[paneer, 9, 26], [greens, 4, 20]] }],
  [/(matar|mutter|peas).*paneer|paneer.*(matar|mutter)/, { gravy: "#c65a24", bits: [[paneer, 8, 26], [pea, 13, 31]] }],
  [/paneer|tofu|kofta|korma|malai/, { gravy: "#c8642a", bits: [[paneer, 10, 28], [dhania, 7, 26]] }],
  [/(palak|methi|lauki).*(dal|chana)|dal.*palak/, { gravy: "#8a9a30", bits: [[greens, 9, 28], [ball("#f1d36a", "#d3ab36", 2), 22, 31]] }],
  [/aloo.*(matar|peas)|(matar|peas).*aloo/, { gravy: "#c9791f", bits: [[potato, 9, 26], [pea, 15, 31], [dhania, 6, 24]] }],
  [/aloo.*(methi|palak)|(methi|palak).*aloo/, { gravy: "#8c8a2f", bits: [[greens, 12, 29], [potato, 10, 28]] }],
  [/patta gobi|cabbage|kobi/, { gravy: "#b7ab4e", bits: [[blob("#dfe3a4", "#a9b45e"), 14, 30], [pea, 6, 26], [dhania, 5, 24]] }],
  [/noodle|pasta|vermicelli|sev\b/, { gravy: "#d28a34", bits: [[leaf("#f4d58e"), 34, 32], [tomato, 4, 22], [greens, 3, 24]] }],
  [/gob[hi]|cauliflower/, { gravy: "#cf942c", bits: [[potato, 8, 27], [gobi, 9, 29], [dhania, 6, 24]] }],
  [/rajma|lobia/, { gravy: "#8e3219", bits: [[bean("#c46043", "#7a2413"), 19, 30], [dhania, 5, 20]] }],
  [/chole|chana|usal|matki|misal|chhole|chickpea/, { gravy: "#8a4218", bits: [[ball("#e0ae62", "#ab7431", 5.4), 16, 29], [dhania, 6, 24]] }],
  [/makhani|masoor|sabut/, { gravy: "#7a3620", bits: [[ball("#a5583a", "#5e2413", 2.4), 24, 31], [dhania, 5, 22]] }],
  [/kadhi/, { gravy: "#e9b93b", bits: [[ball("#d99a35", "#a96a1a", 7.5), 6, 20], [dhania, 9, 28]] }],
  [/sambar|sambhar|rasam/, { gravy: "#c9681f", bits: [[tomato, 6, 24], [greens, 4, 22], [dhania, 8, 28]] }],
  [/\bdal\b|daal|toor|moong|arhar|panchmel|amti|varan|zunka|pithla/, { gravy: "#e3a62f", bits: [[ball("#f3cd68", "#d99b28", 2), 26, 31], [chilli, 4, 18], [dhania, 7, 26]] }],
  [/fish|prawn|machh|jhinga/, { gravy: "#c4571f", bits: [[cube("#f3dcc0", "#cfa476", 9), 5, 20], [dhania, 8, 28]] }],
  [/chicken|mutton|keema|murgh|gosht|meat/, { gravy: "#a8431c", bits: [[blob("#d08a4e", "#8d4a1f"), 11, 27], [dhania, 7, 27]] }],
  [/\begg|\banda\b|omelet|bhurji/, { gravy: "#b9501e", bits: [[ball("#fffaf0", "#e9dcc4", 10), 4, 18], [dhania, 7, 28]] }],
  [/bhind[ia]|tindora|beans|okra|karela|tinda|parwal/, { gravy: "#a8a23c", bits: [[bean("#7fae4a", "#4b7a2b"), 20, 31]] }],
  [/palak|saag|methi|lauki|tori|turai|salad|sprouts|kachumber|thoran/, { gravy: "#6d8f3c", bits: [[greens, 13, 30], [ball("#e8f0d8", "#b9cc97", 2.4), 9, 28]] }],
  [/baingan|bharta|brinjal|begun|vangi|ringan/, { gravy: "#7b4a2c", bits: [[blob("#9a6a44", "#5a3018"), 12, 28], [dhania, 9, 28]] }],
  [/fried rice|pulao|pulav|biryani|khichdi|tehri|lemon rice|tomato rice|masale bhaat|bisi bele|pongal|dalia|oats/, { gravy: "#e6b75c", bits: [[ball("#fff3cf", "#dfae55", 2.2), 40, 34], [pea, 7, 28], [dhania, 5, 24]] }],
  [/aloo|\balur?\b|bata[tk]a|potato|jeera/, { gravy: "#d09a35", bits: [[potato, 14, 29], [dhania, 9, 28]] }],
  [/kaddu|pumpkin|gajar|carrot|halwa/, { gravy: "#d0761f", bits: [[cube("#f0a04a", "#c56a1b"), 12, 28], [dhania, 6, 24]] }],
];
const OTHERS: Look[] = [
  { gravy: "#c07a2c", bits: [[potato, 8, 27], [dhania, 8, 26]] },
  { gravy: "#b9501e", bits: [[tomato, 9, 27], [dhania, 8, 28]] },
  { gravy: "#cf942c", bits: [[pea, 14, 30], [potato, 5, 22]] },
];

const RICE = /^(steamed |plain |boiled |jeera |brown )?(rice|chawal|bhaat|bhat)$/;
const seedOf = (name: string) => [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

const steel = (c: number, r: number) => `<circle cx="${c}" cy="${c}" r="${r}" fill="url(#pl-st)"/><circle cx="${c}" cy="${c}" r="${n1(r * 0.92)}" fill="url(#pl-st2)"/>`;
const roti = `<path d="M50 14c15-1 33 9 35 27s-6 40-30 44S15 72 14 52 33 15 50 14z" fill="#b98447"/><path d="M50 13c14-1 32 9 34 27s-6 38-30 42S16 70 15 51 34 14 50 13z" fill="#ecc98d"/>${spread(15, 27, 3)
  .map(([x, y, r, q]) => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(1.5 + q * 3)}" ry="${n1(1 + q * 2)}" transform="rotate(${r.toFixed(0)} ${n1(x)} ${n1(y)})" fill="#96592a" opacity="${(0.3 + q * 0.4).toFixed(2)}"/>`)
  .join("")}`;
const rice = (grains: number) =>
  `<circle cx="50" cy="50" r="36" fill="#e9e1d0"/>${spread(grains, 35, 5)
    .map(([x, y, r], i) => `<ellipse rx="${grains < 100 ? 4 : 3.2}" ry="${grains < 100 ? 1.7 : 1.2}" transform="translate(${n1(x)} ${n1(y)}) rotate(${r.toFixed(0)})" fill="${i % 4 ? "#fffdf8" : "#d6cab3"}"/>`)
    .join("")}<circle cx="50" cy="50" r="36" fill="url(#pl-sh)" opacity=".5"/>`;

/** What a dish looks like in its bowl. `large`: a big bowl for a dish served by itself, with more in it, not everything blown up. */
function katori(name: string, large = false): string {
  const n = name.toLowerCase();
  const s = Math.abs(seedOf(n) % 97);
  const look = LOOKS.find(([re]) => re.test(n))?.[1] ?? OTHERS[s % OTHERS.length]!;
  const [k, c] = large ? [1.7, 85] : [1, 50];
  const bits = look.bits.map(([bit, count, reach], i) => spread(Math.round(count * (large ? 2.6 : 1)), reach * k * (large ? 1.06 : 1), s + i, c).map(bit).join("")).join("");
  const inside = (r: number, fill: string, dy = 1) => `<circle cx="${c}" cy="${c + dy}" r="${n1(r * k)}" fill="${fill}"/>`;
  return `${inside(43, "#8d887e", 0)}${inside(41, look.gravy)}${bits}${inside(41, "url(#pl-sh)")}<path d="M22 35A32 32 0 0 1 42 20" transform="scale(${k})" stroke="#fff" stroke-width="2.5" stroke-linecap="round" fill="none" opacity=".45"/>`;
}

// ---------- What sits on the plate itself: breads, dosas, idlis ----------
// Each is drawn in the same 100 by 100 square as a bowl, about 40 from its middle to its edge.

interface Disc {
  crust: string;
  face: string;
  toast: string; // the browned patches
  flecks?: string; // methi, dhania or onion showing through
  butter?: boolean;
  on?: Bits; // on top, as on an uttapam
}
/** Anything round off the tawa: a paratha, a chilla, an uttapam. The edge is a little uneven, as by hand. */
function disc(d: Disc, seed: number): string {
  const q = chance(seed);
  const edge = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const far = 38.5 + q() * 2.6;
    return [50 + Math.cos(a) * far, 50 + Math.sin(a) * far] as const;
  });
  const mid = (i: number) => [(edge[i % 14]![0] + edge[(i + 1) % 14]![0]) / 2, (edge[i % 14]![1] + edge[(i + 1) % 14]![1]) / 2] as const;
  const path = `M${mid(0).map(n1).join(" ")}${edge.map((_, i) => `Q${edge[(i + 1) % 14]!.map(n1).join(" ")} ${mid(i + 1).map(n1).join(" ")}`).join("")}Z`;
  const patches = spread(17, 32, seed)
    .map(([x, y, turn, c]) => `<ellipse transform="translate(${n1(x)} ${n1(y)}) rotate(${turn.toFixed(0)})" rx="${n1(2.5 + c * 5)}" ry="${n1(1.6 + c * 2.6)}" fill="${d.toast}" opacity="${(0.28 + c * 0.38).toFixed(2)}"/><ellipse transform="translate(${n1(x)} ${n1(y)}) rotate(${turn.toFixed(0)})" rx="${n1(1.2 + c * 2.4)}" ry="${n1(0.7 + c)}" fill="${d.toast}" opacity=".5"/>`)
    .join("");
  const layers = [31, 23, 14].map((r, i) => `<circle cx="${50 + i}" cy="${50 - i}" r="${r}" fill="none" stroke="${d.crust}" stroke-width="1.3" stroke-dasharray="${r * 1.3} ${n1(r * 0.35)}" opacity=".45"/>`).join("");
  const flecks = d.flecks ? spread(16, 33, seed + 5).map(([x, y, turn, c]) => `<ellipse transform="translate(${n1(x)} ${n1(y)}) rotate(${turn.toFixed(0)})" rx="${n1(1.3 + c)}" ry=".8" fill="${d.flecks}" opacity=".85"/>`).join("") : "";
  const butter = d.butter
    ? `<path d="M36 47q6-9 17-7t14 9-5 13-17 4-9-19z" fill="#ffe27a" opacity=".5"/><g transform="rotate(-14 50 50)"><rect x="43.5" y="44.5" width="15" height="13" rx="3" fill="#b0772a" opacity=".35"/><rect x="42" y="42" width="15" height="13" rx="3" fill="#f7d86c"/><rect x="42" y="42" width="15" height="9.5" rx="3" fill="#fff0ae"/></g>`
    : "";
  const on = (d.on ?? []).map(([bit, count, reach], i) => spread(count, reach, seed + 9 + i).map(bit).join("")).join("");
  return `<path d="${path}" fill="${d.crust}"/><path d="${path}" transform="translate(50 49.4) scale(.955) translate(-50 -50)" fill="${d.face}"/>${layers}${patches}${flecks}${on}<path d="${path}" fill="url(#pl-sh)" opacity=".7"/>${butter}`;
}

const PARATHA: Disc = { crust: "#b9762b", face: "#e9b660", toast: "#8a4615", flecks: "#4f7f35", butter: true };
const DISCS: [RegExp, Disc][] = [
  [/ragi/, { crust: "#5d3524", face: "#8f5c45", toast: "#3f2115" }],
  [/uttapam|pizza/, { crust: "#c08a45", face: "#f3dfae", toast: "#a9672a", on: [[tomato, 7, 26], [ball("#f3dbe3", "#c58aa1", 2.6), 9, 29], [dhania, 9, 29]] }],
  [/omelet/, { crust: "#c98a2c", face: "#f7d262", toast: "#a8641f", flecks: "#4f7f35", on: [[ball("#f3dbe3", "#c58aa1", 2), 7, 26], [cube("#dd5a3a", "#a93318", 2.6), 6, 24]] }],
  [/moong.*(chilla|cheela)/, { crust: "#a08a35", face: "#d5c165", toast: "#86601c", flecks: "#4f7f35" }],
  [/chilla|cheela|thalipeeth/, { crust: "#bd7d22", face: "#ecb94b", toast: "#90501a", flecks: "#4f7f35" }],
  [/methi|thepla|palak/, { crust: "#9a7a2c", face: "#d9bd62", toast: "#7b4b1a", flecks: "#3f7031", butter: true }],
  [/paratha|parantha|naan|kulcha/, PARATHA],
  [/bhakri/, { crust: "#a98f6b", face: "#dccaa8", toast: "#7d5d3c" }],
];

/** A dosa rolled up long and crisp, or a frankie. */
const dosa = (face: string, edge: string) =>
  `<g transform="rotate(-24 50 50)"><path d="M3 41Q50 30 98 38q5 11 0 23Q50 70 3 60-2 50 3 41z" transform="translate(1 5)" fill="#2a0f00" opacity=".2"/><path d="M3 41Q50 30 98 38q5 11 0 23Q50 70 3 60-2 50 3 41z" fill="${edge}"/><path d="M5 42.500Q50 32 96 39.500q3 9 0 14Q50 60 5 55 1 48 5 42.500z" fill="${face}"/><path d="M6 46Q50 37 95 43" stroke="#fff3cf" stroke-width="3" stroke-linecap="round" fill="none" opacity=".5"/><path d="M7 57Q50 64 95 56" stroke="${edge}" stroke-width="1.6" fill="none"/>${Array.from({ length: 13 }, (_, i) => `<path d="M${11 + i * 6.500} ${n1(43 - Math.sin((i / 12) * 3.1) * 4)}q3 8 0 15" stroke="${edge}" stroke-width="1.5" fill="none" opacity="${i % 2 ? ".28" : ".45"}"/>`).join("")}<ellipse cx="97" cy="49.500" rx="3.6" ry="10.500" fill="${edge}"/><ellipse cx="97.500" cy="49.500" rx="1.8" ry="6.500" fill="#7d4315"/></g>`;
/** A puri or bhatura, puffed up. */
const puff = (x: number, y: number, r: number) =>
  `<circle cx="${x + 1.5}" cy="${y + 2.5}" r="${r}" fill="#2a0f00" opacity=".22"/><circle cx="${x}" cy="${y}" r="${r}" fill="#b56f22"/><circle cx="${x - 0.6}" cy="${y - 0.8}" r="${n1(r * 0.94)}" fill="#e8ab4b"/><circle cx="${n1(x - r * 0.15)}" cy="${n1(y - r * 0.18)}" r="${n1(r * 0.68)}" fill="#f4c56b"/><ellipse cx="${n1(x - r * 0.3)}" cy="${n1(y - r * 0.4)}" rx="${n1(r * 0.3)}" ry="${n1(r * 0.17)}" transform="rotate(-32 ${n1(x - r * 0.3)} ${n1(y - r * 0.4)})" fill="#fff3cf" opacity=".75"/><path d="M${n1(x + r * 0.2)} ${n1(y + r * 0.62)}q${n1(r * 0.3)}-${n1(r * 0.05)} ${n1(r * 0.42)}-${n1(r * 0.36)}" stroke="#a75f1a" stroke-width="1.6" stroke-linecap="round" fill="none" opacity=".55"/>`;
const bun = (x: number, y: number) =>
  `<rect x="${x + 1.5}" y="${y + 2.5}" width="38" height="36" rx="11" fill="#2a0f00" opacity=".22"/><rect x="${x}" y="${y}" width="38" height="36" rx="11" fill="#a95f22"/><rect x="${x + 1.5}" y="${y + 1}" width="35" height="32" rx="10" fill="#cf8537"/><rect x="${x + 6}" y="${y + 4.500}" width="25" height="20" rx="9" fill="#e6a654"/><path d="M${x + 9} ${y + 9}q7-4 15-2" stroke="#ffe9bd" stroke-width="2.6" stroke-linecap="round" fill="none" opacity=".8"/>`;
const slice = (turn: number, filled: boolean) =>
  `<g transform="rotate(${turn} 50 50)"><path d="M16 30h60a4 4 0 0 1 3 7L49 70a4 4 0 0 1-6 0L13 37a4 4 0 0 1 3-7z" fill="#2a0f00" opacity=".2" transform="translate(1.500 2.500)"/>${filled ? `<path d="M15 28h62a4 4 0 0 1 3 7L49 70a4 4 0 0 1-6 0L12 35a4 4 0 0 1 3-7z" fill="#6d9a3c"/><path d="M14 26h64a4 4 0 0 1 3 7L49 67a4 4 0 0 1-6 0L11 33a4 4 0 0 1 3-7z" fill="#d9502f"/>` : ""}<path d="M14 23h64a4 4 0 0 1 3 7L49 64a4 4 0 0 1-6 0L11 30a4 4 0 0 1 3-7z" fill="#b06f2c"/><path d="M20 27h52L46 56z" fill="#f0c883" stroke="#f0c883" stroke-width="4" stroke-linejoin="round"/><path d="M28 31l18 20M38 30l13 15M49 30l9 10M60 30l4 4" stroke="#a8642a" stroke-width="2.4" stroke-linecap="round" opacity=".55"/></g>`;
const idli = ([x, y]: readonly [number, number]) => `<circle cx="${x + 1.5}" cy="${y + 2.5}" r="19" fill="#2a0f00" opacity=".2"/><circle cx="${x}" cy="${y}" r="19" fill="#d9d2c2"/><circle cx="${x - 0.5}" cy="${y - 1}" r="17.500" fill="#fbf8f1"/>${spread(8, 13, x, 0).map(([a, b]) => `<circle cx="${n1(x + a)}" cy="${n1(y + b)}" r=".9" fill="#d5ccb8"/>`).join("")}`;
const idlis = ([[33, 36], [66, 38], [49, 66]] as const).map(idli).join("");
const vada = ([x, y]: readonly [number, number]) => `<circle cx="${x + 1.5}" cy="${y + 2.5}" r="23" fill="#2a0f00" opacity=".22"/><circle cx="${x}" cy="${y}" r="23" fill="#8f4d18"/><circle cx="${x - 0.6}" cy="${y - 1}" r="21" fill="#c57f33"/>${spread(16, 18, x, 0).map(([a, b, , c]) => `<circle cx="${n1(x + a)}" cy="${n1(y + b)}" r="${n1(1 + c * 1.5)}" fill="${c > 0.5 ? "#e0a452" : "#9a5720"}"/>`).join("")}<circle cx="${x}" cy="${y}" r="6.500" fill="#6e3a12"/><circle cx="${x + 0.5}" cy="${y + 1}" r="4.500" fill="#cfcbc2"/>`;
const vadas = ([[34, 38], [65, 60]] as const).map(vada).join("");
/** One of them, grown by k around its own middle. */
const grown = (one: string, x: number, y: number, k: number) => `<g transform="translate(${n1(x * (1 - k))} ${n1(y * (1 - k))}) scale(${k})">${one}</g>`;
const FOUR = [[32, 31], [69, 33], [31, 68], [68, 69]] as const;
/** The same things as they fill the big thali: enough of them that hardly any steel shows between. */
const HEAPS = {
  idli: () => FOUR.map((at) => grown(idli(at), at[0], at[1], 1.27)).join(""),
  vada: () => FOUR.map((at) => grown(vada(at), at[0], at[1], 1.06)).join(""),
  puri: () => puff(66, 33, 28) + puff(31, 40, 29) + puff(56, 68, 30),
  pav: () => bun(10, 13) + bun(51, 12) + bun(11, 51) + bun(52, 50),
  dosa: (one: string) => [-15, 15].map((d) => `<g transform="translate(${n1(50 + d * 0.41)} ${n1(50 + d * 0.91)}) rotate(-24) scale(1 1.45) rotate(24) translate(-50 -50)">${one}</g>`).join(""),
  // Cut in four, the points to the middle.
  slices: (filled: boolean) => [0, 90, 180, 270].map((turn) => `<g transform="translate(50 50) rotate(${turn}) scale(1.18 1.06) translate(-46 -67)">${slice(0, filled)}</g>`).join(""),
};

// ---------- From a dish's name to what is on the plate ----------

/** Dishes that are two things: chole in its bowl, bhature beside it. */
const PAIRS: [RegExp, [string, string]][] = [
  [/chh?ole.*(bhat|puri|poori|kulcha)/, ["chole", "puri"]],
  [/pav bhaji/, ["pav bhaji curry", "pav"]],
  [/misal/, ["misal", "pav"]],
  [/(puri|poori).*(aloo|bhaji|sabzi)|aloo.*(puri|poori)/, ["aloo sabzi", "puri"]],
  [/idl[iy].*sambh?ar/, ["sambar", "idli"]],
  [/vada.*sambh?ar/, ["sambar", "vada"]],
  [/dosa.*sambh?ar/, ["sambar", "dosa"]],
  [/dosa.*chutney/, ["coconut chutney", "dosa"]],
  [/pithla.*bhakri/, ["pithla", "bhakri"]],
  [/khichdi.*kadhi/, ["kadhi", "khichdi"]],
  [/kadhi.*(rice|chawal)/, ["kadhi", "rice"]],
  [/rajma.*(rice|chawal)/, ["rajma", "rice"]],
  [/dal.*(rice|chawal)$/, ["dal", "rice"]],
];
/** One thing on the plate. `bowl`: in a katori. `side`: how far it reaches from the middle of its square. */
interface Thing {
  key: string;
  bowl: boolean;
  side: number;
  draw: (large: boolean) => string;
  heapSide?: number; // the same on the big thali, where there are more of them
  round?: boolean; // one round thing, so a round shadow under it; the rest draw their own
}
const flat = (key: string, svg: string, side = 40, round = false): Thing => ({ key, bowl: false, side, draw: () => svg, round });
/** A few small things: more of them on the big thali, where they are drawn to fill a circle. */
const few = (key: string, svg: string, heap: () => string, side = 40, heapSide = 48): Thing => ({ key, bowl: false, side, heapSide, draw: (large) => (large ? heap() : svg) });
/** Two of them, one half on the other, as they come to the table. */
const pile = (key: string, one: string): Thing => flat(key, `<g transform="translate(8 -7)"><circle cx="52" cy="54" r="38" fill="#4a4338" opacity=".2"/>${one}</g><circle cx="48" cy="61" r="38.500" fill="#4a3018" opacity=".28"/><g transform="translate(-4 6)">${one}</g>`, 46, true);

function thing(name: string): Thing {
  const n = name.toLowerCase().trim();
  if (RICE.test(n)) return flat("rice", rice(150), 37, true);
  if (/^idl[iy]|\bidl[iy]$/.test(n)) return few("idli", idlis, HEAPS.idli);
  if (/\bvada$/.test(n)) return few("vada", vadas, HEAPS.vada);
  if (/\bpav$|\bbun$/.test(n)) return few("pav", bun(10, 22) + bun(50, 42), HEAPS.pav, 40, 42);
  if (/sandwich|toast/.test(n)) {
    const filled = /sandwich/.test(n);
    const two = `<g transform="translate(-4 -14) scale(.9)">${slice(-8, filled)}</g><g transform="translate(16 24) scale(.9)">${slice(172, filled)}</g>`;
    return few(filled ? "sandwich" : "toast", two, () => HEAPS.slices(filled), 44, 54);
  }
  if (/puri|poori|bhatur/.test(n) && !/bhel|pani/.test(n)) return few("puri", puff(62, 35, 25) + puff(37, 60, 28), HEAPS.puri);
  if (/dosa|frankie|\broll\b|wrap/.test(n)) {
    const ragi = /ragi/.test(n);
    const one = ragi ? dosa("#9a644b", "#5d3524") : dosa("#eab254", "#b87427");
    return few(ragi ? "ragi dosa" : "dosa", one, () => HEAPS.dosa(one), 47, 51);
  }
  const round = /paratha|parantha|naan|kulcha|chilla|cheela|uttapam|thalipeeth|thepla|bhakri|omelet|pizza/.test(n) && DISCS.find(([re]) => re.test(n))?.[1];
  if (round) {
    const seed = Math.abs(seedOf(n) % 97);
    return round.on ? flat(n, disc(round, seed), 40, true) : pile(n, disc(round, seed));
  }
  if (/roti|chapati|chapatti|phulka/.test(n)) return pile("roti", `<g transform="translate(-1 -1) scale(1.03)">${roti}<circle cx="50" cy="50" r="38" fill="none" stroke="#b98645" stroke-width="1" opacity=".45"/></g>`);
  return { key: `bowl ${n}`, bowl: true, round: true, side: 49, draw: (large) => (large ? `<g transform="scale(.588)"><circle cx="85" cy="85" r="83.500" fill="url(#pl-st)"/><circle cx="85" cy="85" r="77" fill="url(#pl-st2)"/>${katori(name, true)}</g>` : steel(50, 49) + katori(name)) };
}
const thingsOf = (name: string): Thing[] => (PAIRS.find(([re]) => re.test(name.toLowerCase()))?.[1] ?? [name]).map(thing);

const kept = new Map<string, string>();
const once = (key: string, make: () => string) => {
  let svg = kept.get(key);
  if (svg === undefined) kept.set(key, (svg = make()));
  return svg;
};

function plateSvg(name: string): string {
  return once(name.toLowerCase(), () => {
    const on = thingsOf(name);
    const one = on[0]!;
    if (on.length === 1 && one.bowl) return one.draw(false);
    const at = on.length === 1 ? [[50, 50, 40]] : [[33, 36, 21], [58, 61, 27]];
    return `${steel(50, 49)}<circle cx="50" cy="50" r="43" fill="url(#pl-fl)"/>${on.map((t, i) => put(t, at[i]!)).join("")}`;
  });
}

/**
 * Where things sit on the big thali: across, down, and how far each reaches. Never more than a quarter of it is
 * blank (asked for by Big Caps, 26 Dec; tests/e2e/plates.e2e.mjs measures every dish). So the bread or the rice
 * is large and lies under the bowls. The thali runs off the right of the card, and the food keeps clear of that.
 * By how many are on the plate itself, then how many bowls: the plate's own come first and are drawn first.
 */
const PLACES: Record<string, number[][]> = {
  "0+1": [[138, 150, 118]],
  "0+2": [[143, 199, 88], [157, 101, 87]],
  "0+3": [[181, 87, 67], [80, 147, 67], [182, 212, 67]],
  "1+0": [[138, 152, 124]],
  "1+1": [[133, 132, 114], [174, 205, 75]],
  "1+2": [[153, 191, 103], [81, 127, 64], [208, 108, 64]],
  "1+3": [[140, 190, 101], [165, 70, 54], [230, 165, 54], [72, 126, 54]],
  "2+0": [[145, 199, 101], [162, 102, 101]],
  "2+1": [[92, 130, 86], [173, 207, 86], [192, 115, 77]],
  "2+2": [[91, 137, 87], [156, 208, 87], [182, 75, 55], [215, 198, 55]],
  "3+0": [[192, 189, 82], [90, 158, 82], [143, 89, 82]],
  "3+1": [[99, 200, 72], [198, 103, 72], [93, 111, 72], [206, 187, 54]],
};
/** From this reach a bowl is a big one, with more in it. */
const BIG_BOWL = 70;
const put = (t: Thing, [x, y, reach]: number[], thali = false) => {
  const k = reach! / ((thali && t.heapSide) || t.side);
  return `<g transform="translate(${n1(x! - 50 * k)} ${n1(y! - 50 * k)}) scale(${k.toFixed(3)})">${t.draw(thali && (!t.bowl || reach! >= BIG_BOWL))}</g>`;
};

/** `bare`: the food without the plate, to measure how much of the plate it covers. */
export function thaliSvg(names: string[], bare = false): string {
  const all = names.flatMap(thingsOf).filter((t, i, a) => a.findIndex((x) => x.key === t.key) === i);
  const bowls = all.filter((t) => t.bowl).slice(0, 3);
  // Of two breads the first is enough when the plate is full.
  const own = [...all.filter((t) => !t.bowl && t.key === "rice"), ...all.filter((t) => !t.bowl && t.key !== "rice")].slice(0, Math.min(3, 4 - bowls.length));
  const on = [...own, ...bowls];
  return once(`thali:${bare}:${on.map((t) => t.key).join("|")}`, () => {
    const base = `<ellipse cx="146" cy="160" rx="136" ry="134" fill="#8a4a2a" opacity=".2"/>${steel(150, 136)}<circle cx="150" cy="150" r="121" fill="url(#pl-fl)"/><circle cx="150" cy="150" r="121" fill="none" stroke="#fff" stroke-width="1.5" opacity=".7"/>`;
    const places = PLACES[`${own.length}+${bowls.length}`] ?? [];
    return (
      (bare ? "" : base) +
      on
        .map((t, i) => {
          const [x, y, reach] = places[i]!;
          return `${t.round ? `<circle cx="${n1(x! + reach! * 0.03)}" cy="${n1(y! + reach! * 0.07)}" r="${n1(reach! * (t.bowl ? 1 : 0.86))}" fill="#4a3018" opacity=".24"/>` : ""}${put(t, [x!, y!, reach!], true)}`;
        })
        .join("")
    );
  });
}

/** The shared colours. Drawn once, in App. */
export function PlateDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="pl-st" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fdfcfa" />
          <stop offset=".38" stopColor="#d3d0c9" />
          <stop offset=".55" stopColor="#eeece7" />
          <stop offset="1" stopColor="#9c978d" />
        </linearGradient>
        <linearGradient id="pl-st2" x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#f7f5f1" />
          <stop offset=".5" stopColor="#cbc7bf" />
          <stop offset="1" stopColor="#a7a298" />
        </linearGradient>
        <radialGradient id="pl-fl" cx=".4" cy=".34" r=".75">
          <stop offset="0" stopColor="#f3f1ec" />
          <stop offset=".7" stopColor="#dedbd4" />
          <stop offset="1" stopColor="#c4c0b7" />
        </radialGradient>
        <radialGradient id="pl-sh" cx=".42" cy=".36" r=".66">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".6" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#2a0f00" stopOpacity=".34" />
        </radialGradient>
      </defs>
    </svg>
  );
}

// The drawings are made only of numbers and colours from this file; a dish's name never goes into them.
export const Plate = memo(function Plate({ name, size = 44 }: { name: string; size?: number }) {
  return <svg className="plate" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: plateSvg(name) }} />;
});

/** The big thali on Meals: every dish of the meal on it, or empty steel when nothing is cooking. */
export const Thali = memo(function Thali({ names }: { names: string[] }) {
  return <svg className="thali" viewBox="0 0 300 300" aria-hidden="true" dangerouslySetInnerHTML={{ __html: thaliSvg(names) }} />;
}, (a, b) => a.names.join("|") === b.names.join("|"));

/** Up to three plates overlapping, for a meal's dishes; an empty dashed circle when nothing is picked. */
export function Plates({ names, size = 44 }: { names: string[]; size?: number }) {
  if (!names.length) return <span className="plate-empty" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="plates" aria-hidden="true">
      {names.slice(0, 3).map((n, i) => (
        <Plate key={i} name={n} size={size} />
      ))}
    </span>
  );
}
