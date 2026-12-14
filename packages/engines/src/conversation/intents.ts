// Simple replies skip the AI: JOIN codes, numbers, haan/nahi, menu, link, chhutti.
import { extractJoinCode } from "../mapping/houseCode.ts";

export type QuickIntent =
  | { kind: "join"; code: string }
  | { kind: "number"; n: number }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "menu" }
  | { kind: "link" }
  | { kind: "leave_day" }
  | { kind: "help" }
  | { kind: "free" };

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const YES = new Set(["haan", "han", "ha", "haa", "haan ji", "ji haan", "ji han", "ji", "yes", "y", "ok", "okay", "theek", "theek hai", "thik hai", "thik", "sahi", "sahi hai", "bilkul", "हाँ", "हां", "हा", "जी", "जी हाँ", "सही", "सही है", "ठीक है", "👍", "✅"]);
const NO = new Set(["nahi", "nahin", "nai", "na", "no", "n", "galat", "galat hai", "नहीं", "नही", "ना", "गलत", "👎", "❌"]);
const MENU = new Set(["menu", "aaj ka menu", "aaj kya banana hai", "kya banana hai", "मेनू", "मेन्यू", "आज का मेनू"]);
const LINK = new Set(["link", "app", "page", "लिंक"]);
const LEAVE = new Set(["chhutti", "chutti", "chhuti", "aaj chhutti", "aaj chutti", "leave", "aaj nahi aaungi", "aaj nahi aaunga", "छुट्टी", "आज छुट्टी"]);
const HELP = new Set(["help", "madad", "hi", "hello", "hii", "namaste", "namaskar", "नमस्ते", "?", "मदद"]);

export function parseQuick(text: string): QuickIntent {
  const code = extractJoinCode(text.trim());
  if (code) return { kind: "join", code };
  const t = clean(text);
  if (/^[1-9]$/.test(t)) return { kind: "number", n: Number(t) };
  if (YES.has(t)) return { kind: "yes" };
  if (NO.has(t)) return { kind: "no" };
  if (MENU.has(t)) return { kind: "menu" };
  if (LINK.has(t)) return { kind: "link" };
  if (LEAVE.has(t)) return { kind: "leave_day" };
  if (HELP.has(t)) return { kind: "help" };
  return { kind: "free" };
}
