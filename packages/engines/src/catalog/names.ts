// Item names in every language. Each item is stored under all its names
// (English, Hindi in both scripts, regional), and every lookup goes through
// the same tidy-up so "Tamaatar", "tamatar" and "टमाटर" all find tomato.

/** Tidy a word the way the voice engine will: lower case, no accents or punctuation, common spelling drift removed. */
export function normalizeName(input: string): string {
  let s = input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[।॥.,!?;:'"()\[\]{}]/g, " ") // Hindi full stops too
    .replace(/\s+/g, " ")
    .trim();
  // Roman-script Hindi is spelled many ways; fold the usual variations.
  if (/[a-z]/.test(s)) {
    s = s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/aa/g, "a")
      .replace(/ee/g, "i")
      .replace(/oo/g, "u")
      .replace(/iy(?=[aeiou])/g, "i") // dhaniya, dhania
      .replace(/w/g, "v")
      .replace(/z/g, "j")
      .replace(/ph/g, "f")
      .replace(/([bcdfghjklmnpqrstvxy])h/g, "$1") // dh->d, kh->k, bh->b
      .replace(/(.)\1+/g, "$1"); // doubled letters
  } else {
    // Devanagari: drop nukta and chandrabindu/anusvara differences.
    s = s.replace(/़/g, "").replace(/ँ/g, "ं");
  }
  return s;
}

export interface NamedItem {
  id: string;
  name: string;
  names: string[];
}

export interface NameIndex {
  lookup(word: string): string | null;
  /** Names that point to more than one item. Must be empty for a valid catalog. */
  clashes: { name: string; items: string[] }[];
  size: number;
}

export function buildNameIndex(items: NamedItem[]): NameIndex {
  const map = new Map<string, Set<string>>();
  for (const item of items) {
    for (const n of [item.id.replace(/_/g, " "), item.name, ...item.names]) {
      const key = normalizeName(n);
      if (!key) continue;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(item.id);
    }
  }
  const clashes = [...map.entries()]
    .filter(([, ids]) => ids.size > 1)
    .map(([name, ids]) => ({ name, items: [...ids].sort() }));
  return {
    lookup(word: string) {
      const ids = map.get(normalizeName(word));
      return ids && ids.size === 1 ? [...ids][0]! : null;
    },
    clashes,
    size: map.size,
  };
}

/**
 * Find every item named in a sentence, longest names first so "hari mirch"
 * wins over "mirch". Returns item ids in the order they appear.
 */
export function findItemsInText(text: string, items: NamedItem[]): { item: string; at: number; matched: string }[] {
  const words = normalizeName(text).split(" ");
  const names: { key: string[]; item: string }[] = [];
  for (const item of items) {
    for (const n of [item.id.replace(/_/g, " "), item.name, ...item.names]) {
      const key = normalizeName(n).split(" ").filter(Boolean);
      if (key.length) names.push({ key, item: item.id });
    }
  }
  names.sort((a, b) => b.key.length - a.key.length);
  const used = new Array(words.length).fill(false);
  const found: { item: string; at: number; matched: string }[] = [];
  for (const { key, item } of names) {
    for (let i = 0; i + key.length <= words.length; i++) {
      if (used.slice(i, i + key.length).some(Boolean)) continue;
      if (key.every((k, j) => words[i + j] === k)) {
        for (let j = 0; j < key.length; j++) used[i + j] = true;
        found.push({ item, at: i, matched: key.join(" ") });
      }
    }
  }
  return found.sort((a, b) => a.at - b.at);
}
