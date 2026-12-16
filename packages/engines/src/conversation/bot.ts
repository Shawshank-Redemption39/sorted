// The WhatsApp conversation, as one decision: facts in, replies and actions out.
// No database or WhatsApp code here; the plumbing gathers the facts and carries
// out what this returns. Every message names the home and fits on one screen.

import { whichHome, type CookHome } from "../mapping/whichHome.ts";
import type { NoteAction, ReadChange, Reading } from "../voice/ruleReader.ts";
import { parseQuick } from "./intents.ts";

export const QUESTION_LIFETIME_MS = 2 * 60 * 60 * 1000;

export type OpenQuestion =
  | { type: "join"; household_id: string; household_name: string; code: string; expires_at: string }
  | { type: "stock"; link_id: string; household_id: string; household_name: string; changes: ReadChange[]; message_id: string | null; expires_at: string }
  | { type: "which_home"; options: { number: number; link_id: string; household_id: string; name: string }[]; changes: ReadChange[]; message_id: string | null; expires_at: string }
  | { type: "leave"; household_ids: string[]; expires_at: string }
  | {
      type: "pick_meal";
      household_id: string;
      household_name: string;
      date: string;
      meal: "breakfast" | "lunch" | "dinner";
      day_word: string; // "aaj", "kal"
      options: { number: number; recipe_id: string; name: string }[];
      shown_id: string | null;
      expires_at: string;
    };

export interface BotHome extends CookHome {}

export interface BotFacts {
  cook: { id: string; name: string } | null; // null: a phone Sorted has never seen
  profile_name: string | null; // her WhatsApp name, for a first hello
  homes: BotHome[]; // active links only
  waiting_homes: string[]; // names of homes still to approve her
  open: OpenQuestion | null;
  text: string; // her message, or the voice note's transcript
  is_voice: boolean;
  message_id: string | null;
  now: Date;
  local_time: string; // "HH:MM" in India
  join: { status: "found"; household_id: string; name: string } | { status: "wrong_code" | "too_many_tries" } | null;
  reading: Reading | null; // the rule reader's result
  ai_reading: Reading | null; // filled on a second pass when the AI was asked
  ai_available: boolean;
  item_names: Record<string, string>; // item id -> the word she would use ("tamatar")
}

export type BotAction =
  | { type: "request_join"; code: string; name: string | null }
  | { type: "apply_stock"; link_id: string; household_id: string; changes: ReadChange[]; message_id: string | null }
  | { type: "mark_message"; message_id: string; confirmed: "yes" | "no" | "expired" }
  | { type: "send_link" }
  | { type: "leave_today"; household_ids: string[] }
  | { type: "home_menu"; household_id: string; household_name: string }
  | { type: "pick_meal"; household_id: string; household_name: string; day_word: string; date: string; meal: "breakfast" | "lunch" | "dinner"; recipe_id: string; name: string; shown_id: string | null };

export interface BotDecision {
  replies: string[];
  question: OpenQuestion | null | "keep";
  actions: BotAction[];
  needs_ai: boolean;
  household_id: string | null; // the home this message was about, when known
}

const ASK = "1 Haan · 2 Nahi";

const ACTION_TEXT: Record<NoteAction, string> = {
  out: "khatam",
  running_out: "kam",
  some: "thoda hai",
  plenty: "kaafi hai",
  bought: "aa gaya",
  used_extra: "zyada laga",
  spoiled: "kharab ho gaya",
};

export function describeChanges(changes: ReadChange[], names: Record<string, string>): string {
  return changes
    .map((c) => {
      const name = names[c.item_id] ?? c.item_id.replace(/_/g, " ");
      if (c.action === "bought" && c.amount) return `${c.amount} ${name} aa gaya`;
      return `${name} ${ACTION_TEXT[c.action]}`;
    })
    .join(", ");
}

export const MEAL_WORD: Record<"breakfast" | "lunch" | "dinner", string> = { breakfast: "nashte", lunch: "dopahar", dinner: "raat" };

/** "Mehta ghar: aaj raat ka khana abhi tay nahi hua. 1 Palak dal 2 Aloo gobi 3 Jeera aloo" */
export function pickMealQuestion(q: Pick<Extract<OpenQuestion, { type: "pick_meal" }>, "household_name" | "day_word" | "meal" | "options">, eaters?: number): string {
  const who = eaters ? ` (${eaters} log)` : "";
  return `*${q.household_name}*: ${q.day_word} ${MEAL_WORD[q.meal]} ka khana abhi tay nahi hua${who}.\nGhar mein jo saamaan hai, usse yeh ban sakta hai:\n${q.options.map((o) => `${o.number} ${o.name}`).join("\n")}\nNumber bhejiye.`;
}

export function pickedReply(a: { household_name: string; day_word: string; meal: "breakfast" | "lunch" | "dinner"; name: string }): string {
  return `Theek hai. *${a.household_name}*: ${a.day_word} ${MEAL_WORD[a.meal]} mein *${a.name}*. Ghar walon ko bata diya.`;
}

export const HELP_TEXT =
  "Ghar ka naam likhiye, jaise *Mehta ghar*, aur aaj ka menu mil jayega.\n\nKuch kharab ho gaya ho to bata dijiye, jaise \"paneer kharab ho gaya\".\n*link* likhein: apna Sorted page";

const FILLER = new Set(["menu", "ka", "ki", "ke", "aaj", "aj", "today", "kya", "hai", "h", "batao", "bataiye", "bata", "do", "dijiye", "please", "pls", "namaste", "hi", "hello", "ji", "for", "the", "what", "is", "khana", "kal"]);
const words = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** The home she named, when her message is just a home's name ("Mehta ghar", "mehta ka menu"). */
export function namedHome(text: string, homes: Pick<BotHome, "household_id" | "name">[]): Pick<BotHome, "household_id" | "name"> | null {
  const said = words(text);
  if (!said.length) return null;
  let best: { home: Pick<BotHome, "household_id" | "name">; score: number } | null = null;
  for (const h of homes) {
    const name = words(h.name);
    const core = name.filter((w) => !["ghar", "home", "house", "family", "ka", "ki", "ke"].includes(w));
    const key = core.length ? core : name;
    if (!key.every((w) => said.includes(w))) continue;
    const rest = said.filter((w) => !name.includes(w) && !FILLER.has(w));
    if (rest.length) continue; // more than a name: probably a note about the kitchen
    const score = name.filter((w) => said.includes(w)).length;
    if (!best || score > best.score) best = { home: h, score };
  }
  return best?.home ?? null;
}

export interface HomeMenu {
  name: string;
  status: string;
  paused_until: string | null;
  eaters: number;
  lines: string[];
  undecided: ("breakfast" | "lunch" | "dinner")[];
  missing: string[];
}

/** The reply to "Mehta ghar": today's menu, and whether everything is at home. */
export function homeMenuText(cookName: string, m: HomeMenu): string {
  const hi = `Namaste ${cookName}!`;
  if (m.status === "paused") {
    const until = m.paused_until ? new Date(m.paused_until + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
    return `${hi} *${m.name}* wale bahar hain${until ? `, ${until} tak` : ""}. Tab tak khana nahi banana.`;
  }
  const decided = m.lines.filter((l) => !l.endsWith("abhi tay nahi"));
  if (!decided.length) return `${hi} *${m.name}* ka aaj ka menu abhi tay nahi hua. Ghar walon ko bata diya hai.`;
  const body = m.lines.length === 1 ? ` ${m.lines[0]}` : `\n${m.lines.join("\n")}`;
  const stock = m.missing.length ? `Yeh abhi aana baaki hai: ${m.missing.map((x) => x.toLowerCase()).join(", ")}.` : "Saara samaan ghar par hai.";
  return `${hi} *${m.name}* ka aaj ka menu:${body}\n${stock}`;
}

const expires = (now: Date) => new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();
const decision = (d: Partial<BotDecision>): BotDecision => ({ replies: [], question: "keep", actions: [], needs_ai: false, household_id: null, ...d });

function readBack(f: BotFacts, home: BotHome, changes: ReadChange[]): BotDecision {
  const heard = f.is_voice ? "Maine suna" : "Maine samjha";
  return decision({
    replies: [`${heard}: *${home.name}* mein ${describeChanges(changes, f.item_names)}.\nSahi hai?\n${ASK}`],
    question: { type: "stock", link_id: home.link_id, household_id: home.household_id, household_name: home.name, changes, message_id: f.message_id, expires_at: expires(f.now) },
    household_id: home.household_id,
  });
}

function confirmStock(q: Extract<OpenQuestion, { type: "stock" }>): BotDecision {
  const toList = q.changes.some((c) => c.action === "out" || c.action === "running_out" || c.action === "spoiled");
  const actions: BotAction[] = [{ type: "apply_stock", link_id: q.link_id, household_id: q.household_id, changes: q.changes, message_id: q.message_id }];
  if (q.message_id) actions.push({ type: "mark_message", message_id: q.message_id, confirmed: "yes" });
  return decision({
    replies: [`Theek hai. ${q.household_name} ko bata diya${toList ? ", list mein daal diya" : ""}.`],
    question: null,
    actions,
    household_id: q.household_id,
  });
}

function stockFromNote(f: BotFacts): BotDecision {
  const reading = f.ai_reading ?? f.reading;
  const changes = reading?.changes ?? [];
  if (changes.length === 0 || (reading?.leftover_words && !f.ai_reading)) {
    if (f.ai_available && !f.ai_reading && f.text.trim()) return decision({ needs_ai: true });
  }
  if (changes.length === 0) {
    const unclear = reading?.unclear_items ?? [];
    if (unclear.length) {
      const n = f.item_names[unclear[0]!] ?? unclear[0]!;
      return decision({ replies: [`${n} ke baare mein kya batana tha? Jaise "${n} khatam" ya "${n} kam hai".`] });
    }
    return decision({ replies: [`Maaf kijiye, samajh nahi aaya.\n\n${HELP_TEXT}`] });
  }
  const open = f.open && f.open.type === "stock" ? f.open.link_id : null;
  const which = whichHome({ message: f.text, homes: f.homes, openConversationLinkId: open, now: f.local_time });
  if (which.kind === "no_homes") return decision({ replies: [notLinked(f)] });
  if (which.kind === "home") return readBack(f, f.homes.find((h) => h.link_id === which.link_id)!, changes);
  const options = which.options.map((o) => ({ ...o, household_id: f.homes.find((h) => h.link_id === o.link_id)!.household_id }));
  return decision({
    replies: [`Kaunse ghar ki baat hai?\n${options.map((o) => `${o.number} ${o.name}`).join("\n")}`],
    question: { type: "which_home", options, changes, message_id: f.message_id, expires_at: expires(f.now) },
  });
}

function notLinked(f: BotFacts): string {
  if (f.waiting_homes.length) return `${f.waiting_homes.join(", ")} ne abhi aapko joda nahi hai. Unke haan karte hi aapko yahin message aayega.`;
  return "Namaste! Main Sorted hoon. Ghar se judne ke liye ghar walon se unka code maangiye aur yahan bhejiye, jaise:\nJOIN KX7M42RD";
}

export function decide(f: BotFacts): BotDecision {
  const quick = parseQuick(f.text);
  const open = f.open && new Date(f.open.expires_at) > f.now ? f.open : null;
  const expiredStock = f.open && !open && f.open.type === "stock" && f.open.message_id;
  const expiredActions: BotAction[] = expiredStock ? [{ type: "mark_message", message_id: (f.open as { message_id: string }).message_id, confirmed: "expired" }] : [];
  const withExpired = (d: BotDecision): BotDecision => ({ ...d, actions: [...expiredActions, ...d.actions], question: d.question === "keep" && f.open && !open ? null : d.question });

  // Joining a home works from anywhere, even for a phone we have never seen.
  if (quick.kind === "join") {
    const j = f.join;
    if (!j || j.status === "wrong_code") return withExpired(decision({ replies: ["Yeh code kisi ghar ka nahi hai. Ghar walon se code dobara check karke bhejiye."] }));
    if (j.status !== "found") return withExpired(decision({ replies: ["Bahut baar galat code aaya. Ek ghante baad dobara bhejiye."] }));
    if (f.homes.some((h) => h.household_id === j.household_id)) return withExpired(decision({ replies: [`Aap pehle se *${j.name}* se judi hain.`] }));
    const who = f.cook?.name && f.cook.name !== "Cook" ? f.cook.name : f.profile_name;
    return withExpired(
      decision({
        replies: [`Namaste${who ? ` ${who} ji` : ""}. Aap *${j.name}* se judna chahti hain?\n${ASK}`],
        question: { type: "join", household_id: j.household_id, household_name: j.name, code: quick.code, expires_at: expires(f.now) },
      }),
    );
  }

  const yes = quick.kind === "yes" || (quick.kind === "number" && quick.n === 1);
  const no = quick.kind === "no" || (quick.kind === "number" && quick.n === 2);

  if (open) {
    if (open.type === "pick_meal") {
      const pick = quick.kind === "number" ? open.options.find((o) => o.number === quick.n) : undefined;
      if (pick)
        return decision({
          // The reply comes after saving: the family may have picked in the meantime.
          question: null,
          actions: [{ type: "pick_meal", household_id: open.household_id, household_name: open.household_name, day_word: open.day_word, date: open.date, meal: open.meal, recipe_id: pick.recipe_id, name: pick.name, shown_id: open.shown_id }],
          household_id: open.household_id,
        });
      if (quick.kind === "number") return decision({ replies: [pickMealQuestion(open)] });
      if (quick.kind === "no") return decision({ replies: ["Theek hai. Ghar mein jo hai, usse kuch bana lijiye."], question: null, household_id: open.household_id });
    }
    if (open.type === "join") {
      if (yes)
        return decision({
          replies: [`Theek hai. *${open.household_name}* ko bata diya. Unke haan karte hi aapko yahin message aayega.`],
          question: null,
          actions: [{ type: "request_join", code: open.code, name: f.cook?.name && f.cook.name !== "Cook" ? null : f.profile_name }],
        });
      if (no) return decision({ replies: ["Theek hai, nahi joda."], question: null });
    }
    if (open.type === "stock") {
      if (yes) return confirmStock(open);
      if (no)
        return decision({
          replies: ["Theek hai, kuch nahi badla. Dobara bolkar ya likhkar bhejiye."],
          question: null,
          actions: open.message_id ? [{ type: "mark_message", message_id: open.message_id, confirmed: "no" }] : [],
          household_id: open.household_id,
        });
    }
    if (open.type === "which_home" && quick.kind === "number") {
      const pick = open.options.find((o) => o.number === quick.n);
      const home = pick && f.homes.find((h) => h.link_id === pick.link_id);
      if (!home) return decision({ replies: [`Kaunse ghar ki baat hai? Number bhejiye:\n${open.options.map((o) => `${o.number} ${o.name}`).join("\n")}`] });
      return readBack({ ...f, message_id: open.message_id }, home, open.changes);
    }
    if (open.type === "leave") {
      if (yes)
        return decision({
          replies: ["Theek hai, ghar walon ko bata diya. Kal milte hain."],
          question: null,
          actions: [{ type: "leave_today", household_ids: open.household_ids }],
        });
      if (no) return decision({ replies: ["Theek hai."], question: null });
    }
  }

  if (!f.cook || f.homes.length === 0) return withExpired(decision({ replies: [notLinked(f)] }));

  const named = namedHome(f.text, f.homes);
  if (named) return withExpired(decision({ actions: [{ type: "home_menu", household_id: named.household_id, household_name: named.name }], household_id: named.household_id }));

  switch (quick.kind) {
    case "menu": {
      if (f.homes.length === 1) {
        const h = f.homes[0]!;
        return withExpired(decision({ actions: [{ type: "home_menu", household_id: h.household_id, household_name: h.name }], household_id: h.household_id }));
      }
      return withExpired(decision({ replies: [`Kaunse ghar ka menu? Ghar ka naam likhiye:\n${f.homes.map((h) => `• ${h.name}`).join("\n")}`] }));
    }
    case "link":
      return withExpired(decision({ actions: [{ type: "send_link" }] }));
    case "help":
      return withExpired(decision({ replies: [`Namaste ${f.cook.name} ji.\n\n${HELP_TEXT}`] }));
    case "leave_day": {
      const ids = f.homes.map((h) => h.household_id);
      return withExpired(
        decision({
          replies: [`Aaj chhutti? ${f.homes.map((h) => h.name).join(", ")} ko bata dein?\n${ASK}`],
          question: { type: "leave", household_ids: ids, expires_at: expires(f.now) },
        }),
      );
    }
    case "yes":
    case "no":
    case "number":
      return withExpired(decision({ replies: [`Kis baare mein? Abhi koi sawaal khula nahi hai.\n\n${HELP_TEXT}`] }));
    default:
      return withExpired(stockFromNote(f));
  }
}
