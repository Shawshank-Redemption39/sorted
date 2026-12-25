// The food, drawn from above on steel: a katori of each dish, roti and rice as themselves, and the
// big thali on Meals (the drawings of the approved Meals, Groceries and House wireframe). The look
// comes from the dish's name, so dal looks like dal and palak paneer is green with white cubes.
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
function spread(count: number, reach: number, seed: number): Spot[] {
  const q = chance(seed);
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2.39996 + seed;
    const d = reach * Math.sqrt((i + 0.5) / count) * (0.92 + q() * 0.12);
    return [50 + Math.cos(a) * d, 50 + Math.sin(a) * d, q() * 360, q()];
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

const BREAD = /roti|chapati|chapatti|phulka|paratha|parantha|naan|puri|poori|thepla|bhakri|kulcha|bhatur|dosa|chilla|cheela|uttapam|thalipeeth|toast|sandwich/;
const RICE = /^(steamed |plain |boiled |jeera |curd )?(rice|chawal|bhaat|bhat)$|\bidli|upma|poha|^(plain )?(dahi|curd)$|raita|kheer|payasam|coconut chutney/;
const seedOf = (name: string) => [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

const steel = (c: number, r: number) => `<circle cx="${c}" cy="${c}" r="${r}" fill="url(#pl-st)"/><circle cx="${c}" cy="${c}" r="${n1(r * 0.92)}" fill="url(#pl-st2)"/>`;
const roti = `<path d="M50 14c15-1 33 9 35 27s-6 40-30 44S15 72 14 52 33 15 50 14z" fill="#b98447"/><path d="M50 13c14-1 32 9 34 27s-6 38-30 42S16 70 15 51 34 14 50 13z" fill="#ecc98d"/>${spread(15, 27, 3)
  .map(([x, y, r, q]) => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(1.5 + q * 3)}" ry="${n1(1 + q * 2)}" transform="rotate(${r.toFixed(0)} ${n1(x)} ${n1(y)})" fill="#96592a" opacity="${(0.3 + q * 0.4).toFixed(2)}"/>`)
  .join("")}`;
const rice = (grains: number) =>
  `<circle cx="50" cy="50" r="36" fill="#e9e1d0"/>${spread(grains, 35, 5)
    .map(([x, y, r], i) => `<ellipse rx="${grains < 100 ? 4 : 3.2}" ry="${grains < 100 ? 1.7 : 1.2}" transform="translate(${n1(x)} ${n1(y)}) rotate(${r.toFixed(0)})" fill="${i % 4 ? "#fffdf8" : "#d6cab3"}"/>`)
    .join("")}<circle cx="50" cy="50" r="36" fill="url(#pl-sh)" opacity=".5"/>`;

function katori(name: string): string {
  const n = name.toLowerCase();
  const s = Math.abs(seedOf(n) % 97);
  const look = LOOKS.find(([re]) => re.test(n))?.[1] ?? OTHERS[s % OTHERS.length]!;
  const bits = look.bits.map(([bit, count, reach], i) => spread(count, reach, s + i).map(bit).join("")).join("");
  return `<circle cx="50" cy="50" r="43" fill="#8d887e"/><circle cx="50" cy="51" r="41" fill="${look.gravy}"/>${bits}<circle cx="50" cy="51" r="41" fill="url(#pl-sh)"/><path d="M22 35A32 32 0 0 1 42 20" stroke="#fff" stroke-width="2.5" stroke-linecap="round" fill="none" opacity=".45"/>`;
}

const kindOf = (name: string): "roti" | "rice" | "katori" => {
  const n = name.toLowerCase().trim();
  return BREAD.test(n) ? "roti" : RICE.test(n) ? "rice" : "katori";
};

const kept = new Map<string, string>();
const once = (key: string, make: () => string) => {
  let svg = kept.get(key);
  if (svg === undefined) kept.set(key, (svg = make()));
  return svg;
};

function plateSvg(name: string): string {
  const kind = kindOf(name);
  // Every roti is the same drawing, and so is every rice.
  return once(kind === "katori" ? name.toLowerCase() : `:${kind}`, () => steel(50, 49) + (kind === "katori" ? katori(name) : `<circle cx="50" cy="50" r="43" fill="url(#pl-fl)"/>${kind === "roti" ? roti : rice(60)}`));
}

/** Where up to three katoris sit on the thali: one is big, as in the wireframe; more are smaller. */
const KATORIS: [x: number, y: number, scale: number][][] = [[], [[52, 66, 1.04]], [[44, 88, 0.86], [104, 32, 0.86]], [[36, 104, 0.76], [74, 38, 0.76], [150, 26, 0.76]]];

function thaliSvg(names: string[]): string {
  const bread = names.some((n) => kindOf(n) === "roti");
  const grain = names.some((n) => kindOf(n) === "rice");
  const bowls = names.filter((n) => kindOf(n) === "katori").slice(0, 3);
  const spots = KATORIS[bowls.length]!;
  return once(`thali:${bread}:${grain}:${bowls.join("|").toLowerCase()}`, () => {
    const base = `<ellipse cx="146" cy="160" rx="136" ry="134" fill="#8a4a2a" opacity=".2"/>${steel(150, 136)}<circle cx="150" cy="150" r="121" fill="url(#pl-fl)"/><circle cx="150" cy="150" r="121" fill="none" stroke="#fff" stroke-width="1.5" opacity=".7"/>`;
    const katoris = bowls
      .map((n, i) => {
        const [x, y, k] = spots[i]!;
        return `<circle cx="${n1(x + 51 * k)}" cy="${n1(y + 60 * k)}" r="${n1(51 * k)}" fill="#4a4338" opacity=".25"/><g transform="translate(${x} ${y}) scale(${k})">${steel(50, 49)}${katori(n)}</g>`;
      })
      .join("");
    const grains = grain ? `<g transform="translate(${bread ? "150 92) scale(1" : "112 130) scale(1.25"})">${rice(150)}</g>` : "";
    const rotis = bread
      ? `<g transform="translate(122 136) scale(1.12)" opacity=".3"><circle cx="50" cy="54" r="36" fill="#4a4338"/></g><g transform="translate(130 122) scale(1.08)">${roti}</g><g transform="translate(112 140) rotate(24 55 55) scale(1.12)">${roti}</g>`
      : "";
    return base + katoris + grains + rotis;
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
