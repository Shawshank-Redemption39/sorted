// Drawn stand-ins for groceries, for a home that isn't on Zepto yet and for things Zepto has no photo
// of: an onion looks like an onion, dal comes in a pouch, oil in a bottle. Decoration only; the name
// is always beside it. Plain SVG inside a 100 by 100 box.

const leaf = (x: number, y: number, r: number, c: string, s = 1) => `<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="M0 0q9-13 0-28-9 15 0 28" fill="${c}"/>`;
const shine = (x: number, y: number, rx = 7, ry = 11) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" opacity=".28" transform="rotate(24 ${x} ${y})"/>`;

const bag = (a: string, b: string) => `<path d="M24 14q26 5 52 0l4 74q-30 7-60 0z" fill="${a}"/><path d="M24 14q26 5 52 0l.6 9q-26 5-53 0z" fill="#0001"/><path d="M34 38h32v26H34z" fill="${b}"/><path d="M67 18l9-3 4 73-9 2z" fill="#0001"/>`;
const pouch = (a: string, b: string) => `<path d="M26 10h48l3 10-2 62 2 8H23l2-8-2-62z" fill="${a}"/><path d="M24 58q26-14 51 0v24H25z" fill="${b}"/><path d="M26 10h48l1.500 5h-51z" fill="#0002"/>`;
const tub = (a: string, b: string) => `<path d="M18 34h64l-7 50q-25 6-50 0z" fill="${a}"/><path d="M20 48h60l-3 20H23z" fill="${b}"/><rect x="14" y="24" width="72" height="12" rx="5" fill="${b}"/>`;
const bottle = (a: string, b: string) => `<path d="M38 24q-12 8-12 20v42q24 6 48 0V44q0-12-12-20z" fill="${a}"/><rect x="38" y="8" width="24" height="16" rx="3" fill="${b}"/><path d="M26 50h48v22H26z" fill="#fff" opacity=".85"/>`;
const block = (a: string, b: string) => `<path d="M12 44l44-16 34 12-44 18z" fill="${a}"/><path d="M12 44l34 14v26L12 68z" fill="${b}"/><path d="M46 58l44-18v24L46 84z" fill="${b}"/><path d="M46 58l44-18v24L46 84z" fill="#0000001a"/>`;
const loaf = `<path d="M14 40q0-16 16-16h42q16 0 16 16-1 8-6 9v33H20V49q-5-1-6-9z" fill="#c98a4b"/><path d="M22 42q0-11 11-11h22q11 0 11 11-1 6-5 7v28H27V49q-4-1-5-7z" fill="#f6e3c3"/>`;
const eggs = [22, 50, 78].map((x) => `<ellipse cx="${x}" cy="46" rx="13" ry="17" fill="#d9a477"/><ellipse cx="${x - 4}" cy="40" rx="4" ry="6" fill="#fff" opacity=".35"/>`).join("") + `<path d="M4 52h92l-7 28H11z" fill="#b9a893"/>`;
const tray = (a: string, b: string) => `<rect x="10" y="30" width="80" height="48" rx="8" fill="#e9e2d8"/><path d="M20 44q8-9 20-5 9-8 19-1 12-4 21 6 4 14-7 21-14 7-27 3-14 5-23-4-8-9-3-20z" fill="${a}"/><path d="M30 50q8-5 15 0M52 58q9-6 17 0" stroke="${b}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
const bunch = (a: string, b: string) => [-28, -14, 0, 14, 28].map((r, i) => `<g transform="rotate(${r} 50 88)"><path d="M50 88V34" stroke="${b}" stroke-width="3"/><ellipse cx="50" cy="24" rx="9" ry="13" fill="${i % 2 ? b : a}"/><ellipse cx="41" cy="40" rx="8" ry="11" fill="${a}" transform="rotate(-35 41 40)"/><ellipse cx="59" cy="42" rx="8" ry="11" fill="${b}" transform="rotate(35 59 42)"/></g>`).join("") + `<rect x="40" y="74" width="20" height="6" rx="3" fill="#b5532f"/>`;
const round = (a: string, b: string, top: string) => `<circle cx="50" cy="56" r="33" fill="${b}"/><circle cx="48" cy="53" r="30" fill="${a}"/>${shine(36, 44)}${top}`;
const stem = `<path d="M50 28q-1-8 4-14" stroke="#7a5230" stroke-width="4" fill="none" stroke-linecap="round"/>` + leaf(53, 23, 62, "#5c9440", 0.7);
const calyx = [-70, -35, 0, 35, 70].map((r) => leaf(50, 30, r, "#4d8b3a", 0.62)).join("");
const long = (a: string, b: string, top: string) => `<path d="M34 24q14-9 30 0 8 28-12 66-4 5-8 0-18-38-10-66z" fill="${b}"/><path d="M36 26q11-7 22 0 5 26-10 56-15-30-12-56z" fill="${a}"/>${top}`;
const pods = (a: string, b: string) => [20, 38, 56, 74].map((x, i) => `<g transform="rotate(${i * 6 - 9} ${x} 50)"><path d="M${x - 7} 26q7-5 14 0l-5 56q-2 6-4 0z" fill="${i % 2 ? b : a}"/><path d="M${x - 8} 27q8-9 16 0zM${x - 1.5} 13h3v11h-3z" fill="#40702c"/></g>`).join("");
const gourd = (a: string, b: string) => `<path d="M42 20q16 0 17 20 3 14 11 24 6 24-20 26-28 0-22-26 8-12 8-26 0-14 6-18z" fill="${b}"/><path d="M43 24q11 2 11 18 2 14 9 24 3 17-14 18-19-1-14-19 7-12 7-26 0-10 1-15z" fill="${a}"/><path d="M47 22q0-8 5-11" stroke="#40702c" stroke-width="5" fill="none" stroke-linecap="round"/>`;

const DRAWN: Record<string, string> = {
  onion: `<path d="M50 14q4 12 14 18 22 10 20 32-3 22-34 24-31-2-34-24-2-22 20-32 10-6 14-18z" fill="#8d3350"/><path d="M49 24q3 10 11 15 17 9 15 26-3 16-26 18-24-2-26-18-1-17 14-26 9-5 12-15z" fill="#b5577a"/><path d="M49 34q-14 22-2 48M50 34q15 22 3 48" stroke="#8d3350" stroke-width="2" fill="none" opacity=".6"/>${shine(36, 58)}<path d="M42 88h16l-3 5h-10z" fill="#d8c3a0"/>`,
  tomato: `<ellipse cx="50" cy="58" rx="36" ry="30" fill="#b52a18"/><ellipse cx="48" cy="55" rx="32" ry="26" fill="#dc4227"/>${shine(34, 48)}<g transform="translate(0 6)">${calyx}</g>`,
  potato: `<path d="M22 44q8-24 32-22 26 4 28 32-2 30-32 30-32-4-28-40z" fill="#b98a4a"/><path d="M26 45q7-19 27-18 21 4 23 26-2 24-26 25-27-4-24-33z" fill="#d3a862"/><g fill="#a3763a"><circle cx="42" cy="44" r="2.500"/><circle cx="60" cy="40" r="2"/><circle cx="64" cy="60" r="2.500"/><circle cx="44" cy="66" r="2"/></g>`,
  cauliflower: `${leaf(28, 82, -48, "#5c9440", 1.7)}${leaf(72, 82, 48, "#5c9440", 1.7)}<g fill="#f7efd9">${[[34, 46], [50, 36], [66, 46], [42, 58], [60, 58], [50, 50]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="15"/>`).join("")}</g><g fill="#e3d5b0">${[[38, 48], [54, 40], [66, 52], [48, 60]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4"/>`).join("")}</g><path d="M26 66q24 22 48 0l-8 22H34z" fill="#7fae5a"/>`,
  cabbage: `${round("#b9d48a", "#8fb45e", "")}<path d="M50 84Q44 50 28 36M50 84Q52 50 50 28M50 84q8-34 24-46" stroke="#e6f1cf" stroke-width="3" fill="none"/>`,
  okra: pods("#6ea64c", "#5c9440"),
  french_beans: pods("#8bbf5b", "#6ea64c"),
  capsicum: `<path d="M24 38q10-10 26-4 16-6 26 4 8 24-8 46-18 10-36 0-16-22-8-46z" fill="#35702c"/><path d="M29 41q9-8 20-3 7 24 0 44-9 2-15-3-13-18-5-38z" fill="#4f9440"/>${shine(36, 52, 4, 10)}<path d="M50 36q-2-12 6-18" stroke="#2c5a24" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  brinjal: gourd("#6a3f86", "#4a2763"),
  bottle_gourd: gourd("#c3dc93", "#98bb62"),
  carrot: long("#f0893a", "#d96c1f", leaf(44, 26, -22, "#5c9440") + leaf(50, 24, 0, "#4d8b3a") + leaf(56, 26, 22, "#5c9440")),
  cucumber: long("#7fae5a", "#4d8b3a", ""),
  green_chilli: `<path d="M64 26q14 34-30 58-6 2-4-4 26-22 20-50z" fill="#4d8b3a"/><path d="M50 30q8-12 16-4 4-10 10-12" stroke="#2c5a24" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  ginger: `<path d="M18 58q4-14 20-12 0-20 14-18 12 4 6 20 22-8 24 8 0 14-20 12-2 18-14 16-12-2-8-16-20 6-22-10z" fill="#c9a062"/><path d="M30 56q14-4 24 2M56 46l-2 16M50 34l-2 12" stroke="#a37c42" stroke-width="2.500" fill="none"/>`,
  garlic: `<path d="M50 14q2 18 16 28 18 14 6 36-22 16-44 0-12-22 6-36 14-10 16-28z" fill="#efe6da"/><path d="M50 34q-14 22-4 50M50 34q14 22 4 50" stroke="#c9b8a4" stroke-width="2.500" fill="none"/>`,
  green_peas: `<path d="M14 62q8-34 72-34-8 44-72 34z" fill="#5c9440"/>${[34, 48, 62].map((x, i) => `<circle cx="${x}" cy="${53 - i * 4}" r="8" fill="#a9d57c"/>`).join("")}`,
  coriander_leaves: bunch("#69a84a", "#4b8436"),
  mint: bunch("#57a05a", "#38743c"),
  spinach: bunch("#3f7f35", "#2f6428"),
  fenugreek_leaves: bunch("#4d8b3a", "#3a6f2c"),
  curry_leaves: bunch("#3f7f35", "#5c9440"),
  lemon: `<path d="M14 54q4-24 30-26 28-2 36 18l8 8-8 8q-10 20-38 18-24-4-28-26z" fill="#e0b81f"/><path d="M20 53q5-18 26-20 23 0 29 18-6 18-30 18-21-3-25-16z" fill="#f6d743"/>${shine(36, 46)}`,
  banana: `<path d="M24 18q6-2 9 2 2 44 48 46 6 6 0 12-64 10-62-50z" fill="#f2c935"/><path d="M33 20q2 44 48 46" stroke="#d3a51f" stroke-width="4" fill="none"/><path d="M22 14h10v9H22zM78 66l7 1-2 10-6 1z" fill="#6f4d20"/>`,
  apple: round("#cf3a2e", "#a92a20", stem),
  orange: round("#f39a35", "#de7f1c", leaf(52, 26, 50, "#5c9440", 0.7)),
  sweet_lime: round("#c9d24e", "#a4ad31", stem),
  guava: round("#b9d36a", "#93b144", stem),
  pomegranate: round("#c63a4c", "#9c2738", `<path d="M40 26l3-14 7 7 7-7 3 14q-10 5-20 0z" fill="#9c2738"/>`),
  papaya: gourd("#f3a84a", "#dd8627"),
  coconut: round("#8f6338", "#6b4623", `<g fill="#3a2412"><circle cx="42" cy="46" r="4"/><circle cx="56" cy="44" r="4"/><circle cx="50" cy="56" r="4"/></g>`),
  milk: pouch("#e6effa", "#3f7fc0"),
  curd: tub("#e9eef6", "#4a7fb5"),
  paneer: block("#fffaf0", "#ead9b8"),
  butter: block("#ffe48a", "#f2c649"),
  cheese: block("#ffd768", "#eeb02f"),
  ghee: tub("#f6d77a", "#3f7d3a"),
  egg: eggs,
  atta: bag("#e9c58d", "#c4472f"),
  rice: bag("#efe7d3", "#2f6e52"),
  chicken: tray("#f0b9a4", "#d98d74"),
  mutton: tray("#b9463c", "#8d2c25"),
  fish: tray("#f3cdb4", "#d99a77"),
};
/** Anything else goes by the shelf it belongs on. */
const BY_SHELF: Record<string, string> = {
  vegetables: DRAWN.spinach!,
  fruits: DRAWN.orange!,
  dairy: tub("#eef2f8", "#7a9cc4"),
  grains: bag("#f1e2c4", "#a8743a"),
  dals: pouch("#f7e3a6", "#dba527"),
  masalas: pouch("#f7d27a", "#d06a16"),
  oils: bottle("#f3c544", "#c23f2c"),
  packaged: bag("#f6cf3a", "#c8352b"),
  bakery: loaf,
  meat_fish: DRAWN.chicken!,
  cleaning: bag("#4f8fd6", "#f0b62c"),
};

export const drawing = (id: string | null | undefined, shelf?: string | null) => (id && DRAWN[id]) || (shelf && BY_SHELF[shelf]) || bag("#ead9c4", "#c7ab8c");
