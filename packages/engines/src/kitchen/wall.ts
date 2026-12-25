// "What's finished at home?": the dozen foods this home is most likely to say yes to. What Sorted
// thinks is running out comes first, then what the home cooks with, filled up with the things every
// kitchen buys week after week. Pure.
import type { HomeDiet } from "../../../shared/src/index.ts";
import { buySoon, kitchenKey, stockNow, type KitchenFacts } from "./stock.ts";

export interface WallItem {
  key: string;
  item_id: string | null;
  name: string;
}

/** Bought again and again in most homes, most often first. */
const STAPLES = ["milk", "onion", "tomato", "potato", "bread", "egg", "curd", "atta", "rice", "toor_dal", "cooking_oil", "banana", "green_chilli", "coriander_leaves"];
const CORE = 8; // the first ones, which nearly every home has
const NOT_FOR: Record<HomeDiet, string[]> = { nonveg: [], egg: [], veg: ["egg"], jain: ["egg", "onion", "potato"] };

export function likelyFinished(k: KitchenFacts, items: { id: string; name: string }[], home: { diet?: HomeDiet; no_onion_garlic?: boolean }, now: Date, skip: ReadonlySet<string>, most = 12): WallItem[] {
  const names = new Map(items.map((i) => [i.id, i.name]));
  const everyday = new Set(k.items.filter((i) => i.everyday).map((i) => i.id));
  const found = new Map<string, WallItem & { score: number }>();
  const add = (x: { item_id: string | null; name: string }, score: number) => {
    const key = kitchenKey(x);
    const have = found.get(key);
    if (have) have.score += score;
    else found.set(key, { key, item_id: x.item_id, name: (x.item_id && names.get(x.item_id)) || x.name, score });
  };
  const no = new Set([...NOT_FOR[home.diet ?? "nonveg"], ...(home.no_onion_garlic ? ["onion"] : [])]);
  STAPLES.forEach((id, n) => !no.has(id) && names.has(id) && add({ item_id: id, name: names.get(id)! }, n < CORE ? 2 : 1));
  for (const s of buySoon(k, now)) add({ item_id: names.has(s.key) ? s.key : null, name: s.name }, 4);
  // What the home cooks with and buys: once counts a little, often counts as much as a staple.
  const times = new Map<string, { item_id: string | null; name: string; n: number }>();
  for (const x of [...k.needs, ...k.events]) {
    if (x.item_id && everyday.has(x.item_id)) continue; // salt, haldi
    const t = times.get(kitchenKey(x));
    if (t) t.n++;
    else times.set(kitchenKey(x), { item_id: x.item_id, name: x.name, n: 1 });
  }
  for (const t of times.values()) add(t, t.n >= 3 ? 2 : 1);
  // What came in lately and is still there goes last: nobody has finished yesterday's potatoes.
  const soon = new Set(buySoon(k, now).map((s) => s.key));
  for (const s of stockNow(k, now)) if (s.status === "have" && !soon.has(s.key) && found.has(s.key)) found.get(s.key)!.score -= 20;
  // Same score: as they came, so the wall looks the same each time.
  return [...found.values()].filter((x) => !skip.has(x.key)).sort((a, b) => b.score - a.score).slice(0, most).map(({ score: _s, ...x }) => x);
}
