// The rule reader: understands short cook notes like "tamatar khatam, atta kam"
// or "2 kilo aloo aa gaya" with no AI call. Item names come from the catalog;
// the action words are a short list. Anything it cannot read is left for the AI.

import { findItemsInText, normalizeName, type NamedItem } from "../catalog/names.ts";

export type NoteAction = "out" | "running_out" | "some" | "plenty" | "bought" | "used_extra" | "spoiled";

export interface ReadChange {
  item_id: string;
  action: NoteAction;
  amount: number | null; // only for "bought", e.g. 2 from "2 kilo aloo aa gaya"
}

export interface Reading {
  changes: ReadChange[];
  /** Items named with no action word we could tie to them. */
  unclear_items: string[];
  /** True when the note had words we could not place, so the AI may read more. */
  leftover_words: boolean;
}

// Longest phrases first; matched on normalized words, so spelling and script vary freely.
const ACTION_WORDS: [string, NoteAction][] = [
  // Asking for a thing means it is needed: "capsicum chahiye", "maida mangwa do".
  // "Paneer nahi chahiye": not needed, so nothing is asked of the family.
  ["nahi chahiye", "plenty"],
  ["nahin chahiye", "plenty"],
  ["nahi chaiye", "plenty"],
  ["nai chahiye", "plenty"],
  ["mat lana", "plenty"],
  ["नहीं चाहिए", "plenty"],
  ["chahiye hai", "out"],
  ["chahiye", "out"],
  ["chaiye", "out"],
  ["chahie", "out"],
  ["mangwana hai", "out"],
  ["mangwa do", "out"],
  ["mangwa dena", "out"],
  ["mangwa dijiye", "out"],
  ["lana hai", "out"],
  ["le aana", "out"],
  ["चाहिए", "out"],
  ["khatam ho gaya", "out"],
  ["khatam ho gayi", "out"],
  ["khatam ho gaye", "out"],
  ["nahi bacha", "out"],
  ["nahi bachi", "out"],
  ["nahi hai", "out"],
  ["nahin hai", "out"],
  ["khatam", "out"],
  ["khatm", "out"],
  ["khattam", "out"],
  ["khali", "out"],
  ["finish", "out"],
  ["finished", "out"],
  ["over", "out"],
  ["ख़त्म", "out"],
  ["खत्म", "out"],
  ["खतम", "out"],
  ["नहीं है", "out"],
  ["ख़ाली", "out"],
  ["खाली", "out"],
  ["thoda bacha", "running_out"],
  ["thodi bachi", "running_out"],
  ["thoda sa", "running_out"],
  ["bas thoda", "running_out"],
  ["kam ho gaya", "running_out"],
  ["kam hai", "running_out"],
  ["kam", "running_out"],
  ["thoda", "running_out"],
  ["thodi", "running_out"],
  ["low on", "running_out"],
  ["low", "running_out"],
  ["running low", "running_out"],
  ["very little", "running_out"],
  ["little", "running_out"],
  ["less", "running_out"],
  ["not enough", "running_out"],
  ["not there", "out"],
  ["is not there", "out"],
  ["missing", "out"],
  ["empty", "out"],
  ["run out", "out"],
  ["ran out", "out"],
  ["out of", "out"],
  ["no", "out"],
  ["need", "out"],
  ["कम", "running_out"],
  ["थोड़ा", "running_out"],
  ["थोड़ी", "running_out"],
  ["bacha hai", "some"],
  ["bachi hai", "some"],
  ["aadha", "some"],
  ["half", "some"],
  ["आधा", "some"],
  ["बचा है", "some"],
  ["bahut hai", "plenty"],
  ["kaafi hai", "plenty"],
  ["bahut", "plenty"],
  ["kaafi", "plenty"],
  ["full", "plenty"],
  ["bhara", "plenty"],
  ["बहुत", "plenty"],
  ["काफ़ी", "plenty"],
  ["काफी", "plenty"],
  ["aa gaya", "bought"],
  ["aa gayi", "bought"],
  ["aa gaye", "bought"],
  ["le aayi", "bought"],
  ["le aaya", "bought"],
  ["le aaye", "bought"],
  ["laaye", "bought"],
  ["laya", "bought"],
  ["layi", "bought"],
  ["kharida", "bought"],
  ["kharid liya", "bought"],
  ["mangaya", "bought"],
  ["bought", "bought"],
  ["आ गया", "bought"],
  ["आ गई", "bought"],
  ["आ गए", "bought"],
  ["ले आई", "bought"],
  ["लाए", "bought"],
  ["zyada laga", "used_extra"],
  ["zyada lag gaya", "used_extra"],
  ["ज़्यादा लगा", "used_extra"],
  ["kharab ho gaya", "spoiled"],
  ["kharab ho gayi", "spoiled"],
  ["kharab", "spoiled"],
  ["sad gaya", "spoiled"],
  ["ख़राब", "spoiled"],
  ["खराब", "spoiled"],
];

// English words that name the action before the item: "no paneer", "need milk", "out of rice".
const BEFORE_ITEM = new Set(["no", "need", "out of", "low on"]);
const PHRASES = ACTION_WORDS.map(([p, a]) => ({ key: normalizeName(p).split(" ").filter(Boolean), action: a, before: BEFORE_ITEM.has(p) })).sort((x, y) => y.key.length - x.key.length);

const NUMBER_WORDS: Record<string, number> = { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, dozen: 12, darjan: 12, adha: 0.5, aadha: 0.5 };
const NUMBERS = new Map(Object.entries(NUMBER_WORDS).map(([w, n]) => [normalizeName(w), n]));
const UNIT_WORDS = new Set(["kilo", "kg", "kilogram", "litre", "liter", "ltr", "packet", "pack", "pkt", "dozen", "darjan", "gram", "g", "bunch", "gaddi", "piece", "pcs", "किलो", "लीटर", "पैकेट"].map(normalizeName));
// Joining words that carry no meaning on their own.
const FILLER = new Set(["aur", "or", "and", "bhi", "mein", "me", "ka", "ki", "ke", "hai", "ho", "gaya", "gayi", "the", "is", "sab", "aaj", "abhi", "और", "भी", "में", "है", "ji", "didi", "bhaiya", "please", "pls"].map(normalizeName));

function numberAt(words: string[], i: number): number | null {
  const w = words[i];
  if (!w) return null;
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  return NUMBERS.get(w) ?? null;
}

/** Find action phrases in a run of words. */
function actionsIn(words: string[]): { action: NoteAction; at: number; len: number; before: boolean }[] {
  const used = new Array(words.length).fill(false);
  const out: { action: NoteAction; at: number; len: number; before: boolean }[] = [];
  for (const { key, action, before } of PHRASES) {
    for (let i = 0; i + key.length <= words.length; i++) {
      if (used.slice(i, i + key.length).some(Boolean)) continue;
      if (key.every((k, j) => words[i + j] === k)) {
        for (let j = 0; j < key.length; j++) used[i + j] = true;
        out.push({ action, at: i, len: key.length, before });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function readNote(text: string, items: NamedItem[], homeNameWords: string[] = []): Reading {
  const words = normalizeName(text).split(" ").filter(Boolean);
  // English plurals: "tomatoes", "onions", "potatoes" name the same thing.
  const withPlurals = items.map((it) => ({ ...it, names: [...it.names, ...[it.name, ...it.names].filter((n) => /^[a-z]+$/i.test(n) && n.length > 2).flatMap((n) => [`${n}s`, `${n}es`])] }));
  // "Aloo gobi ke liye maida aur capsicum": what comes before "ke liye" says what it is for (a dish, a day), so only the things after it are read.
  const forAt = words.findIndex((w, i) => (w === "ke" || w === "k" || w === normalizeName("के")) && (words[i + 1] === "liye" || words[i + 1] === "lie" || words[i + 1] === normalizeName("लिए")));
  const found = findItemsInText(text, withPlurals).map((f) => ({ ...f, len: f.matched.split(" ").length })).filter((f) => forAt < 0 || f.at > forAt + 1);
  const actions = actionsIn(words);
  const covered = new Array(words.length).fill(false);
  if (forAt >= 0 && found.length) for (let j = 0; j <= forAt + 1; j++) covered[j] = true;
  for (const f of found) for (let j = 0; j < f.len; j++) covered[f.at + j] = true;
  for (const a of actions) for (let j = 0; j < a.len; j++) covered[a.at + j] = true;

  const changes: ReadChange[] = [];
  const unclear: string[] = [];
  let pendingGroup: { item_id: string; amount: number | null }[] = [];

  for (let k = 0; k < found.length; k++) {
    const f = found[k]!;
    const end = k + 1 < found.length ? found[k + 1]!.at : words.length;
    // An amount just before the item: "2 kilo aloo", "do packet doodh".
    let amount: number | null = null;
    let p = f.at - 1;
    if (p >= 0 && UNIT_WORDS.has(words[p]!)) {
      covered[p] = true;
      p--;
    }
    if (p >= 0 && numberAt(words, p) !== null && !covered[p]) {
      amount = numberAt(words, p);
      covered[p] = true;
    }
    if (words[f.at - 1] === normalizeName("dozen") || words[f.at - 1] === normalizeName("darjan")) amount = (amount ?? 1) * 12;
    // "no paneer", "need milk": the action said just before this item is for this item alone.
    const pre = actions.find((a) => a.before && a.at + a.len === f.at - (amount !== null ? 1 : 0));
    if (pre) {
      for (const g of pendingGroup) unclear.push(g.item_id);
      pendingGroup = [];
      changes.push({ item_id: f.item, action: pre.action, amount: null });
      continue;
    }
    // The action word after the item, before the next item; an English "before" word belongs to the next one.
    const act = actions.find((a) => a.at >= f.at + f.len && a.at < end && !(a.before && k + 1 < found.length && a.at + a.len === found[k + 1]!.at));
    pendingGroup.push({ item_id: f.item, amount });
    if (act) {
      for (const g of pendingGroup) changes.push({ item_id: g.item_id, action: act.action, amount: act.action === "bought" ? g.amount : null });
      pendingGroup = [];
    }
  }
  // "khatam: tamatar, pyaaz" — the action came first.
  if (pendingGroup.length) {
    const before = actions.filter((a) => found.length && a.at < found[0]!.at);
    if (before.length === 1) {
      for (const g of pendingGroup) changes.push({ item_id: g.item_id, action: before[0]!.action, amount: before[0]!.action === "bought" ? g.amount : null });
    } else if (forAt >= 0 && !actions.length) {
      // Things named for a dish with nothing else said are things she needs for it.
      for (const g of pendingGroup) changes.push({ item_id: g.item_id, action: "out", amount: null });
    } else {
      unclear.push(...pendingGroup.map((g) => g.item_id));
    }
  }

  const homeWords = new Set(homeNameWords.map(normalizeName));
  const leftover = words.some((w, i) => !covered[i] && !FILLER.has(w) && !homeWords.has(w) && !UNIT_WORDS.has(w) && numberAt(words, i) === null && w.length > 1);
  // The same item twice: the last thing she said wins.
  const last = new Map<string, ReadChange>();
  for (const c of changes) last.set(c.item_id, c);
  return { changes: [...last.values()], unclear_items: unclear, leftover_words: leftover };
}
