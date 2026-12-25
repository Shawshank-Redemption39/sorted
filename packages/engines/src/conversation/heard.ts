// What one note adds up to: the parts the engine read (voice/understand.ts), sorted into what the
// conversation can act on. Nothing here knows the question that is open; cook.ts decides that.

import { addDays } from "../days/days.ts";
import type { DayRef, OneDay, ItemStatus, Part, ThingHint } from "../voice/understand.ts";
import type { IsoDate, Meal } from "../../../shared/src/index.ts";

export interface UnclearThing {
  hint: ThingHint;
  status: "out" | "low";
  words: string;
  /** A name nobody knows, maybe misheard: the nearest-sounding things are offered. */
  unknown?: boolean;
}

export interface Heard {
  items: { item_id: string; status: ItemStatus }[];
  /** Something is missing, and it isn't clear what. */
  things: UnclearThing[];
  /** "Kuch kam hai", "ghar mein kuch nahi hai": something is missing and nothing is named. */
  something: boolean;
  all_there: boolean;
  yes: boolean;
  no: boolean;
  wait: boolean;
  menu: boolean;
  explain: boolean;
  /** Friendly talk, with at most a yes beside it. */
  chat: boolean;
  started: boolean;
  cooked: { meal: Meal | null } | null;
  not_yet: boolean;
  leave: { days: DayRef[]; span: number | null } | null;
  /** She can't read, or asked for voice or for writing. */
  prefers: "voice" | "text" | null;
  /** She says she is coming today. */
  coming: boolean;
  /** Her own words for the family: gas, guests, a question, anything the engine can't act on. */
  tell: string[];
  /** The note says something about the home, more than its name or a greeting. */
  says: boolean;
}

export function hear(parts: Part[]): Heard {
  const h: Heard = { items: [], things: [], something: false, all_there: false, yes: false, no: false, wait: false, menu: false, explain: false, chat: false, started: false, cooked: null, not_yet: false, leave: null, prefers: null, coming: false, tell: [], says: false };
  let sure = false;
  for (const p of parts) {
    switch (p.k) {
      case "item":
        h.items.push({ item_id: p.item_id, status: p.status });
        break;
      case "thing":
        if (p.hint === "all") h.something = true;
        else h.things.push({ hint: p.hint, status: p.status, words: p.words, ...(p.unknown ? { unknown: true } : {}) });
        break;
      case "cooked":
        h.cooked = { meal: p.meal ?? h.cooked?.meal ?? null };
        break;
      case "leave":
        h.leave = { days: [...(h.leave?.days ?? []), ...p.days], span: p.span ?? h.leave?.span ?? null };
        break;
      case "amounts":
        h.menu = true;
        break;
      case "not_yet":
        h.not_yet = true;
        h.tell.push(p.words);
        break;
      // Voice replies aren't built yet: until then the family is told.
      case "prefers":
        sure = true;
        h.prefers = p.how;
        h.tell.push(p.words);
        break;
      case "coming":
        sure = true;
        h.coming = true;
        h.tell.push(p.words);
        break;
      case "makes":
      case "question":
        sure = true;
        h.tell.push(p.words);
        break;
      case "tell":
        sure ||= p.sure;
        h.tell.push(p.words);
        break;
      default:
        h[p.k] = true;
    }
  }
  // "Masale nahi hain, haldi nahi hai": the second says which.
  const gone = h.items.filter((i) => i.status === "out" || i.status === "low").map((i) => i.item_id);
  h.things = h.things.filter((t) => !((t.hint === "masala" || t.hint === "veg" || t.hint === "dal") && COULD_BE[t.hint].some((id) => gone.includes(id))));
  // "Paneer nahi hai to kya banau": the menu doesn't answer that, the family does.
  const ask = parts.find((p) => p.k === "menu" && p.words) as { words?: string } | undefined;
  if (ask && (h.things.length || h.items.some((i) => i.status === "out" || i.status === "low"))) h.tell.push(ask.words!);
  h.says = sure || h.items.some((i) => i.status !== "bare") || h.things.length > 0 || h.something || !!h.leave || !!h.cooked || h.started || h.all_there;
  return h;
}

/** The days a leave is for, today or later: "parso", "Friday", "25 tarikh", "3 din" (from tomorrow when she names no day). */
export function leaveDates(leave: { days: DayRef[]; span: number | null }, today: IsoDate): IsoDate[] {
  const weekday = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const out = new Set<IsoDate>();
  /** The first such day, from `start` on. */
  const find = (r: OneDay, start: IsoDate): IsoDate | null => {
    if ("add" in r) return addDays(today, r.add);
    if ("weekday" in r) return addDays(start, (r.weekday - weekday(start) + 7) % 7);
    for (let i = 0; i < 62; i++) if (Number(addDays(start, i).slice(8)) === r.date) return addDays(start, i);
    return null;
  };
  for (const r of leave.days) {
    const a = find("from" in r ? r.from : r, today);
    if (!a) continue;
    out.add(a);
    const b = "from" in r ? find(r.to, a) : null;
    for (let i = 1; b && i < 31 && addDays(a, i) <= b; i++) out.add(addDays(a, i));
  }
  if (leave.span) {
    const from = [...out].sort()[0] ?? addDays(today, 1);
    for (let i = 0; i < Math.min(leave.span, 31); i++) out.add(addDays(from, i));
  }
  if (!out.size) out.add(today);
  return [...out].sort();
}

/** What an unnamed thing can be. Only things in this home's food are offered first; see cook.ts. */
export const COULD_BE: Record<Exclude<ThingHint, null | "all">, string[]> = {
  green: ["coriander_leaves", "green_chilli", "mint", "curry_leaves", "spinach", "fenugreek_leaves", "capsicum", "green_peas", "french_beans", "okra"],
  leaf: ["coriander_leaves", "curry_leaves", "mint", "fenugreek_leaves", "kasuri_methi", "bay_leaf", "spinach"],
  white: ["salt", "sugar", "maida", "rice_flour", "baking_soda", "curd", "coconut"],
  powder: ["red_chilli_powder", "turmeric", "coriander_powder", "jeera_powder", "garam_masala", "amchur", "baking_soda"],
  red: ["tomato", "red_chilli_powder", "dry_red_chilli", "carrot", "beetroot"],
  yellow: ["turmeric", "moong_dal", "toor_dal", "lemon"],
  black: ["black_pepper", "kala_chana", "mustard_seeds", "whole_urad"],
  round: ["potato", "onion", "tomato", "tindora", "cabbage", "lemon"],
  masala: ["garam_masala", "red_chilli_powder", "turmeric", "coriander_powder", "kitchen_king", "chole_masala", "pav_bhaji_masala", "sambar_powder", "chaat_masala", "jeera_powder", "whole_spices"],
  chilli: ["green_chilli", "red_chilli_powder", "dry_red_chilli", "kashmiri_chilli"],
  dal: ["toor_dal", "moong_dal", "masoor_dal", "chana_dal", "urad_dal", "whole_moong", "whole_masoor", "whole_urad", "chilka_moong"],
  kaddu: ["pumpkin", "bottle_gourd"],
  nenua: ["ridge_gourd", "bottle_gourd"],
  veg: ["okra", "cauliflower", "cabbage", "brinjal", "bottle_gourd", "ridge_gourd", "bitter_gourd", "french_beans", "capsicum", "carrot", "green_peas", "spinach", "potato", "tindora", "parwal", "pumpkin", "radish"],
};
