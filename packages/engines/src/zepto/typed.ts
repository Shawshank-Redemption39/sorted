// A whole shopping list typed in one go, the way people write it: "2 kg aloo, pyaaz, doodh do packet,
// 1 dozen anda". Finds the things, how much of each, and the pack on Zepto that comes closest.
// No database, no network.
import { buildNameIndex, findItemsInText, normalizeName, type NamedItem, type NameIndex } from "../catalog/names.ts";
import { parsePack, type Pack, type Ranked } from "./zepto.ts";

export interface TypedThing {
  item_id: string | null; // null: not in Sorted's catalog ("maggi"), looked for on Zepto as typed
  name: string;
  amount: Pack | null; // "2 kg", "1 dozen" (12 pieces)
  packs: number; // "2 pyaaz", "doodh do packet"
  said: boolean; // a number was said, so it is a thing to buy and not somebody searching
}

/** The most things one typed list is read for. */
export const TYPED_MOST = 60;

const NUMBERS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10,
  aadha: 0.5, adha: 0.5, half: 0.5, sawa: 1.25, dedh: 1.5, dhai: 2.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
};
const WORD = Object.keys(NUMBERS).join("|");
const UNIT = "kgs?|kilos?|gms?|grams?|g|ltrs?|lit(?:re|er)s?|l|ml|dozens?|darjan|darzan|pieces?|pcs?|packs?|packets?|pkts?|bunch(?:es)?";
const NUMBER = "(?<![\\w.])(\\d+(?:\\.\\d+)?)";
const WITH_UNIT = new RegExp(`${NUMBER}\\s*(${UNIT})(?![\\w.])`, "i");
const BARE = new RegExp(`${NUMBER}(?![\\w.])`);
// "do kilo aloo", "doodh do packet"; with no unit, only first or last: "do pyaaz", "bread ek".
const SPOKEN = new RegExp(`\\b(${WORD})\\s+(${UNIT})\\b`, "i");
const SPOKEN_BARE = new RegExp(`^(${WORD})\\s+(?=\\S)|\\s(${WORD})$`, "i");

/** The ways people write a number, made one: "½ kg", "1/2 kg", "1,5 kg", "2x milk", "aloo-2kg". */
const plainNumbers = (text: string) =>
  text
    .replace(/(\d*)\s*([¼½¾])/g, (_, n: string, f: string) => String(Number(n || 0) + { "¼": 0.25, "½": 0.5, "¾": 0.75 }[f]!))
    .replace(/(?<![\w./])(?:(\d+)\s+)?(1\/2|1\/4|3\/4)(?![\d/])/g, (_, n: string | undefined, f: string) => String(Number(n ?? 0) + Number(f[0]) / Number(f[2])))
    .replace(/(?<=\d),(?=\d{3}\s*(?:g|gms?|grams?|ml)\b)/gi, "") // "1,500 g"
    .replace(new RegExp(`(?<=\\d),(?=(?:5|25|50|75)\\s*(?:${UNIT})\\b)`, "gi"), ".")
    .replace(/(?<![\w.])(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)(?=\s*(?:kgs?|gms?|grams?|g|ltrs?|l|ml)\b)/gi, (_, n: string, size: string) => String(Number(n) * Number(size)))
    .replace(/(?<![\w.])(\d+)\s*[x×]\s*(?=\p{L})/giu, "$1 packs ")
    .replace(/(?<=\p{L}\s*)(?:\s|^)[x×]\s*(\d+)(?![\w.])/giu, " $1 packs")
    .replace(/(?<=\p{L})\s*[-–:]\s*(?=\d)/gu, " ");

const tidy = (s: string) => s.replace(/\(\s*\)/g, " ").replace(/\b(?:of|ka|ki|ke)\b/gi, " ").replace(/\s+/g, " ").trim();
type Said = { amount: Pack | null; packs: number; name: string; said: boolean };

/** `isItem`: a number with no unit is a count only before a thing Sorted knows. "7 up" and "24 mantra atta" are names. */
function amountOf(text: string, isItem: (name: string) => boolean): Said {
  const take = (m: RegExpExecArray, n: number, unit = ""): Said => {
    const amount: Pack | null = /^k/.test(unit) ? { grams: n * 1000 } : /^g/.test(unit) ? { grams: n } : unit === "ml" ? { ml: n } : /^l/.test(unit) ? { ml: n * 1000 } : /^d/.test(unit) ? { count: n * 12 } : /^p(ie|c)/.test(unit) ? { count: n } : null;
    return { amount, packs: amount ? 1 : Math.min(20, Math.max(1, Math.round(n))), name: tidy(`${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`), said: true };
  };
  const d = WITH_UNIT.exec(text);
  if (d) return take(d, Number(d[1]), d[2]!.toLowerCase());
  const w = SPOKEN.exec(text);
  if (w) return take(w, NUMBERS[w[1]!.toLowerCase()]!, w[2]!.toLowerCase());
  const b = BARE.exec(text);
  const s = b ? null : SPOKEN_BARE.exec(text);
  const counted = b ? take(b, Number(b[1])) : s ? take(s, NUMBERS[(s[1] ?? s[2])!.toLowerCase()]!) : null;
  return counted && isItem(counted.name) ? counted : { amount: null, packs: 1, name: tidy(text), said: false };
}

/** "aloo 2 kg pyaaz 1 kg tamatar 500 g": no commas, but each amount belongs to one thing. */
function perAmount(part: string, isItem: (name: string) => boolean): string[] {
  const cut = (each: string): string[] | null => {
    const at = [...part.matchAll(new RegExp(each, "gi"))];
    if (at.length < 2) return null;
    // Amounts come first ("2 kg aloo 1 kg pyaaz") or last ("aloo 2 kg pyaaz 1 kg").
    const ends = at[0]!.index === 0 ? at.slice(1).map((m) => m.index) : at.slice(0, -1).map((m) => m.index + m[0].length);
    return [0, ...ends].map((from, i) => part.slice(from, ends[i]).trim());
  };
  const unit = `${NUMBER}\\s*(?:${UNIT})(?![\\w.])|\\b(?:${WORD})\\s+(?:${UNIT})\\b`;
  const all = cut(`${unit}|${NUMBER}(?![\\w.])`);
  if (all?.every((x) => isItem(amountOf(x, isItem).name))) return all;
  const units = cut(unit);
  return units?.every((x) => amountOf(x, isItem).name.length > 1) ? units : [part];
}

/** The names of a catalog, worked out once: this runs on every letter typed. */
const known = new WeakMap<NamedItem[], { index: NameIndex; all: [name: string, id: string][] }>();
function namesOf(items: NamedItem[]) {
  let k = known.get(items);
  if (!k) known.set(items, (k = { index: buildNameIndex(items), all: items.flatMap((i) => [i.name, ...i.names].map((n) => [normalizeName(n), i.id] as [string, string])) }));
  return k;
}

/** One letter wrong, missing, extra, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** The catalog item a word means, in any language, with one slip of the thumb forgiven. */
export function itemForWord(word: string, items: NamedItem[]): string | null {
  const { index, all } = namesOf(items);
  const hit = index.lookup(word);
  if (hit) return hit;
  const w = normalizeName(word);
  if (w.length < 5) return null;
  const near = new Set(all.filter(([n]) => n[0] === w[0] && oneSlip(n, w)).map(([, id]) => id));
  return near.size === 1 ? [...near][0]! : null;
}

const upper = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The things in what was typed. One plain word is a search, not a list: see `isTypedList`. */
export function typedList(text: string, items: NamedItem[]): TypedThing[] {
  const nameOf = (id: string) => items.find((i) => i.id === id)!.name;
  /** "aloo pyaaz doodh": every word is a thing. */
  const eachWord = (name: string) => {
    const inside = findItemsInText(name, items);
    return inside.length > 1 && inside.reduce((n, x) => n + x.matched.split(" ").length, 0) === normalizeName(name).split(" ").length ? inside : null;
  };
  const isItem = (name: string) => name.length > 1 && (itemForWord(name, items) !== null || eachWord(name) !== null);
  const out: TypedThing[] = [];
  const parts = plainNumbers(text).split(/[,;\n+]|\s(?:and|aur|और)\s/i).map((p) => p.trim().replace(/^(?:[-•*]|\d+[.)])\s+/, ""));
  for (const part of parts.flatMap((p) => perAmount(p, isItem))) {
    const { amount, packs, name, said } = amountOf(part, isItem);
    if (name.length < 2) continue;
    const id = itemForWord(name, items);
    const inside = id ? null : eachWord(name);
    if (inside) out.push(...inside.map((x, i) => ({ item_id: x.item, name: nameOf(x.item), amount: i ? null : amount, packs: i ? 1 : packs, said })));
    else out.push({ item_id: id, name: id ? nameOf(id) : upper(name), amount, packs, said });
  }
  return out.slice(0, TYPED_MOST);
}

/** Several things, or one with an amount ("2 kg aloo"). "Paneer" alone is somebody searching. */
export const isTypedList = (things: TypedThing[]) => things.length > 1 || Boolean(things[0]?.said);

/** Which pack, and how many of it, for what was typed. `fits`: Zepto's packs of that thing, best first. */
export function packFor<T extends Pick<Ranked, "pack" | "name">>(t: Pick<TypedThing, "amount" | "packs">, fits: T[]): { p: T; n: number } | null {
  const first = fits[0];
  if (!first) return null;
  const kind = t.amount && (Object.keys(t.amount)[0] as keyof Pack);
  if (!kind) return { p: first, n: t.packs };
  const want = t.amount![kind]!;
  const sized = fits.flatMap((p) => {
    const size = (parsePack(p.pack) ?? parsePack(p.name))?.[kind];
    return size ? [{ p, size }] : [];
  });
  const by = (ok: (size: number) => boolean) => sized.filter((s) => ok(s.size)).sort((a, b) => b.size - a.size)[0];
  // The very pack; else the biggest that adds up to it; else the biggest under it; else the smallest there is.
  const hit = sized.find((s) => s.size === want) ?? by((s) => s < want && want % s === 0) ?? by((s) => s < want) ?? [...sized].sort((a, b) => a.size - b.size)[0];
  return hit ? { p: hit.p, n: Math.min(20, Math.max(1, Math.ceil(want / hit.size))) } : { p: first, n: 1 };
}
