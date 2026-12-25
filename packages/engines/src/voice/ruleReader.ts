// One note, read: its parts from the engine (understand.ts), and the same news as plain changes per
// item for whoever only needs the stock ("2 kilo aloo aa gaya" is potato, bought, 2).

import type { NamedItem } from "../catalog/names.ts";
import { understand, type Part } from "./understand.ts";

export type NoteAction = "out" | "running_out" | "some" | "plenty" | "bought" | "used_extra" | "spoiled";

export interface ReadChange {
  item_id: string;
  action: NoteAction;
  amount: number | null; // only for "bought", e.g. 2 from "2 kilo aloo aa gaya"
}

export interface Reading {
  /** Everything the note says, part by part. */
  parts: Part[];
  changes: ReadChange[];
  /** Items named with nothing said about them. */
  unclear_items: string[];
  /** True when some words were not understood. */
  leftover_words: boolean;
}

export function readNote(text: string, items: NamedItem[], homeNameWords: string[] = []): Reading {
  const parts = understand(text, items, homeNameWords);
  const changes: ReadChange[] = [];
  const unclear_items: string[] = [];
  for (const p of parts) {
    if (p.k !== "item") continue;
    if (p.status === "bare") unclear_items.push(p.item_id);
    // "Aloo hai" says it is there, not how much: no change.
    else if (p.status !== "have") changes.push({ item_id: p.item_id, action: p.status === "low" ? "running_out" : p.status, amount: p.status === "bought" ? p.amount : null });
  }
  return { parts, changes, unclear_items, leftover_words: parts.some((p) => p.k === "thing" || p.k === "tell" || p.k === "question") };
}
