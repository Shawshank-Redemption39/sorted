// The cook's side of the daily conversation, as plain rules: facts in, replies and actions out.
//
// Every visit is one message (the redesign of 21 December):
//   1. "Aaj lunch": what to make for this visit's meal, with every ingredient and roughly how much.
//   2. "Kal lunch ke liye": the same meal on the next cooking day, with every ingredient.
//   3. One question for both: "Aaj aur kal ka sab saamaan ghar mein hai?" Buttons: Haan ji, Kuch kam hai.
// A cook who comes twice a day gets lunch in full on the first visit and dinner on the second; the
// other visit's meal is one line. Whenever she sends the home's name, every meal of today (made or
// not) and of the next cooking day is in the reply. A meal of today that should be ready by now and
// isn't marked is asked about first: "Aaj ka lunch ban gaya?"
// What she says is missing, by text or voice, goes on the list at once for the day that needs it
// first (today's cooking or the next day's), her reply names each thing, and the family is told
// the same minute. The 7 pm Zepto cart picks it up. Sorted asks at most two questions per visit. It
// writes first in two cases only, once each: "have you reached the home?" 15 minutes after the usual
// time (arrivalAsk), and one reminder when a read-back got no answer (reminder).
//
// Cook words are Roman-script Hinglish, short, sweet and respectful ("ji", "aap", please and
// thank you, never an order and never blame), and every message names the home.

import type { HomeFacts, Ingredient, IsoDate, Made, Meal, MealRow, Missing } from "../../../shared/src/index.ts";
import { addDays, atIst, dayName, hindiDay, hindiDayName, isCookDay, ist, mealWord, neededBy, nextCookingDay, whenLabel } from "../days/days.ts";
import { askCookedAt, cookPresent, ingredientsOf, isLocked, listWords, mealsOfDay, missingForDay, nextDay, rowsForMeal } from "../meals/meals.ts";
import { peopleFor } from "../family/week.ts";
import { whichHome, type CookHome } from "../mapping/whichHome.ts";
import { dishWithIngredients } from "../meals/amounts.ts";
import type { Reading } from "../voice/ruleReader.ts";
import { COULD_BE, hear, leaveDates, type Heard, type UnclearThing } from "./heard.ts";
import { saysComing, saysFound, saysLeaveIt, saysHere, soundsNearest, soundsSame } from "../voice/understand.ts";
import { pronouns } from "../words/pronouns.ts";
import { dishesToConfirm, isEverydaySide } from "../meals/home.ts";
import { waWords, type WaWords } from "../words/cookWhatsApp.ts";

export const QUESTION_LIFETIME_MS = 3 * 3600_000;
export const CONSENT_VERSION = "poc-2";
/** When a question was asked. The ones that can be answered until the day ends keep their own time. */
const askedAt = (q: { expires_at: string; asked_at?: string }) => (q.asked_at ? Date.parse(q.asked_at) : Date.parse(q.expires_at) - QUESTION_LIFETIME_MS);
/** Answerable until the day ends, and never for less than the usual three hours. */
const tillTonight = (now: Date) => new Date(Math.max(atIst(addDays(ist(now).date, 1), "00:00").getTime(), now.getTime() + QUESTION_LIFETIME_MS)).toISOString();
/** Where the one-time app link goes in a reply. The bot's plumbing fills it in after making the link. */
export const LOGIN_LINK_SLOT = "{{login_link}}";
/** Where she did it, for what the family is told. */
export type Via = "whatsapp" | "app";

type Question =
  | { type: "consent"; household_ids?: string[]; expires_at: string; then_login?: boolean } // no list: every home she hasn't said Haan for; then_login: she asked for the app link first
  | { type: "which_home"; options: { number: number; household_id: string; name: string }[]; note?: { text: string; reading: Reading; voice: boolean }; expires_at: string } // note: what she said before naming the home
  // date: the next cooking day being checked (null: only today's); today: this visit's meals, checked too.
  | { type: "check"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at: string }
  // picked: what she has already tapped in the list, so it isn't offered again.
  | { type: "what_missing"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; tries: number; picked?: string[]; expires_at: string }
  // chain: when the first of a run of read-backs was asked, so the reminder comes once for all of them.
  // Her missing things read back once ("Sahi hai ji?"); only her Haan sends them to the family.
  | { type: "confirm_missing"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; missing: Missing[]; after?: DishesLeft; for?: MealFor; also?: AlsoSaid; asked_at?: string; chain?: string; expires_at: string }
  // "Woh hari wali cheez nahi hai": which thing? One question with the likeliest two as buttons, then her words go to the family.
  | { type: "which_item"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; things: UnclearThing[]; options: { item_id: string; name: string }[]; typed?: boolean; missing: Missing[]; after?: DishesLeft; for?: MealFor; also?: AlsoSaid; expires_at: string }
  | { type: "confirm_leave"; date: IsoDate; dates?: IsoDate[]; household_ids: string[]; expires_at: string }
  // "Aaj ka lunch ban gaya?", one meal at a time (the first of meal_ids). check: the ingredients question that comes after it.
  | { type: "confirm_cooked"; household_id: string; meal_ids: string[]; check: Extract<OpenQuestion, { type: "check" }> | null; expires_at: string }
  // A voice note the bot couldn't match to items: what it heard is read back before it goes to the family. back: the question it interrupted.
  | { type: "confirm_note"; household_id: string; words: string; title: string; back: OpenQuestion | null; expires_at: string }
  // A garbled voice note: she is asked to say it once more. back: the question it interrupted.
  | { type: "say_again"; household_id: string; back: OpenQuestion | null; expires_at: string }
  // "Have you reached the home?", for the day it was asked.
  | { type: "arrived"; household_id: string; date: IsoDate; asked_at: string; expires_at: string }
  // Every dish by name in one message (together); after "Samajh nahi aaya" one at a time: the first of `queue` is the one asked. explained: its description was already sent once. done: how many she said yes to.
  | { type: "confirm_dish"; household_id: string; queue: DishAsked[]; together?: boolean; explained?: boolean; done?: number; expires_at: string };

/** A read-back still without her answer. */
type ReadBack = Extract<Question, { type: "confirm_missing" }>;
/** waiting: read-backs she was called away from, by a day off or another home. Each is asked again when this question is done. */
export type OpenQuestion = Question & { waiting?: ReadBack[] };

/** The rest of a note about missing things: words for the family, and days off. Both go only after her Haan. */
export type AlsoSaid = { note?: string; leave?: IsoDate[] };
/** One dish in the queue. name: the dish as it was when queued, so a yes never lands on a dish the family changed since. */
export type DishAsked = { meal_id: string; position: number; name?: string };
/** "Aloo gobi ke liye maida": the planned meal her note named, so the things go on the list for that day and meal. */
export type MealFor = { date: IsoDate; meal_id: string };
/** The dish questions a note about missing things interrupted: they go on once the note is settled. */
export type DishesLeft = { queue: DishAsked[]; done: number; together?: boolean };

/** Today's meals in a check: what she has to cook now. */
export interface TodayCheck {
  date: IsoDate;
  meal_ids: string[];
}

export interface CookInput {
  cook: { id: string; stopped?: boolean } | null; // stopped: she wrote Stop, so nothing goes to her first
  homes: HomeFacts[]; // her active homes, each with its full facts (each home's name for her and her Haan are in home.cook)
  open: OpenQuestion | null;
  last_home: { household_id: string; at: string } | null;
  text: string;
  now: Date;
  reading: Reading; // the engine's understanding of the text
  /** The text came from a voice note, for what the family is told when her words are passed on. */
  voice?: boolean;
  /** The short welcome video in each WhatsApp language, once there is one. Sent once, after her first Haan. */
  welcome_video?: Partial<Record<WaWords["lang"], string>>;
}

export interface Out {
  household_id: string | null;
  body: string;
  buttons?: string[]; // up to 3 reply buttons, 20 characters each
  video?: string; // the address of a short video that plays in the chat, with the body as its caption
  list?: PickList; // a button that opens a list she taps one row of (WhatsApp allows 10 rows in all)
}

/** A WhatsApp list: "Saamaan chuniye" opens each dish's ingredients. */
export interface PickList {
  button: string;
  sections: { title: string; rows: { id: string; title: string; description?: string }[] }[];
}

/** The id a tapped row comes back with: "sorted:miss:paneer", or "sorted:done" for "Bas, itna hi". */
export const PICK_PREFIX = "sorted:miss:";
export const PICK_DONE = "sorted:done";
/** "sorted:swap:<today's meal id>:<later meal id>": the later meal whose dishes she made in place of today's. "sorted:swap:none": something not on the plan. */
export const SWAP_PREFIX = "sorted:swap:";

export type CookAction =
  | { type: "consent"; household_ids: string[] }
  | { type: "menu_given"; household_id: string; meal_ids: string[] }
  | { type: "check_sent"; household_id: string; meal_ids: string[] }
  | { type: "check_answer"; household_id: string; date: IsoDate; meal_ids: string[]; missing: (Missing & { for_meals: string[] })[]; needed_by: string | null }
  | { type: "report_missing"; household_id: string; date: IsoDate; missing: (Missing & { for_meals: string[] })[] }
  | { type: "started"; household_id: string; meal_ids: string[] }
  | { type: "cooked"; household_id: string; meal_ids: string[]; made?: { meal_id: string; position: number; made: Made }[] }
  // She made a later meal's dishes today: the two meals change places (today_id: today's meal, other_id: the later one).
  | { type: "swap"; household_id: string; today_id: string; other_id: string }
  // Her yes to one dish by name.
  | { type: "dish_confirmed"; household_id: string; meal_id: string; position: number }
  | { type: "leave"; household_ids: string[]; date: IsoDate }
  // "Mujhe message mat bhejo", STOP: the bot no longer writes first; it still answers.
  | { type: "no_asking" }
  | { type: "asking_ok" }
  | { type: "login_link" } // make her a one-time link; it replaces LOGIN_LINK_SLOT in the reply
  | { type: "event"; household_id: string; kind: string; title: string; body: string | null; dedupe: string | null }
  | { type: "last_home"; household_id: string }
  | { type: "language"; language: "en" | "hinglish" }; // her own choice of WhatsApp language

export interface CookDecision {
  replies: Out[];
  actions: CookAction[];
  /** The question now waiting for her answer; "keep" leaves the current one as it is. */
  question: OpenQuestion | null | "keep";
  household_id: string | null; // the home this message was about, for the message log
  /** A read-back this message called her away from. */
  waiting?: ReadBack;
}

// ---------- Her words ----------

export type CookIntent =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "all_there" }
  | { kind: "something_missing" }
  | { kind: "started" }
  | { kind: "cooked"; meal?: Meal | null }
  | { kind: "ran_out" }
  | { kind: "not_clear" }
  | { kind: "made_other" } // she cooked something other than today's menu
  | { kind: "swap"; today_id: string | null; meal_id: string | null } // the row she tapped: the later meal she made today, or none of them // she doesn't know which dish is meant
  | { kind: "leave"; when: "today" | "tomorrow" }
  | { kind: "wait" } // "ruko, dekh ke batati hoon"
  | { kind: "menu" }
  | { kind: "login" }
  | { kind: "number"; n: number }
  | { kind: "thanks" }
  | { kind: "pick"; key: string } // a row she tapped in the list
  | { kind: "pick_done" }
  | { kind: "language"; language: "en" | "hinglish" }
  | { kind: "free" };

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[\u{1f3fb}-\u{1f3ff}\ufe0f]/gu, "") // 👍🏽 is 👍
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const YES = new Set(["yes clear", "clear", "haan", "han", "ha", "haa", "haan ji", "ji haan", "ji han", "ji", "yes", "y", "ok", "okay", "theek", "theek hai", "thik hai", "thik", "sahi", "sahi hai", "bilkul", "हाँ", "हां", "जी", "सही", "सही है", "ठीक है", "👍", "✅"]);
const YES_WORDS = new Set(["ji", "haan", "han", "haa", "ha", "haanji", "hanji", "yes", "yess", "ok", "okay", "theek", "thik", "thk", "hai", "h", "sahi", "bilkul", "sure", "please", "didi", "bhaiya", "madam", "sir", "हाँ", "हां", "जी", "ठीक", "है", "सही"]);
/** "Theek hai ji", "ok ji", "hanji", "yes please": nothing but yes, however it is put together. */
const isYes = (text: string) => {
  const words = clean(text).split(" ");
  return words.every((w) => YES_WORDS.has(w)) && words.some((w) => !["hai", "h", "है", "please", "didi", "bhaiya", "madam", "sir"].includes(w));
};
const NO = new Set(["nahi", "nahin", "nai", "na", "no", "n", "abhi nahi", "abhi nahi bana", "nahi bana", "not yet", "galat", "galat hai", "नहीं", "नही", "ना", "गलत", "👎", "❌"]);
const ALL_THERE = new Set(["sab hai", "sab kuch hai", "sabkuch hai", "sab hai ji", "sab", "haan sab hai", "sab theek hai", "sab ghar par hai", "sab ghar pe hai", "all there", "yes all there", "all ok", "everything", "सब है", "सब कुछ है"]);
const SOMETHING_MISSING = new Set(["kuch kam hai", "kuch kam", "kuch nahi hai", "kam hai", "kuch missing hai", "something's missing", "somethings missing", "something is missing", "something missing", "missing", "कुछ कम है"]);
const STARTED = new Set(["shuru", "shuru kar rahi hoon", "shuru kar raha hoon", "shuru kar diya", "start", "started", "शुरू"]);
const COOKED = new Set(["ho gaya", "ho gya", "hogaya", "yes cooked", "cooked", "ban gaya", "khana ban gaya", "done", "finished", "हो गया", "बन गया"]);
const RAN_OUT = new Set(["kuch khatam", "kuch khatam hai", "kuch khatam ho gaya", "कुछ ख़त्म", "कुछ खत्म"]);
const NOT_CLEAR = new Set(["samajh nahi aaya", "samajh nahi aya", "samajh nahin aaya", "samajh nahi", "samjha nahi", "samjhi nahi", "nahi samjha", "nahi samjhi", "kaunsa dish", "kaun sa dish", "yeh kya hai", "ye kya hai", "not clear", "not sure", "which dish", "explain", "समझ नहीं आया"]);
const MADE_OTHER = new Set(["kuch aur banaya", "kuch aur bana", "kuch aur banaya hai", "kuch aur bana hai", "dusra bana", "doosra banaya", "made something else", "something else", "कुछ और बनाया"]);
const MENU = new Set(["menu", "aaj ka menu", "aaj kya banana hai", "kya banana hai", "hi", "hello", "hii", "hey", "namaste", "namaskar", "help", "madad", "मेनू", "नमस्ते", "?"]);

// A thank-you or an "okay" that answers nothing: she gets a short thanks back, never the menu again.
const THANKS = new Set(["thank you", "thank you ji", "thanks", "thanks ji", "thank u", "thanku", "thnx", "thx", "ty", "shukriya", "shukriya ji", "dhanyavaad", "dhanyawad", "dhanyavad", "dhanyavaad ji", "ok ji", "okay ji", "theek hai ji", "thik hai ji", "ji theek hai", "acha", "accha", "achha", "acha ji", "accha ji", "achha ji", "hmm", "hm", "🙏", "🙂", "😊", "शुक्रिया", "धन्यवाद", "अच्छा", "ठीक है जी"]);

const LOGIN = new Set(["login", "log in", "app login", "sorted login", "login karo", "login link", "app", "app kholo", "app link", "app ka link", "link", "link bhejo", "लॉगिन", "लॉग इन", "ऐप"]);

export function parseCook(text: string): CookIntent {
  const raw = text.trim();
  if (raw === PICK_DONE) return { kind: "pick_done" };
  if (raw.startsWith(SWAP_PREFIX)) {
    const [a, b] = raw.slice(SWAP_PREFIX.length).split(":");
    return a && b ? { kind: "swap", today_id: a, meal_id: b } : { kind: "swap", today_id: null, meal_id: null };
  }
  if (raw.startsWith(PICK_PREFIX)) return { kind: "pick", key: raw.slice(PICK_PREFIX.length) };
  const t = clean(text);
  if (/^[1-9]$/.test(t)) return { kind: "number", n: Number(t) };
  if (LOGIN.has(t)) return { kind: "login" };
  if (ALL_THERE.has(t)) return { kind: "all_there" };
  if (SOMETHING_MISSING.has(t)) return { kind: "something_missing" };
  if (STARTED.has(t)) return { kind: "started" };
  if (COOKED.has(t)) return { kind: "cooked" };
  if (RAN_OUT.has(t)) return { kind: "ran_out" };
  if (NOT_CLEAR.has(t) || NOT_CLEAR.has(t.replace(/^(ji|haan|nahi|maaf kijiye|sorry) | (ji|hai|ji hai|please)$/g, "").trim()) || /^(mujhe |yeh |ye )?samajh (nahi|nahin|nai) (aaya|aya|aa raha)( ji| hai)?$/.test(t)) return { kind: "not_clear" };
  if (MADE_OTHER.has(t)) return { kind: "made_other" };
  if (/(^| )(chhutti|chutti|chhuti|छुट्टी|leave|holiday)( |$)/.test(t) || /nahi aa(u|oo)ng[ia]|nahi aa paung[ia]|day off|not coming|won'?t (be )?coming|won'?t come|can'?t come|cannot come/.test(t)) {
    return { kind: "leave", when: /(^| )(kal|कल|tomorrow)( |$)/.test(t) ? "tomorrow" : "today" };
  }
  if (YES.has(t)) return { kind: "yes" };
  if (NO.has(t)) return { kind: "no" };
  if (THANKS.has(t)) return { kind: "thanks" };
  if (MENU.has(t)) return { kind: "menu" };
  const lang = t.match(/^(?:i want |in |please |write in |speak in |message in )?(english|angrezi|अंग्रेज़ी|अंग्रेजी|hinglish|hindi|हिंदी|हिन्दी)(?: (?:please|ji|me|mein|main|chahiye|likho|likhiye|likh|do|dijiye|bolo|boliye|baat|karo|kariye|bhejo|bhejiye|batao|bataiye|में|लिखो|लिखिए|बोलो|बोलिए))*$/);
  if (lang) return { kind: "language", language: /english|angrezi|अंग्रे/.test(lang[1]!) ? "en" : "hinglish" };
  // "English nahi aati", "I can't read English": Hindi, then.
  if (/^(mujhe |mujhko |mereko )?(english|angrezi) (padh(na|ni)? |samajh )?(nahi|nahin|nhi) (aati|aata|ati|ata|aa rahi)( hai| h)?( ji)?$|^i (don'?t|do not|can'?t|cannot) (know|read|understand|speak) english$/.test(t)) return { kind: "language", language: "hinglish" };
  return { kind: "free" };
}

/** The buttons and exact short replies first; then the engine, when the whole note says one single thing. */
function intentOf(input: CookInput, h: Heard, open: OpenQuestion | null): CookIntent {
  const i = parseCook(input.text);
  if (i.kind === "leave" && !h.leave && (h.tell.length || h.says)) return { kind: "free" };
  if (i.kind !== "free" && !(i.kind === "leave" && (h.items.length || h.things.length || h.tell.length || h.cooked))) return i;
  const stock = h.items.length > 0 || h.things.length > 0;
  // "Haan pahunch gayi": the food, unless a question waits; it never answers one about stock or cooking.
  if (saysHere(input.text) && !stock && !h.leave && !h.all_there && !h.something && !h.cooked) return open && open.type !== "arrived" ? { kind: "thanks" } : { kind: "menu" };
  if (h.not_yet && h.tell.length === 1 && !stock && !h.leave) return open?.type === "confirm_cooked" ? { kind: "no" } : { kind: "free" };
  // Nobody sends a voice note only to say they are coming today: a "nahi" was likely lost, so the day off is asked about.
  if (input.voice && h.coming && h.tell.length === 1 && !h.leave && !h.items.length && !h.things.length) return { kind: "leave", when: "today" };
  if (h.tell.length) return { kind: "free" };
  // "Haan ji, main bana dungi, chinta mat kijiye": friendly, but no answer to the question that is open.
  if (h.chat && !stock && !h.all_there && !h.something && !h.leave && !h.cooked && !h.started && !h.menu && !h.wait) return { kind: "thanks" };
  if (h.something && !h.things.length && !h.leave && h.items.every((x) => !isGone(x.status))) return { kind: "something_missing" };
  if (stock) return { kind: "free" };
  const kinds = [h.leave, h.cooked, h.started, h.all_there, h.explain].filter(Boolean).length;
  if (kinds > 1) return { kind: "free" };
  if (h.leave) return { kind: "leave", when: "today" };
  if (h.cooked) return { kind: "cooked", meal: h.cooked.meal };
  // "Nahi, abhi bana rahi hoon" to "ban gaya?" is a not yet.
  if (h.started) return open?.type === "confirm_cooked" ? { kind: "no" } : { kind: "started" };
  if (h.explain) return { kind: "not_clear" };
  if (h.wait) return { kind: "wait" };
  if (h.all_there) return { kind: "all_there" };
  if (h.menu) return { kind: "menu" };
  if (h.no) return { kind: "no" };
  if (h.yes) return { kind: "yes" };
  return { kind: "free" };
}

const isGone = (s: Heard["items"][number]["status"]) => s === "out" || s === "low" || s === "some" || s === "spoiled";

const WHICH_ONE = new Set(["big_brinjal", "moong_dal", "chilka_moong", "urad_dal", "whole_urad"]);

/** The word a cook would use for an item: "tamatar" for tomato, "paneer", "aata". */
export function spokenName(i: Ingredient): string {
  const id = (i.item_id ?? "").replace(/_/g, " ");
  // "Wheat flour (atta)" is atta. "Moong dal (yellow)" and "Big brinjal (for bharta)" only say which one it is.
  const inBrackets = WHICH_ONE.has(i.item_id ?? "") ? undefined : i.name.toLowerCase().match(/\(([^)]+)\)/)?.[1];
  if (inBrackets) return inBrackets;
  const roman = i.names.find((n) => /^[a-z][a-z ]*$/i.test(n));
  if (i.item_id && !i.item_id.includes("_") && i.name.toLowerCase() === id && (!roman || roman.includes(" "))) return id;
  if (roman && roman.split(" ").length <= 2) return roman.toLowerCase();
  return i.name.toLowerCase();
}

const homeTag = (f: HomeFacts) => `*${f.household.name}*`;
/** Her WhatsApp words, in the language she or the family picked. */
const W = (f?: HomeFacts | null): WaWords => waWords(f?.cook?.language);
/** The name she knows a thing by: "tamatar" in Hinglish, "tomato" in English. */
const spokenIn = (f: HomeFacts | null | undefined, i: Ingredient): string => (W(f).lang === "en" ? i.name.replace(/\s*\([^)]*\)/, "").toLowerCase() : spokenName(i));
const shortName = (f: HomeFacts) => f.household.name.replace(/\s+(ghar|home|house|family)$/i, "");
const cookName = (f: HomeFacts) => f.cook?.name ?? "Your cook";

/** How spicy, in the cook's words. */
export const SPICE_WORDS = { mild: "kam teekha", medium: "medium teekha", hot: "zyada teekha" } as const;

/** "Lunch, 3 log, kam teekha: aloo gobi (pyaaz nahi), roti. 1 ka khana rakhna." How many eat follows who is out and guests. */
export function menuLine(f: HomeFacts, m: MealRow): string {
  const dishes = m.dishes.map((d) => {
    const out = (d.left_out ?? []).map(spokenName);
    return `${d.name.toLowerCase()}${out.length ? ` (${listHindi(out)} nahi)` : ""}`;
  });
  const late = m.keep_food ? ` ${m.keep_food} ka khana rakhna.` : "";
  const spice = m.spice ? `, ${SPICE_WORDS[m.spice]}` : "";
  return `${mealWord(m.meal)}, ${m.people ?? f.household.eaters} log${spice}: ${dishes.join(", ")}.${late}`;
}

// ---------- One visit: today's meal, and the same meal for the next cooking day ----------

export interface Piece {
  replies: Out[];
  actions: CookAction[];
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * The meals this visit is for. A cook who comes once a day does all her meals in one visit
 * (null: every meal). A cook who comes twice does lunch on the first visit and dinner on the
 * second; which visit it is follows the clock, split halfway between the two times.
 */
export function visitMeals(f: HomeFacts, now: Date): Meal[] | null {
  const s = f.schedule;
  if (!s?.second_arrives_at) return null;
  const half = (minutes(s.arrives_at) + minutes(s.second_arrives_at)) / 2;
  return minutes(ist(now).time) < half ? s.meals.filter((m) => m !== "dinner") : ["dinner"];
}

const forVisit = (meals: MealRow[], only: Meal[] | null) => (only ? meals.filter((m) => only.includes(m.meal)) : meals);

/** One meal's part of the reply: in full (its title, then a line a dish), or one line. */
type DayPart = { full: boolean; lines: string[] };

/** The parts of a day under each other, with an empty line around each meal given in full. */
function joinParts(parts: DayPart[]): string[] {
  return parts.flatMap((p, i) => [...(i > 0 && (p.full || parts[i - 1]!.full) ? [""] : []), ...p.lines]);
}

/** "Aaj lunch (4 log, kam teekha):" then one line a dish with how much to make. */
function mealBlock(f: HomeFacts, m: MealRow, title: string): string[] {
  const w = W(f);
  const people = m.people ?? f.household.eaters;
  const lines = [`*${title}* (${w.people(people, m.spice)}):`];
  const say = (i: Ingredient) => spokenIn(f, i);
  for (const d of m.dishes) {
    const out = (d.left_out ?? []).map(say);
    lines.push(dishWithIngredients(d, people, say) + (out.length ? w.leftOut(listHindi(out, w.and)) : ""));
  }
  if (m.keep_food) lines.push(w.keepFood(m.keep_food));
  return lines;
}

const dishNames = (f: HomeFacts, m: MealRow) => listHindi(m.dishes.map((d) => d.name), W(f).and);

/** The meal should be ready by now: the same time the family's app starts asking "Was it cooked?". */
const isPast = (f: HomeFacts, m: MealRow, now: Date) => now >= askCookedAt(m, f.schedule);

/**
 * Today's part of the visit. This visit's meals in full: what to make now. Every other meal of
 * today in one line, so she always knows the whole day: already cooked, not cooked, or what it is.
 */
export function todayMenu(f: HomeFacts, now: Date, only: Meal[] | null = visitMeals(f, now)): Piece & { lines: string[]; decided: MealRow[] } {
  const w = W(f);
  const today = ist(now).date;
  const all = mealsOfDay(f, today);
  const meals = forVisit(all, only);
  const decided: MealRow[] = [];
  const parts: DayPart[] = all.map((m) => {
    const mine = meals.includes(m);
    if (m.no_cooking) return { full: false, lines: [w.notToday(m.meal)] };
    if (!m.dishes.length) return { full: false, lines: [isPast(f, m, now) ? w.todayWasUndecided(m.meal) : mine ? w.todayUndecided(m.meal) : w.todayLaterUndecided(m.meal)] };
    if (m.cooked_at) return { full: false, lines: [w.todayCooked(m.meal, dishNames(f, m))] };
    if (m.not_cooked_at) return { full: false, lines: [w.todayNotCooked(m.meal, dishNames(f, m))] };
    if (!mine || isPast(f, m, now)) return { full: false, lines: [w.inShort(w.today(m.meal), dishNames(f, m))] };
    decided.push(m);
    return { full: true, lines: mealBlock(f, m, w.today(m.meal)) };
  });
  const lines = joinParts(parts);

  const actions: CookAction[] = [{ type: "last_home", household_id: f.household.id }];
  if (!decided.length) {
    const toPick = !meals.length || meals.some((m) => !m.no_cooking && !m.dishes.length && !isPast(f, m, now));
    if (toPick)
      actions.push({
        type: "event",
        household_id: f.household.id,
        kind: "today_unpicked",
        title: `${cookName(f)} is here and today's food isn't picked`,
        body: `Pick it in the app now, or ${pronouns(f.cook?.gender).theyll} cook with what's at home.`,
        dedupe: `today_unpicked:${today}`,
      });
    if (!meals.length) lines.push(W(f).nothingToday);
    return { replies: [], actions, lines, decided };
  }

  // What was missing for today: bought or not.
  const rows = decided.flatMap((m) => rowsForMeal(m, f.list));
  const uniq = (xs: string[]) => [...new Set(xs)];
  const came = uniq(rows.filter((r) => r.bought_at).map((r) => r.name.toLowerCase()));
  const notYet = uniq(rows.filter((r) => !r.bought_at).map((r) => r.name.toLowerCase()));
  if (came.length) lines.push(W(f).arrived(capital(listHindi(came, W(f).and))));
  if (notYet.length) lines.push(W(f).notArrived(capital(listHindi(notYet, W(f).and))));

  actions.push({ type: "menu_given", household_id: f.household.id, meal_ids: decided.map((m) => m.id) });
  actions.push({
    type: "event",
    household_id: f.household.id,
    kind: "with_cook",
    title: `${cookName(f)} has today's menu`,
    body: null,
    dedupe: `with_cook:${today}:${decided.map((m) => m.meal).join(",")}`,
  });
  return { replies: [], actions, lines, decided };
}

/** A change to today's menu after she has it: one message, sent after 2 quiet minutes. */
export function menuChanged(f: HomeFacts, now: Date): Out | null {
  const today = ist(now).date;
  const meals = mealsOfDay(f, today).filter((m) => m.with_cook_at && !isLocked(m, now) && !m.cooked_at);
  const changed = meals.filter((m) => m.picked_at && m.menu_sent_at && Date.parse(m.picked_at) > Date.parse(m.menu_sent_at) && now.getTime() - Date.parse(m.picked_at) >= 2 * 60_000);
  if (!changed.length) return null;
  const lines = changed.flatMap((m) => (m.no_cooking || !m.dishes.length ? [W(f).notToday(m.meal)] : mealBlock(f, m, W(f).today(m.meal))));
  return { household_id: f.household.id, body: `${homeTag(f)}: ${W(f).menuChanged}\n\n${lines.join("\n")}` };
}

/** Meals of the next cooking day that she has not checked since they were last picked. */
export function mealsToCheck(f: HomeFacts, now: Date, only: Meal[] | null = visitMeals(f, now)): { date: IsoDate; meals: MealRow[]; unpicked: MealRow[]; checked: MealRow[] } {
  const date = nextDay(f, now);
  const all = forVisit(mealsOfDay(f, date), only).filter((m) => !m.no_cooking);
  const picked = all.filter((m) => m.dishes.length);
  const isChecked = (m: MealRow) => !!m.checked_at && Date.parse(m.checked_at) >= Date.parse(m.picked_at ?? "");
  const toCheck = picked.filter((m) => !isChecked(m) && !(m.check_sent_at && Date.parse(m.check_sent_at) >= Date.parse(m.picked_at ?? "")));
  return { date, meals: toCheck, unpicked: all.filter((m) => !m.dishes.length), checked: picked.filter(isChecked) };
}

/**
 * The check: the next cooking day's same meal, with every ingredient and how much. With `today`
 * (the visit's meals she is about to cook), today's things are checked in the same question:
 * "Aaj aur kal ka sab saamaan ghar mein hai?"
 *
 * On a visit every meal of that day is in it, however often she asks: this visit's meals in full
 * until they are checked, everything else in one line. Between her messages (onlyIfPicked) only
 * food she hasn't been sent yet is.
 */
export function checkMessage(f: HomeFacts, now: Date, opts: { onlyIfPicked?: boolean; only?: Meal[] | null; today?: MealRow[] } = {}): Piece & { question: Extract<OpenQuestion, { type: "check" }> | null; lines: string[]; ask: string | null } {
  const today = ist(now).date;
  const only = opts.only === undefined ? visitMeals(f, now) : opts.only;
  const w = W(f);
  const visit = !opts.onlyIfPicked;
  const next = mealsToCheck(f, now, only);
  const date = next.date;
  const all = mealsOfDay(f, date);
  const among = (some: MealRow[]) => all.filter((m) => some.some((x) => x.meal === m.meal));
  const unpicked = among(next.unpicked);
  const checked = among(next.checked);
  // Sent before but never answered: on a visit it is shown and asked again.
  const meals = visit ? forVisit(all, only).filter((m) => !m.no_cooking && m.dishes.length && !checked.includes(m)) : among(next.meals);
  // The cook already answered for today's things along with the next day's: not asked again when the name is sent again.
  const saidToday = (m: MealRow) => !!m.with_cook_at && all.some((x) => x.checked_by === "cook" && x.checked_at && ist(new Date(x.checked_at)).date === today && [m.with_cook_at, m.picked_at].every((t) => !t || Date.parse(x.checked_at!) >= Date.parse(t)));
  const todayIds = (opts.today ?? []).filter((m) => !m.started_at && !m.cooked_at && m.id && !saidToday(m)).map((m) => m.id);
  const todayCheck: TodayCheck | null = todayIds.length ? { date: today, meal_ids: todayIds } : null;
  const expires_at = new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();
  const unpickedEvent: CookAction = {
    type: "event",
    household_id: f.household.id,
    kind: "cook_here_unpicked",
    title: `${cookName(f)} is here now`,
    body: `Pick ${dayName(date)}'s food in the next 30 minutes and ${pronouns(f.cook?.gender).they} can check it before leaving.`,
    dedupe: `cook_here_unpicked:${today}`,
  };
  if (!visit && !meals.length) return { replies: [], actions: [], question: null, lines: [], ask: null };
  // Something to make today: the next day is in names only. Its amounts come when it is that food's turn.
  const brief = visit && !!opts.today?.length;
  const parts: DayPart[] = [];
  // Off tomorrow: she is told so, and the food after it is under its own day's name.
  if (visit && date !== addDays(today, 1)) parts.push({ full: false, lines: [w.tomorrowOff] });
  for (const m of all) {
    const t = w.nextTitle(date, today, m.meal);
    if (meals.includes(m)) {
      const people = m.people ?? f.household.eaters;
      if (brief) parts.push({ full: false, lines: [people === f.household.eaters ? w.inShort(t.plain, dishNames(f, m)) : `*${t.plain}* (${w.people(people, null)}): ${dishNames(f, m)}.`] });
      else parts.push({ full: true, lines: [`*${t.title}* (${t.day ? `${t.day}, ` : ""}${w.people(people, null)}):`, ...m.dishes.map((d) => dishWithIngredients(d, people, (i) => spokenIn(f, i)))] });
    } else if (unpicked.includes(m)) parts.push({ full: false, lines: [w.nextUndecided(t.plain)] });
    else if (!visit) continue;
    else if (m.no_cooking) parts.push({ full: false, lines: [w.nextNotCooking(t.plain)] });
    else if (!m.dishes.length) parts.push({ full: false, lines: [w.nextUndecided(t.plain)] });
    else if (checked.includes(m) && !rowsForMeal(m, f.list).some((r) => !r.bought_at)) parts.push({ full: false, lines: [w.nextChecked(t.plain, dishNames(f, m))] });
    else parts.push({ full: false, lines: [w.inShort(t.plain, dishNames(f, m))] });
  }
  const lines = joinParts(parts);
  const pickNow = visit && !meals.length && unpicked.length ? [unpickedEvent] : [];
  if (!meals.length && !todayCheck) return { replies: [], lines, actions: pickNow, question: null, ask: null };
  // Nothing to check for the next day: today's things are still checked.
  if (!meals.length) return { replies: [], lines, actions: pickNow, question: { type: "check", household_id: f.household.id, date: null, meal_ids: [], today: todayCheck, expires_at }, ask: w.checkQuestion(true, null) };
  const ask = w.checkQuestion(!!todayCheck, visit ? w.day(date, today) : null);
  const question: Extract<OpenQuestion, { type: "check" }> = { type: "check", household_id: f.household.id, date, meal_ids: meals.map((m) => m.id), today: todayCheck, expires_at };
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}\n\n${lines.join("\n")}\n\n${ask}`, buttons: w.checkButtons }],
    lines,
    ask,
    actions: [{ type: "check_sent", household_id: f.household.id, meal_ids: meals.map((m) => m.id) }],
    question,
  };
}

/** Where she can watch a dish being made. Built from the dish's name only. */
export const videoLink = (dish: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${dish} recipe`)}`;

/** The meals a check is about, today's first, each with the title she saw ("Aaj lunch", "Kal lunch"). */
function checkMeals(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at?: string; asked_at?: string }, now: Date): { title: string; meal: MealRow }[] {
  const w = W(f);
  const today = ist(now).date;
  const out: { title: string; meal: MealRow }[] = [];
  if (q.today) for (const m of mealsOfDay(f, q.today.date).filter((m) => q.today!.meal_ids.includes(m.id) && m.dishes.length)) out.push({ title: w.today(m.meal), meal: m });
  if (q.date) for (const m of mealsOfDay(f, q.date).filter((m) => q.meal_ids.includes(m.id) && m.dishes.length)) out.push({ title: w.nextTitle(q.date, today, m.meal).plain, meal: m });
  return out;
}

/**
 * Was this meal changed after she was sent it? Her yes is to what she read, so a meal the family
 * changed in between is never named as confirmed; it reaches her again as a change.
 */
function changedSinceSent(m: MealRow, q: { expires_at?: string; asked_at?: string }, isToday: boolean): boolean {
  if (!m.picked_at) return false;
  const asked = q.expires_at ? askedAt({ ...q, expires_at: q.expires_at }) : null;
  const sent = (isToday ? m.menu_sent_at : m.check_sent_at) ?? null;
  const seen = sent ? Date.parse(sent) : asked;
  return seen !== null && Date.parse(m.picked_at) > seen;
}

/** The meals of a check she read as they are now. */
function seenMeals(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at?: string }, now: Date): { title: string; meal: MealRow }[] {
  return checkMeals(f, q, now).filter(({ meal }) => !isOff(f, meal.date) && !changedSinceSent(meal, q, !!q.today && meal.date === q.today.date));
}

/** "*AAJ LUNCH*: chicken frankie, raita": the day in capitals in front, so today's and tomorrow's are never mixed up. */
function namedLines(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at?: string }, now: Date): string[] {
  return seenMeals(f, q, now).map(({ title, meal }) => `*${title.toUpperCase()}*: ${listHindi(meal.dishes.map((d) => d.name), W(f).and)}`);
}

const EVERYDAY = { test: isEverydaySide };

/**
 * "Samajh nahi aaya": every dish again, one at a time, day in front, with a video. The family is told once.
 * With a check waiting it is asked again under the dishes; otherwise this is only the dishes.
 */
function explainCheck(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at?: string }, now: Date, asking: boolean): Piece {
  const w = W(f);
  const today = ist(now).date;
  const meals = checkMeals(f, q, now);
  const question = asking ? w.checkQuestion(!!q.today, q.date ? w.day(q.date, today) : null) : "";
  // WhatsApp sends a message with buttons only up to 1024 characters: links go first, from the last dish back.
  const build = (links: number) => {
    let left = links;
    const lines: string[] = [];
    for (const { title, meal } of meals) {
      lines.push("", `*${title.toUpperCase()}*`);
      for (const d of meal.dishes) {
        const link = !EVERYDAY.test(d.name.trim()) && left-- > 0;
        lines.push(link ? `${d.name}. ${w.explainVideo}: ${videoLink(d.name)}` : d.name);
      }
    }
    return `${homeTag(f)}: ${w.explainIntro}\n${lines.join("\n")}${question ? `\n\n${question}` : ""}`;
  };
  let links = meals.reduce((n, m) => n + m.meal.dishes.length, 0);
  let body = build(links);
  while (body.length > 1000 && links > 0) body = build(--links);
  const days = listWords([q.today ? "today's" : "", q.date ? `${dayName(q.date)}'s` : ""].filter(Boolean));
  return {
    replies: [{ household_id: f.household.id, body, ...(asking ? { buttons: w.checkButtonsShort } : {}) }],
    actions: [
      {
        type: "event",
        household_id: f.household.id,
        kind: "cook_unsure",
        title: `${cookName(f)} wasn't sure about ${days} dishes`,
        body: `Sorted sent each dish again by name, with its day and a recipe video: ${listWords(meals.flatMap((m) => m.meal.dishes.map((d) => d.name)))}. A quick call helps if it is still unclear.`,
        dedupe: `cook_unsure:${today}:${q.meal_ids.join(",")}`,
      },
    ],
  };
}

// ---------- Each dish, by name ----------

/** "AAJ LUNCH" / "KAL DINNER": the day in capitals, so today's and tomorrow's dishes are never mixed up. */
function dishTitle(f: HomeFacts, m: MealRow, now: Date): string {
  const today = ist(now).date;
  return (m.date === today ? W(f).today(m.meal) : W(f).nextTitle(m.date, today, m.meal).plain).toUpperCase();
}

/** What a dish is, in one line, from what goes in it. Empty for a family dish with no ingredient list. */
export function describeDish(f: HomeFacts, d: { ingredients: Ingredient[] }): string {
  const names = d.ingredients.filter((i) => i.role !== "masala" && i.role !== "garnish").slice(0, 4).map((i) => spokenIn(f, i));
  const few = names.length ? names : d.ingredients.slice(0, 4).map((i) => spokenIn(f, i));
  return few.length ? W(f).madeWith(listHindi(few, W(f).and)) : "";
}

/** The dishes of these meals she hasn't said yes to yet, today's first. Everyday sides are not asked. */
function dishQueue(meals: MealRow[]): DishAsked[] {
  return meals.flatMap((m) => dishesToConfirm(m.dishes).filter((d) => !d.confirmed_at).map((d) => ({ meal_id: m.id, position: d.position, name: d.name })));
}

/** A day she said she is not coming: its dishes are not hers to confirm. */
const isOff = (f: HomeFacts, date: IsoDate) => !!f.schedule?.leave_dates.includes(date);
/** The dish still on the plan as it was queued; null once it was changed, cooked or taken off. */
const dishAt = (f: HomeFacts, x: DishAsked) => {
  const meal = f.meals.find((m) => m.id === x.meal_id);
  const dish = meal?.dishes.find((d) => d.position === x.position);
  return meal && dish && !meal.cooked_at && !meal.no_cooking && (x.name === undefined || dish.name === x.name) ? { meal, dish } : null;
};

/** Two messages as one: the second one's question and buttons under the first one's words. */
const joined = (a: Out, b: Out): Out => ({ ...b, body: `${a.body}\n\n${b.body.replace(/^\*[^*]+\*: /, "")}` });

/** The question for the first dish still on the plan, or null when none is left. Dishes that were changed away are dropped. */
function askDish(f: HomeFacts, q: Extract<OpenQuestion, { type: "confirm_dish" }>, now: Date): { out: Out; question: Extract<OpenQuestion, { type: "confirm_dish" }> } | null {
  const queue = q.queue.filter((x) => dishAt(f, x) && !isOff(f, dishAt(f, x)!.meal.date));
  const head = queue[0] ? dishAt(f, queue[0]) : null;
  if (!head) return null;
  const w = W(f);
  if (q.together && queue.length > 1) {
    const meals = [...new Set(queue.map((x) => x.meal_id))].map((id) => f.meals.find((m) => m.id === id)!);
    const lines = meals.map((m) => `*${dishTitle(f, m, now)}*: ${queue.filter((x) => x.meal_id === m.id).map((x) => dishAt(f, x)!.dish.name).join(", ")}`).join("\n");
    return { out: { household_id: f.household.id, body: `${homeTag(f)}: ${w.dishesAsk(lines)}`, buttons: w.dishButtons }, question: { ...q, queue } };
  }
  return { out: { household_id: f.household.id, body: `${homeTag(f)}: ${w.dishAsk(dishTitle(f, head.meal, now), head.dish.name)}`, buttons: w.dishButtons }, question: { ...q, queue } };
}

/** After the last dish: thanks, and the family is told what was confirmed for which day. */
function dishesDone(f: HomeFacts, done: number, now: Date): Piece {
  if (!done) return { replies: [], actions: [] };
  const today = ist(now).date;
  const meals = f.meals.filter((m) => m.date >= today && dishesToConfirm(m.dishes).some((d) => d.confirmed_at && ist(new Date(d.confirmed_at)).date === today));
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).dishesDone}` }],
    actions: [
      {
        type: "event",
        household_id: f.household.id,
        kind: "dishes_confirmed",
        title: `${cookName(f)} confirmed each dish by name`,
        body: meals.length ? `${meals.map((m) => `${m.date === today ? "Today's" : `${dayName(m.date)}'s`} ${m.meal}: ${listWords(m.dishes.map((d) => d.name))}`).join(". ")}.` : null,
        dedupe: null,
      },
    ],
  };
}

/** Her answer about one dish: yes moves on; not clear gets its description and a video once, then the family is told and the next dish is asked. */
function answerDish(f: HomeFacts, q: Extract<OpenQuestion, { type: "confirm_dish" }>, yes: boolean, now: Date, expiry: string): CookDecision {
  const w = W(f);
  const base = { household_id: f.household.id };
  // The dish she was asked about was changed by the family since: her answer is for the old one, so nothing is saved and the dishes as they are now are asked.
  const asked = q.together ? q.queue.find((x) => !dishAt(f, x) && !f.meals.find((m) => m.id === x.meal_id)?.cooked_at) : q.queue[0];
  if (asked && !dishAt(f, asked)) {
    const meals = [...new Set(q.queue.map((x) => x.meal_id))].map((id) => f.meals.find((m) => m.id === id)).filter((m): m is MealRow => !!m && !m.cooked_at && !m.no_cooking);
    const fresh = askDish(f, { type: "confirm_dish", household_id: f.household.id, queue: dishQueue(meals), ...(q.together ? { together: true } : {}), done: q.done ?? 0, expires_at: expiry }, now);
    const changed: Out = { household_id: f.household.id, body: `${homeTag(f)}: ${w.dishChanged}` };
    if (fresh) return { replies: [joined(changed, fresh.out)], actions: [], question: fresh.question, ...base };
    const end = dishesDone(f, q.done ?? 0, now);
    return { replies: end.replies.length ? end.replies : [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.ok}` }], actions: end.actions, question: null, ...base };
  }
  const live = askDish(f, q, now);
  if (!live) return { replies: [], actions: [], question: null, ...base };
  if (live.question.together && live.question.queue.length > 1) {
    // Not clear: the same dishes one at a time, so she can say which one.
    if (!yes) {
      const one = askDish(f, { ...live.question, together: false, expires_at: expiry }, now)!;
      return { replies: [joined({ household_id: f.household.id, body: `${homeTag(f)}: ${w.oneByOne}` }, one.out)], actions: [], question: one.question, ...base };
    }
    const all = live.question.queue;
    const after = { ...f, meals: f.meals.map((m) => ({ ...m, dishes: m.dishes.map((d) => (all.some((x) => x.meal_id === m.id && x.position === d.position) ? { ...d, confirmed_at: now.toISOString() } : d)) })) };
    const end = dishesDone(after, all.length, now);
    return { replies: end.replies, actions: [...all.map((x): CookAction => ({ type: "dish_confirmed", household_id: f.household.id, meal_id: x.meal_id, position: x.position })), ...end.actions], question: null, ...base };
  }
  const head = dishAt(f, live.question.queue[0]!)!;
  const rest = live.question.queue.slice(1);
  const done = (q.done ?? 0) + (yes ? 1 : 0);
  const next = () => askDish(f, { type: "confirm_dish", household_id: f.household.id, queue: rest, done, expires_at: expiry }, now);
  if (yes) {
    const confirm: CookAction = { type: "dish_confirmed", household_id: f.household.id, meal_id: head.meal.id, position: head.dish.position };
    const n = next();
    if (n) return { replies: [n.out], actions: [confirm], question: n.question, ...base };
    // The last one: the family's update names the dishes, this one included.
    const after = { ...f, meals: f.meals.map((m) => (m.id === head.meal.id ? { ...m, dishes: m.dishes.map((d) => (d.position === head.dish.position ? { ...d, confirmed_at: now.toISOString() } : d)) } : m)) };
    const end = dishesDone(after, done, now);
    return { replies: end.replies, actions: [confirm, ...end.actions], question: null, ...base };
  }
  const told: CookAction = {
    type: "event",
    household_id: f.household.id,
    kind: "cook_unsure",
    title: `${cookName(f)} wasn't sure about ${head.dish.name}`,
    body: `It is for ${head.meal.date === ist(now).date ? "today's" : `${dayName(head.meal.date)}'s`} ${head.meal.meal}. Sorted sent what goes in it and a recipe video. A quick call helps if it is still unclear.`,
    dedupe: `cook_unsure:${ist(now).date}:${head.meal.id}:${head.dish.position}`,
  };
  if (!q.explained) {
    const what = describeDish(f, head.dish);
    const body = [`${homeTag(f)}: *${dishTitle(f, head.meal, now)}*: ${head.dish.name}.${what ? ` ${what}` : ""}`, `${w.explainVideo}: ${videoLink(head.dish.name)}`, "", w.dishAgain].join("\n");
    return { replies: [{ household_id: f.household.id, body, buttons: w.dishButtons }], actions: [told], question: { ...live.question, explained: true, expires_at: expiry }, ...base };
  }
  // Still not clear: it is left for the family, and she goes on to the next dish.
  const n = next();
  const end = n ? null : dishesDone(f, done, now);
  return {
    replies: [n ? joined({ household_id: f.household.id, body: `${homeTag(f)}: ${w.dishFamilyWillTell}` }, n.out) : { household_id: f.household.id, body: `${homeTag(f)}: ${w.dishFamilyWillTell}` }],
    actions: end ? end.actions : [],
    question: n ? n.question : null,
    ...base,
  };
}

/** One dish tapped in the cook's app: "Theek hai" keeps her yes on the dish; "Samajh nahi aaya" tells the family, as on WhatsApp. */
export function dishTap(f: HomeFacts, meal: MealRow, position: number, ok: boolean, now: Date): Piece {
  const dish = meal.dishes.find((d) => d.position === position);
  if (!dish) return { replies: [], actions: [] };
  if (ok) return { replies: [], actions: [{ type: "dish_confirmed", household_id: f.household.id, meal_id: meal.id, position }] };
  return {
    replies: [],
    actions: [
      {
        type: "event",
        household_id: f.household.id,
        kind: "cook_unsure",
        title: `${cookName(f)} wasn't sure about ${dish.name}`,
        body: `It is for ${meal.date === ist(now).date ? "today's" : `${dayName(meal.date)}'s`} ${meal.meal}. The app showed what goes in it and a recipe video. A quick call helps if it is still unclear.`,
        dedupe: `cook_unsure:${ist(now).date}:${meal.id}:${position}`,
      },
    ],
  };
}

/** Her answers to the check, as buttons. */
export const CHECK_BUTTONS = ["Haan ji", "Kuch kam hai"];

/** Today's meals to ask "ban gaya?" about: their time has passed, or she has had the menu for half an hour, and nobody has said. */
function mealsToAskCooked(f: HomeFacts, now: Date): MealRow[] {
  return mealsOfDay(f, ist(now).date).filter((m) => m.id && m.dishes.length && !m.no_cooking && !m.cooked_at && !m.not_cooked_at && (isPast(f, m, now) || (m.with_cook_at && isLocked(m, now))));
}

/**
 * Later days with more or fewer people than the home's usual, once today and the next cooking day are said: the
 * day, how many and its food. The same number for days in a row (someone away) is one line. Asked for by Big Caps.
 */
export function otherCounts(f: HomeFacts, now: Date): string[] {
  const w = W(f);
  const usual = f.household.eaters;
  const told = nextDay(f, now);
  const today = ist(now).date;
  const days = [...new Set([...(f.notes ?? []), ...f.meals].map((x) => x.date))]
    .filter((d) => d > told && d > today && (!f.schedule || isCookDay(d, f.schedule)))
    .sort()
    .map((date) => ({ date, meals: mealsOfDay(f, date).filter((m) => !m.no_cooking).map((m) => ({ m, n: peopleFor(f, m) })) }))
    .filter((d) => d.meals.some((x) => x.n !== usual));
  const lines: string[] = [];
  for (let i = 0; i < days.length; i++) {
    const n = days[i]!.meals[0]!.n;
    const whole = (d: (typeof days)[number] | undefined) => !!d && d.meals.every((x) => x.n === n);
    let j = i;
    while (whole(days[i]) && whole(days[j + 1]) && (f.schedule ? nextCookingDay(days[j]!.date, f.schedule) : addDays(days[j]!.date, 1)) === days[j + 1]!.date) j++;
    const bare = days[i]!.meals.length > 1 && whole(days[i]) && days[i]!.meals.every((x) => !x.m.dishes.length); // one line for the day
    if (j > i || bare) lines.push(w.otherCountDays(days[i]!.date, days[j]!.date, n, usual));
    else for (const x of days[i]!.meals) if (x.n !== usual) lines.push(w.otherCount(days[i]!.date, x.m.meal, x.n, usual, x.m.dishes.length ? dishNames(f, x.m) : ""));
    i = j;
  }
  return lines;
}

/** WhatsApp shows buttons only under a message of up to 1024 characters. */
const BUTTONS_FIT = 1000;

/**
 * The whole visit, in one message: today's meals, then the next day's, and one question.
 * Too long for buttons, and the question comes in a message of its own.
 */
export function visitReply(f: HomeFacts, now: Date): Piece & { question: OpenQuestion | null } {
  const w = W(f);
  const a = todayMenu(f, now);
  const b = checkMessage(f, now, { today: a.decided });
  const cooked = mealsToAskCooked(f, now);
  const question: OpenQuestion | null = cooked.length
    ? { type: "confirm_cooked", household_id: f.household.id, meal_ids: cooked.map((m) => m.id), check: b.question, expires_at: new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString() }
    : b.question;
  const ask = cooked[0] ? w.cookedAsk(cooked[0].meal) : b.ask;
  const buttons = cooked.length ? w.cookedButtons : w.checkButtons;
  const food = [homeTag(f), a.lines.join("\n"), b.lines.join("\n"), otherCounts(f, now).join("\n")].filter((x) => x.trim()).join("\n\n");
  const id = f.household.id;
  const replies: Out[] = !ask
    ? [{ household_id: id, body: food }]
    : food.length + ask.length > BUTTONS_FIT
      ? [{ household_id: id, body: food }, { household_id: id, body: `${homeTag(f)}: ${ask}`, buttons }]
      : [{ household_id: id, body: `${food}\n\n${ask}`, buttons }];
  return { replies, actions: [...a.actions, ...b.actions], question };
}

/**
 * Her answer to "Aaj ka lunch ban gaya?". Yes marks that meal and goes on to the next one; not yet
 * gives its amounts again if they were left out. Then the ingredients question that was waiting.
 */
function answerCooked(f: HomeFacts, q: Extract<OpenQuestion, { type: "confirm_cooked" }>, yes: boolean, now: Date, expiry: string): CookDecision {
  const w = W(f);
  const live = q.meal_ids.map((id) => f.meals.find((m) => m.id === id)).filter((m): m is MealRow => !!m && m.date === ist(now).date && !m.cooked_at && !m.not_cooked_at && !m.no_cooking && m.dishes.length > 0);
  // The meal she was asked about; someone at home may have answered for it since.
  const asked = live[0]?.id === q.meal_ids[0] ? live[0]! : null;
  const done = yes && asked ? doneCooking(f, now, asked.meal) : null;
  const left = yes || !asked ? live.filter((m) => m !== asked) : [];
  const madeIds = [...f.meals.filter((m) => m.cooked_at || m.not_cooked_at).map((m) => m.id), ...(done && asked ? [asked.id] : [])];
  const stillToday = (q.check?.today?.meal_ids ?? []).filter((id) => !madeIds.includes(id));
  const check = q.check ? { ...q.check, today: q.check.today && stillToday.length ? { ...q.check.today, meal_ids: stillToday } : null } : null;
  const nextCheck = check && (check.date || check.today) ? check : null;
  const next: OpenQuestion | null = left.length ? { ...q, meal_ids: left.map((m) => m.id), check: nextCheck, expires_at: expiry } : nextCheck;
  const again = next ? askAgain(next, new Map([[f.household.id, f]]), now) : null;
  const first = yes ? w.cookedThanks : w.ok;
  const amounts = !yes && asked && isPast(f, asked, now) ? `\n\n${mealBlock(f, asked, w.today(asked.meal)).join("\n")}` : "";
  // "Kuch aur banaya" stays within reach after a yes, next to the question that follows.
  const other = done?.replies[0]?.buttons ?? [];
  const buttons = [...(again?.buttons ?? []), ...other];
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${first}${amounts}${again ? `\n\n${again.line}` : ""}`, ...(buttons.length ? { buttons } : {}) }],
    actions: done?.actions ?? [],
    question: next,
    household_id: f.household.id,
  };
}

// ---------- Deciding what to say ----------

function cookHomes(homes: HomeFacts[]): CookHome[] {
  return homes.map((h) => {
    const start = h.schedule?.arrives_at ?? null;
    const end = start ? `${String(Math.min(23, Number(start.slice(0, 2)) + 2)).padStart(2, "0")}:${start.slice(3, 5)}` : null;
    return { link_id: h.household.id, household_id: h.household.id, name: h.household.name, slot_start: start, slot_end: end };
  });
}

function questionHome(q: OpenQuestion | null): string | null {
  if (!q) return null;
  return "household_id" in q ? q.household_id : null;
}

/**
 * One answer to one message. A read-back she was called away from (a day off, another home) waits
 * inside the question that took its place, and comes back in the same message that ends that question.
 */
export function decideCook(input: CookInput): CookDecision {
  const live = (q: { expires_at: string } | null | undefined) => !!q && Date.parse(q.expires_at) > input.now.getTime();
  const { waiting: before = [], ...bare } = input.open ?? {};
  const open = input.open ? (bare as OpenQuestion) : null;
  const { waiting: more, ...d } = decideOne({ ...input, open });
  const homeOf = (q: ReadBack) => input.homes.find((h) => h.household.id === q.household_id && h.cook?.consent_at);
  // The same home asked something newer about its missing things: that one counts.
  const waits = [...(more ? [more] : []), ...before].filter((q) => live(q) && homeOf(q) && !(d.question !== "keep" && d.question?.type === "confirm_missing" && d.question.household_id === q.household_id));
  if (!waits.length) return d;
  const question = d.question === "keep" ? (live(open) ? open : null) : d.question;
  // Back at the home it is about: the read-back is asked in place of "is everything there?".
  const here = d.question !== "keep" && question?.type === "check" ? waits.find((q) => q.household_id === question.household_id) : undefined;
  if (here && question?.type === "check" && d.replies.length) {
    const { for: _dish, ...rest } = here;
    const again = confirmFirst(homeOf(here)!, { ...rest, date: question.date, meal_ids: question.meal_ids, today: question.today ?? null }, here.missing, input.now);
    const last = d.replies.at(-1)!;
    const cut = last.body.lastIndexOf("\n\n");
    const ask = again.replies[0]!;
    const line = cut < 0 ? ask.body : `${last.body.slice(0, cut)}\n\n${ask.body.replace(`${homeTag(homeOf(here)!)}: `, "")}`;
    const others = waits.filter((q) => q !== here);
    return { ...d, replies: [...d.replies.slice(0, -1), { ...last, body: line, buttons: ask.buttons }], question: { ...(again.question as ReadBack), ...(others.length ? { waiting: others } : {}) } };
  }
  if (question) return d.question === "keep" && !more ? d : { ...d, question: { ...question, waiting: waits } };
  const [first, ...rest] = waits as [ReadBack, ...ReadBack[]];
  const f = homeOf(first)!;
  const again = confirmFirst(f, first, first.missing, input.now);
  const ask = again.replies[0]!;
  const last = d.replies.at(-1);
  const together = last && !last.buttons && !last.list && !last.video;
  return {
    ...d,
    replies: together ? [...d.replies.slice(0, -1), { ...ask, household_id: last.household_id === f.household.id ? last.household_id : null, body: `${last.body}\n\n${ask.body}` }] : [...d.replies, ask],
    question: { ...(again.question as ReadBack), ...(rest.length ? { waiting: rest } : {}) },
  };
}

function decideOne(input: CookInput): CookDecision {
  const { cook, homes } = input;
  if (!cook || !homes.length) {
    return { replies: [{ household_id: null, body: waWords(null).notLinked }], actions: [], question: null, household_id: null };
  }
  // "English" / "Hinglish": her language changes at once, for every home, and the reply is in the new one.
  const said = parseCook(input.text);
  if (said.kind === "language") {
    const w = waWords(said.language);
    const open = input.open && Date.parse(input.open.expires_at) > input.now.getTime() ? input.open : null;
    const relang = homes.map((h) => ({ ...h, cook: h.cook ? { ...h.cook, language: said.language } : h.cook }));
    // Still waiting for her first Haan: only what it is for, in her language. Never the whole hello again.
    const unasked = relang.filter((h) => !h.cook?.consent_at);
    if (unasked.length && !relang.some((h) => h.cook?.consent_at)) {
      const first = unasked[0]!;
      return {
        replies: [{ household_id: null, body: `${w.languageSet}\n\n${w.consentShort}`, buttons: w.yesNo }],
        actions: [{ type: "language", language: said.language }],
        question: { type: "consent", expires_at: new Date(input.now.getTime() + QUESTION_LIFETIME_MS).toISOString() },
        household_id: null,
          };
    }
    const home = relang.find((h) => h.household.id === questionHome(open)) ?? (relang.length === 1 ? relang[0]! : null);
    const again = open && open.type !== "consent" ? askAgain(open, new Map(relang.map((h) => [h.household.id, h])), input.now) : null;
    const body = again ? `${tagged(again.home ?? home, w.languageSet)}\n\n${again.line}` : tagged(home, w.languageSet);
    return { replies: [{ household_id: home?.household.id ?? null, body, ...(again?.buttons ? { buttons: again.buttons } : {}), ...(again?.list ? { list: again.list } : {}) }], actions: [{ type: "language", language: said.language }], question: "keep", household_id: home?.household.id ?? null };
  }
  // Hours later only a plain answer still counts: "Haan ji", "Nahi", "Aaj nahi". Anything else is said afresh.
  if (input.open && "asked_at" in input.open && input.open.asked_at && input.now.getTime() - askedAt(input.open) > QUESTION_LIFETIME_MS) {
    const plain = said.kind === "yes" || said.kind === "no" || (input.reading.parts.length > 0 && input.reading.parts.every((p) => p.k === "yes" || p.k === "no"));
    if (!plain && !(input.open.type === "arrived" && isNotToday(input.text))) input = { ...input, open: null };
  }
  // Her Haan is per home. A home she hasn't said Haan for gets nothing from her, and she hears nothing about it.
  const agreed = homes.filter((h) => h.cook?.consent_at);
  const pending = homes.filter((h) => !h.cook?.consent_at);
  if (pending.length) {
    const c = consentStep(input, agreed, pending);
    if (c) return c;
  }
  return decideForHomes({ ...input, homes: agreed });
}

const NOT_TODAY = [waWords("en"), waWords("hinglish")].map((w) => clean(w.arrivedButtons[1]!));
/** The "Aaj nahi" button, or the same words typed. */
const isNotToday = (text: string) => NOT_TODAY.includes(clean(text));

/** STOP, or "mujhe message mat bhejo". Not "mat bhejo" alone, which may be about a thing. */
const saysStop = (text: string) => /^(please )?(stop|unsubscribe|band karo|बंद करो)( ji| please)?$|(^| )(message|messages|msg|मैसेज)( .*)? (mat|na|मत|band|बंद) (bhej|kar|कर|भेज)|(^| )(don'?t|do not|stop) (message|messaging|text)/.test(clean(text));

const saysStart = (text: string) => /^(please )?(start|unstop|resume|shuru|shuru karo|chalu karo|शुरू|शुरू करो)( ji| please)?$/.test(clean(text));

/** Her one-time app link. The slot is filled in by the bot, only for her own number. */
function loginReply(homes: HomeFacts[]): Out {
  const w = W(homes[0]);
  return { household_id: null, body: w.loginLink(listHindi(homes.map((h) => h.household.name), w.and), LOGIN_LINK_SLOT) };
}

/** Asking for her Haan: the first time, or when she names a home that added her later. Null: carry on. */
function consentStep(input: CookInput, agreed: HomeFacts[], pending: HomeFacts[]): CookDecision | null {
  const { now } = input;
  const out = (replies: Out[], actions: CookAction[] = [], question: OpenQuestion | null | "keep" = "keep", household_id: string | null = null): CookDecision => ({ replies, actions, question, household_id });
  const expiry = new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();
  const open = input.open && Date.parse(input.open.expires_at) > now.getTime() ? input.open : null;
  const intent = parseCook(input.text);
  const ids = (hs: HomeFacts[]) => hs.map((h) => h.household.id);
  const asked = open?.type === "consent" ? pending.filter((h) => !open.household_ids || open.household_ids.includes(h.household.id)) : [];

  if (asked.length && (intent.kind === "yes" || isYes(input.text))) {
    const nowAgreed = [...agreed, ...asked];
    const byId = new Map(nowAgreed.map((h) => [h.household.id, h]));
    const lastHome = input.last_home && now.getTime() - Date.parse(input.last_home.at) < QUESTION_LIFETIME_MS ? input.last_home.household_id : null;
    const which = whichHome({ message: input.text, homes: cookHomes(nowAgreed), openConversationLinkId: lastHome, now: ist(now).time });
    const resolved = which.kind === "home" && (which.because !== "time_slot" || nowAgreed.length === 1) ? byId.get(which.link_id) ?? null : null;
    // Her Haan for one home she just named: that home's visit, never the one she talked about before.
    const named = open?.type === "consent" && open.household_ids?.length === 1 ? byId.get(open.household_ids[0]!) ?? null : null;
    const home = named ?? resolved ?? (nowAgreed.length === 1 ? nowAgreed[0]! : null);
    // She tapped "WhatsApp se login" before saying Haan: after her Haan, the link she asked for.
    if (open?.type === "consent" && open.then_login) {
      return out(
        [{ household_id: null, body: W(nowAgreed[0]).thanks }, loginReply(nowAgreed)],
        [{ type: "consent", household_ids: ids(asked) }, { type: "login_link" }],
        null,
      );
    }
    // The food at once, in one message: the hello already said how it works.
    const v = home ? visitReply(home, now) : askWhichHome(nowAgreed, expiry);
    // How it works, said once: under the video, or above the food when there is none.
    const w = W(nowAgreed[0]);
    const howTo = agreed.length ? null : w.howTo(listHindi(nowAgreed.map(shortName), w.or));
    const video = input.welcome_video?.[w.lang];
    const replies: Out[] = !howTo ? v.replies : video ? [{ household_id: null, body: howTo, video }, ...v.replies] : [{ ...v.replies[0]!, body: `${howTo}\n\n${v.replies[0]!.body}` }, ...v.replies.slice(1)];
    return out(
      replies,
      [{ type: "consent", household_ids: ids(asked) }, ...v.actions],
      v.question,
      home?.household.id ?? null,
    );
  }
  if (asked.length && (intent.kind === "no" || saysStop(input.text))) {
    const w = W(asked[0]);
    if (!agreed.length) return out([{ household_id: null, body: `${listHindi(asked.map(homeTag), w.and)}: ${w.consentNoFirst}` }], [], open);
    return out([{ household_id: null, body: w.consentNoLater(listHindi(asked.map((h) => h.household.name), w.and)) }], [], null);
  }

  // The very first time: say what Sorted keeps and why, in her words, before anything else.
  if (!agreed.length) {
    const first = pending[0]!;
    if (open?.type === "consent" && intent.kind !== "login") return out([{ household_id: null, body: W(first).consentAgain, buttons: W(first).yesNo }], [], open);
    return out(
      [
        {
          household_id: null,
          body: W(first).consentFirst(listHindi(pending.map(homeTag), W(first).and)),
          buttons: W(first).yesNo,
        },
      ],
      [],
      { type: "consent", expires_at: expiry, ...(intent.kind === "login" ? { then_login: true } : {}) },
    );
  }

  // She names a home that added her later: ask for that home before telling her anything about it.
  const which = whichHome({ message: input.text, homes: cookHomes([...agreed, ...pending]), openConversationLinkId: null, now: ist(now).time });
  // The name fits a new home and another one equally well: she says which, instead of getting the other home's food.
  if (which.kind === "ask" && which.because === "same_name" && (intent.kind === "free" || intent.kind === "menu")) {
    const tied = which.options.map((o) => [...agreed, ...pending].find((h) => h.household.id === o.link_id)!);
    if (tied.some((h) => !h.cook?.consent_at)) return askOrNone(tied, expiry);
  }
  const picked = open?.type === "which_home" && intent.kind === "number" ? open.options.find((o) => o.number === intent.n)?.household_id : undefined;
  const namedId = which.kind === "home" && which.because === "named" ? which.link_id : picked;
  const named = pending.find((h) => h.household.id === namedId) ?? null;
  if (named) {
    const tag = homeTag(named);
    return out(
      [
        {
          household_id: null,
          body: W(named).consentLater(tag),
          buttons: W(named).yesNo,
        },
      ],
      [],
      { type: "consent", household_ids: [named.household.id], expires_at: expiry },
    );
  }
  return null;
}

/**
 * "Today I will make dosa", when the plan says rajma: the plan goes in front of the reply, and
 * her words still go to the family. What she will make being the plan needs no answer. "I don't understand"
 * said along with other things gets the plan too.
 */
function decideForHomes(input: CookInput, repeated = false): CookDecision {
  const parts = input.reading.parts;
  const makes = parts.filter((p) => p.k === "makes");
  const lost = parts.length > 1 && parts.some((p) => p.k === "explain");
  if (!makes.length && !lost) return decideNote(input, repeated);
  const id = (input.open?.type === "say_again" ? input.open.household_id : questionHome(input.open)) ?? input.last_home?.household_id;
  const f = input.homes.find((h) => h.household.id === id) ?? (input.homes.length === 1 ? input.homes[0]! : null);
  if (!f) return decideNote(input, repeated);
  const today = ist(input.now).date;
  const planned = (add: number) => mealsOfDay(f, addDays(today, add)).filter((m) => m.dishes.length && !m.no_cooking);
  const asPlanned = (p: (typeof makes)[number]) =>
    (p.day === null ? [0, 1] : [p.day]).some((add) => {
      const names = planned(add).flatMap((m) => m.dishes.flatMap((d) => [d.name, ...d.ingredients.flatMap((i) => [i.name, ...i.names])])).flatMap((n) => n.split(/[\s()-]+/)).filter(Boolean);
      return p.dish.every((w) => names.some((n) => soundsSame(n, w)));
    });
  const other = makes.filter((p) => !asPlanned(p));
  const kept = parts.filter((p) => !makes.includes(p as (typeof makes)[number]) || other.includes(p as (typeof makes)[number]));
  if (!kept.length) kept.push({ k: "yes" });
  // Only said she will make what is planned: an okay, which never answers a waiting question.
  const okay = kept.length === 1 && makes.length > 0 && !other.length && kept[0]!.k === "yes";
  const d = decideNote({ ...input, ...(okay ? { text: "thank you" } : {}), reading: { ...input.reading, parts: kept } }, repeated);
  const w = W(f);
  const lines = [0, 1].flatMap((add) => planned(add).filter((m) => !m.cooked_at).map((m) => `*${dishTitle(f, m, input.now).toUpperCase()}*: ${listHindi(m.dishes.map((x) => x.name), w.and)}`));
  const [head, ...rest] = d.replies;
  if (!(other.length || lost) || !lines.length || !head || head.household_id !== f.household.id) return d;
  const tag = `${homeTag(f)}: `;
  const said = head.body.startsWith(tag) ? head.body.slice(tag.length) : head.body;
  return { ...d, replies: [{ ...head, body: `${tag}${w.planIs}\n${lines.join("\n")}\n\n${capital(said)}` }, ...rest] };
}

/** The questions a plain "theek hai ji" answers. */
const YES_TAKES = new Set<OpenQuestion["type"]>(["check", "confirm_dish", "confirm_missing", "confirm_leave", "confirm_note"]);

/** Everything else, for the homes she has said Haan for. */
function decideNote(input: CookInput, repeated = false): CookDecision {
  if (input.open?.type === "say_again" && !repeated) {
    const back = input.open.back;
    const d = decideForHomes({ ...input, open: back }, true);
    return d.question === "keep" ? { ...d, question: back } : d;
  }
  const { homes, now } = input;
  const out = (replies: Out[], actions: CookAction[] = [], question: OpenQuestion | null | "keep" = "keep", household_id: string | null = null): CookDecision => ({ replies, actions, question, household_id });
  const expiry = new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();

  let open = input.open && Date.parse(input.open.expires_at) > now.getTime() ? input.open : null;
  const heard = hear(input.reading.parts);
  let intent = intentOf(input, heard, open);
  if (open && YES_TAKES.has(open.type) && isYes(input.text)) intent = { kind: "yes" };
  const byId = new Map(homes.map((h) => [h.household.id, h]));
  if (open?.type === "arrived" && !byId.has(open.household_id)) open = null;
  // Her Haan the next morning: the day it was for has turned, so what was missing is read back once more.
  if (!open && !repeated && input.open?.type === "confirm_missing" && input.open.missing.length && (intent.kind === "yes" || isYes(input.text)) && now.getTime() - askedAt(input.open) < 24 * 3600_000) {
    const f = byId.get(input.open.household_id);
    if (f) return confirmFirst(f, { date: null, meal_ids: [], today: null, ...(input.open.also?.note ? { also: { note: input.open.also.note } } : {}) }, input.open.missing, now);
  }
  const lastHome = input.last_home && now.getTime() - Date.parse(input.last_home.at) < QUESTION_LIFETIME_MS ? input.last_home.household_id : null;
  const which = whichHome({ message: input.text, homes: cookHomes(homes), openConversationLinkId: questionHome(open) ?? lastHome, now: ist(now).time });
  const named = which.kind === "home" && which.because === "named" ? byId.get(which.link_id) ?? null : null;
  // A home is never guessed from the time of day: with two homes she names the one she means.
  const guessed = which.kind === "home" && which.because === "time_slot" && homes.length > 1;
  const resolved = which.kind === "home" && !guessed ? byId.get(which.link_id) ?? null : null;

  // She names a home, or says hello: the visit reply for that home.
  // With something said about it ("Sharma, atta khatam"), what she said is taken for that home instead.
  const greeting = intent.kind === "menu" || (parseCook(input.text).kind === "free" && (intent.kind === "yes" || intent.kind === "no" || intent.kind === "wait"));
  if (named && open?.type === "which_home" && open.note && !heard.says && (intent.kind === "free" || greeting)) return forNamedHome(input, named, open.note);
  if (named && open && questionHome(open) && questionHome(open) !== named.household.id && heard.says) open = null;
  if (named && ((intent.kind === "free" && !heard.says) || greeting)) {
    const v = visitReply(named, now);
    // One home at a time: naming another home closes the one she was talking about.
    const before = lastHome && lastHome !== named.household.id ? byId.get(lastHome) ?? null : null;
    const replies = before && v.replies[0] ? [{ ...v.replies[0], body: `${W(named).switchedHome(shortName(before), shortName(named))}\n\n${v.replies[0].body}` }, ...v.replies.slice(1)] : v.replies;
    const d = out(replies, v.actions, v.question ?? null, named.household.id);
    return open?.type === "confirm_missing" ? { ...d, waiting: open } : d;
  }

  // A name none of her homes has: say so. Never another home's food because part of the name fits.
  if (which.kind === "unknown_name" && (intent.kind === "free" || intent.kind === "menu")) {
    const a = askWhichHome(homes, expiry);
    const w = W(homes[0]);
    const said = which.said.replace(/[*_~`\s]+/g, " ").trim().slice(0, 60);
    return out([{ household_id: null, body: `${w.homeNotLinked(said)}\n\n${w.whichHome(optionLines(a.question))}` }], [], a.question);
  }

  // Two of her homes fit the name she wrote: she says which one.
  if (which.kind === "ask" && which.because === "same_name" && (intent.kind === "free" || intent.kind === "menu")) {
    return askOrNone(which.options.map((o) => byId.get(o.link_id)!), expiry);
  }

  if (saysStop(input.text)) {
    const f = byId.get(questionHome(open) ?? "") ?? resolved;
    return out([{ household_id: f?.household.id ?? null, body: homes.length > 1 ? capital(W(f ?? homes[0]).stopped) : tagged(f, W(f ?? homes[0]).stopped) }], [{ type: "no_asking" }], open?.type === "arrived" ? null : "keep", f?.household.id ?? null);
  }

  // "Start" after Stop: she may be messaged first again. Not that the cooking has begun.
  if (input.cook?.stopped && saysStart(input.text)) {
    const f = byId.get(questionHome(open) ?? "") ?? resolved;
    return out([{ household_id: f?.household.id ?? null, body: homes.length > 1 ? capital(W(f ?? homes[0]).ok) : tagged(f, W(f ?? homes[0]).ok) }], [{ type: "asking_ok" }], "keep", f?.household.id ?? null);
  }

  // Buttons and short commands work at any time.
  const home = resolved;
  if (open?.type === "arrived" && byId.has(open.household_id)) {
    const f = byId.get(open.household_id)!;
    const today = ist(now).date;
    const reply = (body: string, actions: CookAction[] = []) => out([{ household_id: f.household.id, body: `${homeTag(f)}: ${body}` }], actions, null, f.household.id);
    // Only the button's own words are a day off at once; any other "nahi" is asked about first.
    if (!input.voice && isNotToday(input.text)) return reply(W(f).notTodayDone, takeLeave([f], today, now).actions);
    // "Nahi, kal aaungi": not today. ("Kal nahi aaungi" is tomorrow's day off.)
    const tomorrowInstead = /^(aaj )?(nahi|nahin|nhi|no|नहीं) (?!.*(nahi|nahin|nhi|not|नहीं)).*(kal|parso|tomorrow|कल|परसों) .*(aa|आ|come|coming)/.test(clean(input.text));
    if (intent.kind === "no" && !saysComing(input.text) || tomorrowInstead) {
      return out([{ household_id: null, body: capital(W(f).leaveAsk(leaveDays(W(f), [today], today), f.household.name)), buttons: W(f).yesNo }], [], { type: "confirm_leave", date: today, household_ids: [f.household.id], expires_at: expiry });
    }
    // On the way: the question stays open quietly, so its buttons still work when she gets there.
    if (saysComing(input.text) || (intent.kind === "wait" && !heard.tell.length)) return { ...reply(W(f).ok), question: "keep" };
    if (intent.kind === "yes" || intent.kind === "thanks" || intent.kind === "menu" || (intent.kind === "free" && !heard.says && !heard.tell.length && !heard.items.length && input.text.trim())) {
      const v = visitReply(f, now);
      return out(v.replies, v.actions, v.question ?? null, f.household.id);
    }
    // Anything else is taken as it always is, for this home. The arrival question isn't sent again, but
    // its buttons still work: "aaj thoda late aaungi", and then Haan ji at the door.
    const d = decideNote({ ...input, open: null, last_home: { household_id: f.household.id, at: now.toISOString() } }, repeated);
    const there = intent.kind === "started" || intent.kind === "cooked"; // cooking already: nothing left to ask
    return d.question === "keep" && there ? { ...d, question: null } : d;
  }
  if (intent.kind === "login") {
    return out([loginReply(homes)], [{ type: "login_link" }]);
  }
  if (intent.kind === "wait") {
    const f = byId.get(questionHome(open) ?? "") ?? home;
    return out([{ household_id: f?.household.id ?? null, body: tagged(f, open ? W(f ?? homes[0]).takeYourTime : W(f ?? homes[0]).thanksBack) }], [], "keep", f?.household.id ?? null);
  }
  const askedCooked = open?.type === "confirm_cooked" ? byId.get(open.household_id) ?? null : null;
  if (open?.type === "confirm_cooked" && askedCooked && home === askedCooked && (intent.kind === "cooked" || intent.kind === "yes" || intent.kind === "no")) {
    return answerCooked(askedCooked, open, intent.kind !== "no", now, expiry);
  }
  if (intent.kind === "started" || intent.kind === "cooked") {
    if (!home) return askOrNone(homes, expiry);
    const p = intent.kind === "started" ? startCooking(home, now, mealsInHand(home, now)) : doneCooking(home, now, (intent.kind === "cooked" && intent.meal) || mealsInHand(home, now));
    return out(p.replies, p.actions, "keep", home.household.id);
  }
  if (intent.kind === "not_clear" && home && open?.type !== "check" && open?.type !== "confirm_dish") {
    // No check waiting (or already answered): today's dishes and the next cooking day's, by name.
    const today = ist(now).date;
    const next = nextDay(home, now);
    const ids = (d: IsoDate) => mealsOfDay(home, d).filter((m) => m.id && m.dishes.length && !m.no_cooking && !m.cooked_at).map((m) => m.id);
    const q = { date: next, meal_ids: ids(next), today: ids(today).length ? { date: today, meal_ids: ids(today) } : null };
    if (q.meal_ids.length || q.today) {
      const p = explainCheck(home, q, now, false);
      // A read-back was waiting: it is asked again under the dishes.
      const again = open?.type === "confirm_missing" ? askAgain(open, byId, now) : null;
      return out([...p.replies, ...(again ? [{ household_id: home.household.id, body: `${homeTag(home)}: ${again.line}`, buttons: again.buttons }] : [])], p.actions, "keep", home.household.id);
    }
  }
  if (intent.kind === "made_other" || intent.kind === "swap") {
    if (!home) return askOrNone(homes, expiry);
    const p = intent.kind === "made_other" ? askWhatMade(home, now) : swapMade(home, intent.today_id, intent.meal_id, now);
    return out(p.replies, p.actions, "keep", home.household.id);
  }
  if (intent.kind === "ran_out" || (intent.kind === "something_missing" && !open)) {
    if (!home) return askOrNone(homes, expiry);
    return out([{ household_id: home.household.id, body: `${homeTag(home)}: ${W(home).whatRanOut}` }], [], { type: "what_missing", household_id: home.household.id, date: null, meal_ids: [], tries: 0, expires_at: expiry }, home.household.id);
  }
  if (intent.kind === "leave") {
    const today = ist(now).date;
    const dates = heard.leave ? leaveDates(heard.leave, today) : [intent.when === "tomorrow" ? addDays(today, 1) : today];
    const w = W(homes[0]);
    // "Sharma, kal nahi aaungi" is about that home only; with no name, every home.
    const off = named ? [named] : homes;
    const d = out(
      [{ household_id: null, body: capital(w.leaveAsk(leaveDays(w, dates, today), listHindi(off.map((h) => h.household.name), w.and))), buttons: w.yesNo }],
      [],
      { type: "confirm_leave", date: dates[0]!, ...(dates.length > 1 ? { dates } : {}), household_ids: off.map((h) => h.household.id), expires_at: expiry },
    );
    return open?.type === "confirm_missing" ? { ...d, waiting: open } : d;
  }

  // A voice note that came out as words nobody knows: "say it once more" before anyone is told anything.
  if (input.voice && !repeated && home && intent.kind === "free" && heard.tell.length && !heard.says && !heard.items.length && open?.type !== "which_item") {
    const back = open && open.type !== "consent" && open.type !== "say_again" && open.type !== "confirm_note" ? open : null;
    return out([{ household_id: home.household.id, body: `${homeTag(home)}: ${W(home).sayAgain}` }], [], { type: "say_again", household_id: home.household.id, back, expires_at: expiry }, home.household.id);
  }

  // Answers to the question we asked.
  if (open) {
    switch (open.type) {
      case "confirm_note": {
        const f = byId.get(open.household_id);
        if (!f) break;
        if (intent.kind === "yes") {
          // After "Kuch kam hai" her words were the answer; any other waiting question is asked again.
          const back = open.back && open.back.type !== "what_missing" ? ({ ...open.back, expires_at: expiry } as OpenQuestion) : null;
          return { ...passOnWords(open.words, true, f, back, now, open.title), question: back };
        }
        if (intent.kind === "no") return out([{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).noteNo}` }], [], open.back ? ({ ...open.back, expires_at: expiry } as OpenQuestion) : null, f.household.id);
        break;
      }
      case "consent":
        break;
      case "confirm_cooked":
        // "Kuch kam hai", "sab hai" or "paneer nahi hai" instead: that answers the ingredients question behind it.
        if (open.check && (intent.kind === "something_missing" || intent.kind === "all_there" || intent.kind === "free")) {
          const d = decideForHomes({ ...input, open: open.check });
          // Whatever is asked again now is the ingredients question, so that is what her next answer is for.
          return d.question === "keep" ? { ...d, question: open.check } : d;
        }
        break;
      case "which_home": {
        if (intent.kind === "number") {
          const pick = open.options.find((o) => o.number === intent.n);
          const f = pick ? byId.get(pick.household_id) : null;
          if (f && open.note) return forNamedHome(input, f, open.note);
          if (f) {
            const v = visitReply(f, now);
            return out(v.replies, v.actions, v.question ?? null, f.household.id);
          }
        }
        break;
      }
      case "confirm_leave": {
        if (intent.kind === "yes") {
          const fs = open.household_ids.map((id) => byId.get(id)).filter(Boolean) as HomeFacts[];
          const p = takeLeaves(fs, open.dates ?? [open.date], now);
          return out(p.replies, p.actions, null);
        }
        if (intent.kind === "no") {
          const names = open.household_ids.map((id) => byId.get(id)?.household.name).filter(Boolean) as string[];
          return out([{ household_id: null, body: W(homes[0]).leaveNo(listHindi(names, W(homes[0]).and)) }], [], null);
        }
        break;
      }
      case "confirm_dish": {
        const f = byId.get(open.household_id);
        if (!f) break;
        if (intent.kind === "yes" || intent.kind === "all_there") return answerDish(f, open, true, now, expiry);
        if (intent.kind === "no" || intent.kind === "not_clear") return answerDish(f, open, false, now, expiry);
        if (intent.kind === "free" || intent.kind === "something_missing") {
          // "Paneer nahi hai" in between: read back as always, and the dish questions go on after her Haan.
          const d = takeNote(f, heard, { ...noteFor(input.text, f, now), after: { queue: open.queue, done: open.done ?? 0, ...(open.together ? { together: true } : {}) } }, false, now, expiry);
          if (d) return d;
        }
        break;
      }
      case "which_item": {
        const f = byId.get(open.household_id);
        if (f && intent.kind !== "menu") return answerThing(f, open, input, heard, intent, now, expiry);
        break;
      }
      case "check":
      case "what_missing":
      case "confirm_missing": {
        const f = byId.get(open.household_id);
        if (!f) break;
        const checked = (open.date || open.today) ? open : null;
        // "Paneer" … "nahi hai" in two messages: it could be the rest of the thing or an answer, so it is read back again.
        if (open.type === "confirm_missing" && /^((nahi|nahin|nhi|nai|नहीं) )?(hai|hain|h|he|है|हैं)$/.test(clean(input.text))) {
          const a = askAgain(open, byId, now)!;
          return out([{ household_id: f.household.id, body: tagged(f, a.line), buttons: a.buttons! }], [], "keep", f.household.id);
        }
        if (open.type === "confirm_missing" && intent.kind === "yes" && !saysLeaveIt(input.text) && !saysFound(input.text)) {
          // With "kal nahi aaungi" in the same note, tomorrow's dishes are not asked about.
          const g = open.also?.leave && f.schedule ? { ...f, schedule: { ...f.schedule, leave_dates: [...f.schedule.leave_dates, ...open.also.leave] } } : f;
          const d = withAlso(f, open.also, checked ? applyCheck(g, open, open.missing, now) : open.missing.length ? applyMissing(f, open, now) : null, now);
          // The dish questions her note interrupted go on from where they stopped.
          const rest = open.after && !d.question ? askDish(g, { type: "confirm_dish", household_id: f.household.id, queue: open.after.queue, ...(open.after.together ? { together: true } : {}), done: open.after.done, expires_at: expiry }, now) : null;
          return rest ? { ...d, replies: d.replies.length ? [...d.replies.slice(0, -1), joined(d.replies.at(-1)!, rest.out)] : [rest.out], question: rest.question } : d;
        }
        // "Mat mangwao", "rehne do", "haan mil gaya": what was read back is not wanted. Never listed.
        // (A thing she names as found is taken off on its own, below.)
        const listed = open.type === "confirm_missing" ? open.missing.map((m) => m.item_id) : [];
        const dropped = saysLeaveIt(input.text) ? !heard.items.some((i) => isGone(i.status) && !listed.includes(i.item_id)) : saysFound(input.text) && !heard.items.length;
        if (open.type === "confirm_missing" && !dropped && (intent.kind === "free" || intent.kind === "something_missing")) {
          // More things while the read-back waits: added, and the whole list read back again.
          const d = takeNote(f, heard, open, true, now, expiry, open.missing);
          if (d) return d;
        }
        if (open.type === "confirm_missing" && (intent.kind === "no" || dropped)) {
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).tellAgain}` }], [], { type: "what_missing", household_id: f.household.id, date: open.date, meal_ids: open.meal_ids, today: open.today ?? null, tries: 0, expires_at: expiry }, f.household.id);
        }
        if (open.type !== "confirm_missing" && checked && (intent.kind === "all_there" || (open.type === "check" && intent.kind === "yes"))) {
          return applyCheck(f, checked, [], now);
        }
        if (open.type === "check" && intent.kind === "not_clear") {
          const p = explainCheck(f, open, now, true);
          return out(p.replies, p.actions, { ...open, expires_at: expiry }, f.household.id);
        }
        if (open.type === "check" && (intent.kind === "something_missing" || intent.kind === "no")) {
          const ask: OpenQuestion = { type: "what_missing", household_id: f.household.id, date: open.date, meal_ids: open.meal_ids, today: open.today ?? null, tries: 0, picked: [], expires_at: expiry };
          const list = pickList(f, ask, now);
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).whatMissing(!!list)}`, ...(list ? { list } : {}) }], [], ask, f.household.id);
        }
        // A row tapped in the list: that one thing goes on the list now, and the list comes back for the next.
        if (intent.kind === "pick" && open.type === "what_missing") return pickOne(f, open, intent.key, now, expiry);
        if (intent.kind === "pick_done" && open.type === "what_missing") {
          const picked = pickedThings(f, open, now);
          if (picked.length) return confirmFirst(f, open, picked, now);
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).pickDone}` }], [], null, f.household.id);
        }
        if (intent.kind === "free" || intent.kind === "something_missing") {
          // What she says is missing is read back once; her Haan sends it to the family.
          const d = takeNote(f, heard, open, true, now, expiry, open.type === "what_missing" ? pickedThings(f, open, now) : []);
          if (d) return d;
          // "Aloo hai": noted, and the question still stands. Nothing to be sorry about.
          if (heard.items.length && !heard.tell.length) break;
          if (open.type === "what_missing" && input.text.trim()) {
            // A sentence goes to the family as she wrote it, so nothing she says is lost. A single word is asked again.
            const title = `${cookName(f)} says something is missing${checkedDays(open, now)}`;
            if (input.voice && worthPassingOn(input)) return confirmNote(input, f, open, title, expiry);
            if (worthPassingOn(input)) return { ...passOn(input, f, null, now, title), question: null };
            return out([{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).notUnderstoodExample}` }], [], { ...open, tries: open.tries + 1 }, f.household.id);
          }
        }
        break;
      }
    }
  }

  // A note about items with no question open: something ran out today.
  if (home && intent.kind === "free") {
    const d = takeNote(home, heard, noteFor(input.text, home, now), false, now, expiry);
    if (d) return named ? { ...d, actions: [{ type: "last_home", household_id: home.household.id }, ...d.actions] } : d;
  }
  // Something said and two homes: which one, and what she said is kept for her answer.
  if (!home && intent.kind === "free" && heard.says) return askOrNone(homes, expiry, { text: input.text, reading: input.reading, voice: Boolean(input.voice) });

  // A question still waiting for her answer, other than her Haan.
  const asking = open && open.type !== "consent" ? open : null;

  // A row tapped in a list sent earlier, after its question closed: still put on the list.
  if (intent.kind === "pick" && home) {
    const i = home.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients)).find((x) => (x.item_id ?? x.name.toLowerCase()) === intent.key);
    if (i) return confirmFirst(home, { date: null, meal_ids: [], today: null }, [{ item_id: i.item_id, name: i.name, status: "out" }], now);
  }
  if (intent.kind === "pick_done") return out([{ household_id: home?.household.id ?? null, body: tagged(home, W(home ?? homes[0]).thanksBack) }], [], null, home?.household.id ?? null);

  // "Thank you", "ok", 👍: while a question waits, it is asked again (an okay never answers a question
  // she hasn't just seen); otherwise a short thanks back, never the whole menu again.
  if (intent.kind === "thanks" || intent.kind === "yes" || intent.kind === "no") {
    // The dishes she was shown need no second message: the question just stays open.
    const quiet = intent.kind === "thanks" && asking?.type === "confirm_dish";
    const again = asking && !quiet ? askAgain(asking, byId, now) : null;
    if (again) return out([{ household_id: again.home?.household.id ?? null, body: tagged(again.home, again.line), ...(again.buttons ? { buttons: again.buttons } : {}), ...(again.list ? { list: again.list } : {}) }], [], "keep", again.home?.household.id ?? null);
    if (intent.kind !== "no") return out([{ household_id: home?.household.id ?? null, body: tagged(home, W(home ?? homes[0]).thanksBack) }], [], "keep", home?.household.id ?? null);
  }

  // Hello, or the home's name: the visit for her home.
  if (intent.kind === "menu" || intent.kind === "all_there" || intent.kind === "free") {
    if (which.kind === "ask" || guessed) return askOrNone(homes, expiry);
    if (home && intent.kind !== "free") {
      const v = visitReply(home, now);
      return out(v.replies, v.actions, v.question ?? null, home.household.id);
    }
  }

  // Words Sorted can't read go to the family as she wrote them, and a question still waiting is asked again.
  // "Aloo hai" while a question waits: noted, nothing for the family.
  const onlyThere = heard.items.some((i) => i.status !== "bare") && !heard.tell.length;
  if (home && intent.kind === "free" && input.voice && worthPassingOn(input) && !(asking && onlyThere)) return confirmNote(input, home, asking, `${cookName(home)} sent a voice note`, expiry);
  if (home && intent.kind === "free" && worthPassingOn(input) && !(asking && onlyThere)) return passOn(input, home, asking, now);
  const again = asking ? askAgain(asking, byId, now) : null;
  const w = W(home ?? homes[0]);
  // A photo, a sticker or an empty voice note: there are no words to misunderstand.
  const silent = !input.text.trim() ? (input.voice ? w.voiceEmpty : w.noPictures) : null;
  if (silent) return out([{ household_id: home?.household.id ?? null, body: `${tagged(home, silent)}${again ? `\n\n${again.line}` : ""}`, ...(again?.buttons ? { buttons: again.buttons } : {}), ...(again?.list ? { list: again.list } : {}) }], [], "keep", home?.household.id ?? null);
  const noted = again && heard.items.length > 0 && !heard.tell.length;
  const body = again
    ? `${tagged(home, noted ? w.ok : w.sorry)}\n\n${again.line}`
    : tagged(home, w.help(home ? shortName(home) : homes[0] ? shortName(homes[0]) : "ghar ka naam"));
  return out([{ household_id: home?.household.id ?? null, body, ...(again?.buttons ? { buttons: again.buttons } : {}), ...(again?.list ? { list: again.list } : {}) }], [], "keep", home?.household.id ?? null);
}

/** "*Sharma ghar*: shukriya ji", or "Shukriya ji" when no home is known. */
function tagged(f: HomeFacts | null | undefined, words: string): string {
  if (!f) return capital(words);
  // "Kal ke liye: paneer nahi" already has its colon: "*Sharma ghar*, kal ke liye: paneer nahi".
  const lower = /^I\b/.test(words) ? words : words.charAt(0).toLowerCase() + words.slice(1);
  return /^[^:]{1,20}: /.test(words) ? `${homeTag(f)}, ${lower}` : `${homeTag(f)}: ${lower}`;
}

/** A sentence or a voice note is passed on; a single word Sorted doesn't know is not. */
function worthPassingOn(input: CookInput): boolean {
  if (!input.text.trim()) return false;
  return Boolean(input.voice) || clean(input.text).split(" ").filter((w) => /\p{L}/u.test(w)).length >= 2;
}

/** Her words, as she wrote or said them, go to the family; she is told, and any open question is asked again. */
function passOn(input: CookInput, f: HomeFacts, asking: OpenQuestion | null, now: Date, title?: string): CookDecision {
  return passOnWords(input.text, Boolean(input.voice), f, asking, now, title);
}

/** A voice note the rules couldn't read: what was heard goes back to her first ("Maine yeh suna: …"), since speech to text can mishear. */
function confirmNote(input: CookInput, f: HomeFacts, back: OpenQuestion | null, title: string, expiry: string): CookDecision {
  const words = input.text.trim().replace(/\s+/g, " ").slice(0, 300);
  const q: OpenQuestion = { type: "confirm_note", household_id: f.household.id, words, title, back: back && back.type !== "confirm_note" ? back : null, expires_at: expiry };
  return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).confirmNote(words)}`, buttons: W(f).yesNo }], actions: [], question: q, household_id: f.household.id };
}

function passOnWords(text: string, voice: boolean, f: HomeFacts, asking: OpenQuestion | null, now: Date, title?: string): CookDecision {
  const input = { text, voice };
  // One thing at a time: only things waiting for her Haan are asked again. Any other question still has its buttons above.
  const again = asking?.type === "confirm_missing" ? askAgain(asking, new Map([[f.household.id, f]]), now) : null;
  const sameHome = again && (!again.home || again.home.household.id === f.household.id);
  const words = input.text.trim().replace(/\s+/g, " ").slice(0, 500);
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).passedOn}${sameHome ? `\n\n${again.line}` : ""}`, ...(sameHome && again.buttons ? { buttons: again.buttons } : {}), ...(sameHome && again.list ? { list: again.list } : {}) }],
    actions: [
      { type: "event", household_id: f.household.id, kind: "cook_note", title: title ?? `${cookName(f)} ${input.voice ? "sent a voice note" : "wrote on WhatsApp"}`, body: `“${words}”`, dedupe: null },
      { type: "last_home", household_id: f.household.id },
    ],
    question: "keep",
    household_id: f.household.id,
  };
}

/** Each dish's ingredients for the check's days, today's first, each thing once, with the cook's word. */
function pickables(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null }, now: Date): { section: string; key: string; ingredient: Ingredient }[] {
  const out: { section: string; key: string; ingredient: Ingredient }[] = [];
  const seen = new Set<string>();
  const add = (label: string, meals: MealRow[]) => {
    for (const m of meals)
      for (const d of m.dishes)
        for (const i of d.ingredients) {
          const key = i.item_id ?? i.name.toLowerCase();
          if (seen.has(key) || (d.left_out ?? []).some((x) => (x.item_id ?? x.name.toLowerCase()) === key)) continue;
          seen.add(key);
          out.push({ section: `${label}: ${d.name}`.slice(0, 24), key, ingredient: i });
        }
  };
  const w = W(f);
  const today = ist(now).date;
  if (q.today) add(capital(w.day(today, today)), mealsOfDay(f, q.today.date).filter((m) => q.today!.meal_ids.includes(m.id)));
  if (q.date) add(capital(w.day(q.date, today)), f.meals.filter((m) => q.meal_ids.includes(m.id)));
  return out;
}

/** The list "Saamaan chuniye" opens: a section a dish, a row a thing, and "Bas, itna hi" once she has picked one. */
function pickList(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; picked?: string[] }, now: Date): PickList | null {
  const picked = new Set(q.picked ?? []);
  const done = picked.size ? 1 : 0;
  const left = pickables(f, q, now).filter((p) => !picked.has(p.key)).slice(0, 10 - done);
  if (!left.length) return null;
  const sections: PickList["sections"] = [];
  for (const p of left) {
    const row = { id: `${PICK_PREFIX}${p.key}`, title: capital(spokenIn(f, p.ingredient)).slice(0, 24) };
    const sec = sections.find((x) => x.title === p.section);
    if (sec) sec.rows.push(row);
    else sections.push({ title: p.section, rows: [row] });
  }
  // Once she has picked something, "Bas, itna hi" comes first, so finishing never means scrolling to the end.
  if (done) sections.unshift({ title: W(f).lang === "en" ? "Done" : "Ho gaya", rows: [{ id: PICK_DONE, title: W(f).pickDoneRow }] });
  return { button: W(f).pickButton, sections };
}

/** One row tapped: that thing is noted and the list comes back. "Bas, itna hi" (or the last row) reads them all back once. */
function pickOne(f: HomeFacts, q: Extract<OpenQuestion, { type: "what_missing" }>, key: string, now: Date, expiry: string): CookDecision {
  const found = pickables(f, q, now).find((p) => p.key === key);
  const i = found?.ingredient ?? f.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients)).find((x) => (x.item_id ?? x.name.toLowerCase()) === key);
  if (!i) return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).pickNotFound}` }], actions: [], question: "keep", household_id: f.household.id };
  const next: Extract<OpenQuestion, { type: "what_missing" }> = { ...q, picked: [...new Set([...(q.picked ?? []), key])], expires_at: expiry };
  const list = pickList(f, next, now);
  if (!list) return confirmFirst(f, next, pickedThings(f, next, now), now);
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${W(f).pickNoted(spokenIn(f, i))} ${W(f).anythingElse}`, list }],
    actions: [],
    question: next,
    household_id: f.household.id,
  };
}

/** The rows she has tapped so far, as missing things. */
function pickedThings(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; picked?: string[] }, now: Date): Missing[] {
  const all = pickables(f, q, now);
  return (q.picked ?? []).flatMap((key) => {
    const i = all.find((p) => p.key === key)?.ingredient ?? f.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients)).find((x) => (x.item_id ?? x.name.toLowerCase()) === key);
    return i ? [{ item_id: i.item_id, name: i.name, status: "out" as const }] : [];
  });
}

/** Her missing things read back once, with Haan ji / Nahi. Nothing is sent to the family until she says Haan. */
function confirmFirst(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; for?: MealFor; after?: DishesLeft; also?: AlsoSaid; chain?: string }, missing: Missing[], now: Date): CookDecision {
  const keyOf = (x: Missing) => x.item_id ?? x.name.toLowerCase();
  const seen = new Map<string, Missing>();
  for (const m of missing) seen.set(keyOf(m), m); // the last word on a thing wins ("paneer nahi" then "paneer kam")
  const list = [...seen.values()];
  const ask: OpenQuestion = { type: "confirm_missing", household_id: f.household.id, date: q.date, meal_ids: q.meal_ids, today: q.today ?? null, missing: list, ...(q.for ? { for: q.for } : {}), ...(q.after ? { after: q.after } : {}), ...(q.also ? { also: q.also } : {}), asked_at: now.toISOString(), chain: q.chain ?? now.toISOString(), expires_at: tillTonight(now) };
  return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${readBackAll(f, ask, now)}`, buttons: W(f).yesNo }], actions: [], question: ask, household_id: f.household.id };
}

/** The open question again, in the same words and with the same buttons, without the home's name in front. */
function askAgain(q: OpenQuestion, byId: Map<string, HomeFacts>, now: Date): { home: HomeFacts | null; line: string; buttons?: string[]; list?: PickList } | null {
  const today = ist(now).date;
  switch (q.type) {
    case "consent":
      return null;
    case "which_home":
      return { home: null, line: W([...byId.values()][0]).whichHome(q.options.map((o) => `${o.number}. ${o.name}`).join("\n")) };
    case "confirm_leave": {
      const names = q.household_ids.map((id) => byId.get(id)?.household.name).filter(Boolean) as string[];
      const w = W([...byId.values()][0]);
      return { home: null, line: capital(w.leaveAsk(leaveDays(w, q.dates ?? [q.date], today), listHindi(names, w.and))), buttons: w.yesNo };
    }
    case "confirm_dish": {
      const f = byId.get(q.household_id);
      const a = f ? askDish(f, q, now) : null;
      // Every dish is in the message above already: only the question comes again.
      if (f && a?.question.together && a.question.queue.length > 1) return { home: f, line: W(f).rightNow, buttons: a.out.buttons };
      return f && a ? { home: f, line: a.out.body.replace(`${homeTag(f)}: `, ""), buttons: a.out.buttons } : null;
    }
    case "confirm_cooked": {
      const f = byId.get(q.household_id);
      const m = f?.meals.find((x) => x.id === q.meal_ids[0]);
      return f && m ? { home: f, line: W(f).cookedAsk(m.meal), buttons: W(f).cookedButtons } : null;
    }
    case "check": {
      const f = byId.get(q.household_id);
      if (!f) return null;
      const w = W(f);
      return { home: f, line: w.checkQuestion(!!q.today, q.date ? w.day(q.date, today) : q.today ? null : w.day(today, today)), buttons: w.checkButtons };
    }
    case "what_missing": {
      const f = byId.get(q.household_id);
      if (!f) return null;
      const list = pickList(f, q, now);
      const ask = W(f).whatMissing(!!list);
      return { home: f, line: capital(ask), ...(list ? { list } : {}) };
    }
    case "confirm_missing": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: readBackAll(f, q, now), buttons: W(f).yesNo } : null;
    }
    case "arrived": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: capital(W(f).arrivedAsk), buttons: W(f).arrivedButtons } : null;
    }
    case "say_again": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: capital(W(f).sayAgain) } : null;
    }
    case "which_item": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: thingLine(f, q), ...(q.options.length ? { buttons: thingButtons(f, q) } : {}) } : null;
    }
    case "confirm_note": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: W(f).confirmNote(q.words), buttons: W(f).yesNo } : null;
    }
  }
}

// ---------- Her steps, the same on WhatsApp and in the app ----------

/**
 * What "shuru" or "ho gaya" is about. One visit a day: every meal of today. Two visits: the meals she
 * was given and hasn't finished, else this visit's, so "ho gaya" after lunch never marks dinner.
 */
function mealsInHand(f: HomeFacts, now: Date): Meal[] | undefined {
  const visit = visitMeals(f, now);
  if (!visit) return undefined;
  const given = mealsOfDay(f, ist(now).date).filter((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && (m.with_cook_at || m.started_at));
  return given.length ? given.map((m) => m.meal) : visit;
}

const isOneOf = (only: Meal | Meal[] | undefined, m: Meal) => !only || (Array.isArray(only) ? only.includes(m) : only === m);

/** Shuru: today's picked meals are locked. `only` narrows it to one meal (the app's button on a meal). */
export function startCooking(home: HomeFacts, now: Date, only?: Meal | Meal[]): Piece {
  const today = ist(now).date;
  const meals = mealsOfDay(home, today).filter((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && isOneOf(only, m.meal));
  const toStart = meals.filter((m) => !m.started_at);
  if (!toStart.length) return { replies: [{ household_id: home.household.id, body: meals.length ? `${homeTag(home)}: ${W(home).ok}` : `${homeTag(home)}: ${W(home).menuNotDecided}` }], actions: [] };
  return {
    replies: [{ household_id: home.household.id, body: `${homeTag(home)}: ${W(home).ok}` }],
    actions: [
      { type: "started", household_id: home.household.id, meal_ids: toStart.map((m) => m.id) },
      { type: "event", household_id: home.household.id, kind: "started", title: `${cookName(home)} started cooking`, body: "Today's menu can't be changed now.", dedupe: `started:${today}:${toStart.map((m) => m.meal).join(",")}` },
      { type: "last_home", household_id: home.household.id },
    ],
  };
}

const MADE_WORDS: Record<Made, string> = { less: "Less than usual", same: "", more: "More than usual" };

/** Ho gaya / Ban gaya: today's meals are cooked. In the app she can add how much she made of each dish. */
export function doneCooking(home: HomeFacts, now: Date, only?: Meal | Meal[], made: { meal: Meal; position: number; made: Made }[] = []): Piece {
  const today = ist(now).date;
  const meals = mealsOfDay(home, today).filter((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && isOneOf(only, m.meal));
  const madeRows: { meal_id: string; position: number; made: Made }[] = [];
  const notes: string[] = [];
  for (const how of ["less", "more"] as const) {
    const names: string[] = [];
    for (const m of meals)
      for (const d of m.dishes)
        if (made.some((x) => x.meal === m.meal && x.position === d.position && x.made === how)) names.push(d.name.toLowerCase());
    if (names.length) notes.push(`${MADE_WORDS[how]}: ${listWords(names)}.`);
  }
  for (const m of meals)
    for (const d of m.dishes) {
      const x = made.find((y) => y.meal === m.meal && y.position === d.position);
      if (x && m.id) madeRows.push({ meal_id: m.id, position: d.position, made: x.made });
    }
  return {
    replies: [{ household_id: home.household.id, body: `${homeTag(home)}: ${W(home).cookedThanks}`, ...(meals.length && laterMeals(home, now).length ? { buttons: [W(home).madeOtherButton] } : {}) }],
    actions: [
      { type: "cooked", household_id: home.household.id, meal_ids: meals.map((m) => m.id), ...(madeRows.length ? { made: madeRows } : {}) },
      ...(meals.length
        ? [{ type: "event" as const, household_id: home.household.id, kind: "cooked", title: `${cookName(home)} is done cooking`, body: [listWords(meals.map((m) => mealWord(m.meal))) + " cooked.", ...notes].join(" "), dedupe: `cooked:${today}:${meals.map((m) => m.meal).join(",")}` }]
        : []),
    ],
  };
}

/** Chhutti: she won't come on this day. Each home is told. */
// ---------- She made another day's dish ----------

/** Later meals she could have made today instead: picked, not started, within the next week. Nearest first, nine at most (a WhatsApp list holds ten rows). */
export function laterMeals(f: HomeFacts, now: Date): MealRow[] {
  const today = ist(now).date;
  return f.meals
    .filter((m) => m.id && m.date > today && m.date <= addDays(today, 7) && m.dishes.length && !m.no_cooking && !m.started_at && !m.cooked_at)
    .sort((a, b) => (a.date === b.date ? (a.meal === "lunch" ? -1 : 1) : a.date < b.date ? -1 : 1))
    .slice(0, 9);
}

/** Today's meals she has marked cooked, lunch first. */
const cookedToday = (f: HomeFacts, now: Date): MealRow[] => mealsOfDay(f, ist(now).date).filter((m) => m.id && m.dishes.length && m.cooked_at);

/** The later meal whose day a meal of today took, when she already chose once today. Its dishes are today's original ones. */
const movedAway = (f: HomeFacts, m: MealRow): MealRow | null => (m.swapped_with ? f.meals.find((x) => x.id === m.swapped_with && !x.started_at && !x.cooked_at) ?? null : null);

/**
 * "Kuch aur banaya": the later meals as a list she taps one row of. With lunch and dinner both
 * cooked there is a section for each, so the right one changes places. With nothing to offer,
 * the family is told and she is asked what was made.
 */
export function askWhatMade(f: HomeFacts, now: Date): Piece {
  const w = W(f);
  const today = ist(now).date;
  const later = laterMeals(f, now);
  const cooked = cookedToday(f, now);
  if (!later.length || !cooked.length) {
    return {
      replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.madeOtherTold}` }],
      actions: [{ type: "event", household_id: f.household.id, kind: "made_other", title: `${cookName(f)} made something else today`, body: "It was not today's menu. Sorted asked what was made.", dedupe: `made_other:${today}` }],
    };
  }
  // The day is the row's title (24 characters at most); the dishes go under it in full, so two dishes with alike names are never cut to the same words.
  const per = Math.max(1, Math.floor(9 / cooked.length));
  const sections = cooked.map((mine) => ({
    title: (cooked.length > 1 ? w.insteadOf(w.today(mine.meal)) : w.madeOtherList).slice(0, 24),
    rows: later.slice(0, per).map((m) => ({ id: `${SWAP_PREFIX}${mine.id}:${m.id}`, title: w.nextTitle(m.date, today, m.meal).plain.slice(0, 24), description: m.dishes.map((d) => d.name).join(", ").slice(0, 72) })),
  }));
  sections[sections.length - 1]!.rows.push({ id: `${SWAP_PREFIX}none`, title: w.madeOtherNone, description: "" });
  return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.madeOtherAsk}`, list: { button: w.madeOtherList, sections } }], actions: [] };
}

/**
 * The row she tapped: that later meal and today's change places, she is told what the later day
 * is now, and the family is told at once. A second tap first puts back what the first one moved,
 * so a wrong tap is put right; tapping the meal that was moved away only undoes it.
 */
export function swapMade(f: HomeFacts, todayId: string | null, mealId: string | null, now: Date): Piece {
  const w = W(f);
  const today = ist(now).date;
  // A row of a list sent before her first choice still names today's meal by its old id: that meal now sits where the first choice was.
  const mine = todayId ? cookedToday(f, now).find((m) => m.id === todayId) ?? cookedToday(f, now).find((m) => m.swapped_with === todayId) ?? null : null;
  const other = mealId ? laterMeals(f, now).find((m) => m.id === mealId) ?? null : null;
  // The same row again: it is already so.
  if (mine && mealId && mine.id === mealId) return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.thanksBack}` }], actions: [] };
  if (!other || !mine) {
    return {
      replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${mealId ? w.madeOtherNothing : w.madeOtherTold}` }],
      actions: mealId ? [] : [{ type: "event", household_id: f.household.id, kind: "made_other", title: `${cookName(f)} made something else today`, body: "It was not today's menu, and not a dish planned for the coming days. Sorted asked what was made.", dedupe: `made_other:${today}` }],
    };
  }
  const names = (m: MealRow) => m.dishes.map((d) => d.name);
  const first = movedAway(f, mine); // she chose once already: `mine` holds that choice, `first` holds today's original dishes
  const undo = first?.id === other.id; // she taps the original: it was made after all
  const made = names(other); // what was really cooked today
  const moved = undo ? names(mine) : names(first ?? mine); // what goes to a later day instead
  const slot = undo ? first! : other; // the later day whose food changes
  const when = `${dayName(slot.date)}'s ${slot.meal}`;
  const body = undo
    ? `Today's ${mine.meal} was ${listWords(made)} after all. ${when} is ${listWords(moved)} again.`
    : `Today's ${mine.meal} was ${listWords(made)}, not ${listWords(names(first ?? mine))}. Sorted swapped the two: ${when} is now ${listWords(moved)}, and its groceries moved with it.${first ? ` ${dayName(first.date)}'s ${first.meal} is ${listWords(names(mine))} again.` : ""} Change it in Meals if you want something else.`;
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.swapped(listHindi(made.map((x) => x.toLowerCase()), w.and), w.nextTitle(slot.date, today, slot.meal).plain, listHindi(moved.map((x) => x.toLowerCase()), w.and))}` }],
    actions: [
      { type: "swap", household_id: f.household.id, today_id: mine.id, other_id: other.id },
      { type: "event", household_id: f.household.id, kind: "meals_swapped", title: `${cookName(f)} made ${listWords(made)} today`, body, dedupe: null },
    ],
  };
}

export function takeLeave(homes: HomeFacts[], date: IsoDate, now: Date, via: Via = "whatsapp"): Piece {
  const today = ist(now).date;
  const where = via === "app" ? "in the app" : "on WhatsApp";
  // Already cooked here today: only the rest of the day is off, not the visit that was made.
  const evening = date === today ? homes.filter((f) => mealsOfDay(f, today).some((m) => m.cooked_at)) : [];
  const whole = homes.filter((f) => !evening.includes(f));
  return {
    replies: [{ household_id: null, body: W(homes[0]).leaveDone(listHindi(homes.map((f) => f.household.name), W(homes[0]).and)) }],
    actions: [
      ...(whole.length ? [{ type: "leave" as const, household_ids: whole.map((f) => f.household.id), date }] : []),
      ...evening.map((f) => ({
        type: "event" as const,
        household_id: f.household.id,
        kind: "cook_leave",
        title: `${cookName(f)} isn't coming back today`,
        body: `${pronouns(f.cook?.gender).They} said so ${where}. The rest of today's food is up to you.`,
        dedupe: `leave:${date}:rest`,
      })),
      ...whole.map((f) => ({
        type: "event" as const,
        household_id: f.household.id,
        kind: "cook_leave",
        title: date === today ? `${cookName(f)} isn't coming today` : `${cookName(f)} won't come on ${dayName(date)}`,
        body: date === today ? `${pronouns(f.cook?.gender).They} said so ${where}. Today's food is up to you.` : `${pronouns(f.cook?.gender).They} said so ${where}. ${dayName(date)}'s food is up to you, and the next check moves to today's visit.`,
        dedupe: `leave:${date}`,
      })),
    ],
  };
}

/**
 * What she found missing, saved and told to the family. With a date it is her check for that
 * cooking day (an empty list means everything is there); without one, something ran out today.
 */
export function reportMissing(home: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; missing: Missing[] }, now: Date): Piece {
  const d = applyMissing(home, q, now);
  return { replies: d.replies, actions: d.actions };
}

function askWhichHome(homes: HomeFacts[], expiry: string): Piece & { question: Extract<OpenQuestion, { type: "which_home" }> } {
  // Homes with the very same name are told apart by the time she comes.
  const name = (h: HomeFacts) => {
    const same = homes.filter((x) => x.household.name.trim().toLowerCase() === h.household.name.trim().toLowerCase()).length > 1;
    return same && h.schedule?.arrives_at ? `${h.household.name} (${h.schedule.arrives_at})` : h.household.name;
  };
  const options = homes.map((h, i) => ({ number: i + 1, household_id: h.household.id, name: name(h) }));
  return {
    replies: [{ household_id: null, body: W(homes[0]).whichHome(optionLines({ options })) }],
    actions: [],
    question: { type: "which_home", options, expires_at: expiry },
  };
}

const optionLines = (q: { options: { number: number; name: string }[] }) => q.options.map((o) => `${o.number}. ${o.name}`).join("\n");

function askOrNone(homes: HomeFacts[], expiry: string, note?: { text: string; reading: Reading; voice: boolean }): CookDecision {
  const a = askWhichHome(homes, expiry);
  return { replies: a.replies, actions: [], question: note ? { ...a.question, note } : a.question, household_id: null };
}

/** A readable name for an item that is on none of this home's dishes: "green_peas" is "Green peas". */
const fromId = (id: string) => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/_/g, " ");

const homeItems = (f: HomeFacts): Map<string, string> => {
  const names = new Map<string, string>();
  for (const m of f.meals) for (const d of m.dishes) for (const i of d.ingredients) if (i.item_id && !names.has(i.item_id)) names.set(i.item_id, i.name);
  return names;
};

const homeThings = (f: HomeFacts) => f.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients.flatMap((i) => (i.item_id ? [{ id: i.item_id, name: i.name, names: i.names }] : [])))).filter((i, n, all) => all.findIndex((x) => x.id === i.id) === n);

/** What she says is missing, what she says is there, and what isn't clear. listing: asked "what's missing?", a bare list of items means they are missing. */
function stockFrom(f: HomeFacts, h: Heard, listing: boolean): { missing: Missing[]; there: Set<string>; unclear: UnclearThing[] } {
  const names = homeItems(f);
  const missing: Missing[] = [];
  const there = new Set<string>();
  const put = (id: string, status: "out" | "low") => missing.push({ item_id: id, name: names.get(id) ?? fromId(id), status });
  for (const i of h.items) {
    if (i.status === "out" || i.status === "spoiled") put(i.item_id, "out");
    else if (i.status === "low" || i.status === "some") put(i.item_id, "low");
    else if (i.status === "bare") listing && put(i.item_id, "out");
    else there.add(i.item_id);
  }
  // A plain "dal" or "mirchi" means the one in this home's food, when there is exactly one ("dal khatam" in a home cooking dal tadka is toor dal).
  const unclear = h.things.filter((t) => {
    if (t.hint !== "dal" && t.hint !== "chilli") return true;
    const own = COULD_BE[t.hint].filter((id) => names.has(id));
    if (own.length !== 1) return true;
    if (!missing.some((m) => m.item_id === own[0])) put(own[0]!, t.status);
    return false;
  });
  return { missing, there, unclear };
}

type NoteBase = { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; for?: MealFor; after?: DishesLeft; also?: AlsoSaid; chain?: string };

/**
 * A note with several things in it. Food she says is cooked is saved at once; an unclear thing is asked
 * about; everything else is read back in one line, and goes to the family only after her Haan.
 * Null: nothing here to act on (her words may still go to the family as they are).
 */
function takeNote(f: HomeFacts, h: Heard, base: NoteBase, listing: boolean, now: Date, expiry: string, before: Missing[] = []): CookDecision | null {
  const s = stockFrom(f, h, listing);
  const step = h.cooked ? doneCooking(f, now, h.cooked.meal ?? mealsInHand(f, now)) : h.started ? startCooking(f, now, mealsInHand(f, now)) : null;
  const first = (d: CookDecision | null): CookDecision | null => (!step ? d : { replies: [...step.replies, ...(d?.replies ?? [])], actions: [...step.actions, ...(d?.actions ?? [])], question: d?.question ?? "keep", household_id: f.household.id });
  const today = ist(now).date;
  // Said twice, told once.
  const had = base.also?.note ?? "";
  const note = [had, ...h.tell.filter((t) => !clean(had).includes(clean(t)))].filter(Boolean).join(", ");
  const leave = h.leave ? leaveDates(h.leave, today) : base.also?.leave;
  const also: AlsoSaid | undefined = note || leave ? { ...(note ? { note } : {}), ...(leave ? { leave } : {}) } : undefined;
  const q: NoteBase = { ...base, also };
  const kept = before.filter((m) => !m.item_id || !s.there.has(m.item_id));
  const missing = [...kept, ...s.missing];
  if (s.unclear.length) return first(askThing(f, q, s.unclear, missing, now, expiry));
  if (s.missing.length || h.leave || kept.length < before.length || (before.length && h.tell.length)) {
    if (missing.length || also) return first(confirmFirst(f, q, missing, now));
    // Everything she named turned out to be there: back to the question it came from.
    const w = W(f);
    if (!base.date && !base.today) return first({ replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.ok}` }], actions: [], question: null, household_id: f.household.id });
    const check: OpenQuestion = { type: "check", household_id: f.household.id, date: base.date, meal_ids: base.meal_ids, today: base.today ?? null, expires_at: expiry };
    const again = askAgain(check, new Map([[f.household.id, f]]), now)!;
    return first({ replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.ok}\n\n${again.line}`, buttons: again.buttons }], actions: [], question: check, household_id: f.household.id });
  }
  // "Sab hai, gas khatam hone wali hai": the check is answered, and the rest goes to the family.
  if (h.all_there && listing && !before.length && (base.date || base.today)) return first(withAlso(f, also, applyCheck(f, base, [], now), now));
  if (step) return first(note ? withAlso(f, { note }, null, now) : null);
  return null;
}

/** "Hari wali cheez kya hai ji?", with the two likeliest things from this home's food as buttons. */
function askThing(f: HomeFacts, q: NoteBase, things: UnclearThing[], missing: Missing[], now: Date, expiry: string): CookDecision {
  const w = W(f);
  const t = things[0]!;
  const names = homeItems(f);
  const likely = t.hint && t.hint !== "all" ? COULD_BE[t.hint].filter((id) => !missing.some((m) => m.item_id === id)) : [];
  const own = likely.filter((id) => names.has(id));
  // Two kinds of kaddu or chilli are worth asking about even when neither is on the menu.
  const near = t.unknown ? soundsNearest(t.words, homeThings(f).filter((i) => !missing.some((m) => m.item_id === i.id))) : [];
  const options = near.length ? near.map((id) => ({ item_id: id, name: names.get(id)! })) : (own.length ? own : t.hint === "kaddu" || t.hint === "nenua" || t.hint === "chilli" ? likely : []).slice(0, 2).map((id) => ({ item_id: id, name: names.get(id) ?? fromId(id) }));
  const ask: Extract<OpenQuestion, { type: "which_item" }> = { type: "which_item", household_id: f.household.id, date: q.date, meal_ids: q.meal_ids, today: q.today ?? null, things, options, missing, ...(q.for ? { for: q.for } : {}), ...(q.after ? { after: q.after } : {}), ...(q.also ? { also: q.also } : {}), expires_at: expiry };
  const got = missing.length ? `${w.noted(listHindi(missing.map((m) => `${spokenOf(f, m)}${m.status === "low" ? w.lowTag : ""}`), w.and))} ` : "";
  return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${got}${thingLine(f, ask)}`, ...(options.length ? { buttons: thingButtons(f, ask) } : {}) }], actions: [], question: ask, household_id: f.household.id };
}

const thingLine = (f: HomeFacts, q: Extract<OpenQuestion, { type: "which_item" }>): string => W(f).whichThing(q.things[0]!.words, q.options.length > 0 && !q.typed);
const thingButtons = (f: HomeFacts, q: Extract<OpenQuestion, { type: "which_item" }>): string[] => [...q.options.map((o) => capital(spokenOf(f, { ...o, status: "out" })).slice(0, 20)), W(f).somethingElse];

/** Her answer to "which one?". Asked once: if it is still not clear, her own words go to the family. */
function answerThing(f: HomeFacts, q: Extract<OpenQuestion, { type: "which_item" }>, input: CookInput, h: Heard, intent: CookIntent, now: Date, expiry: string): CookDecision {
  const t = q.things[0]!;
  const w = W(f);
  const said = clean(input.text);
  const tapped = q.options.find((_, i) => clean(thingButtons(f, q)[i]!) === said);
  const other = said === clean(w.somethingElse);
  // One option offered and a plain Haan: that one.
  const only = intent.kind === "yes" && q.options.length === 1 ? q.options[0] : undefined;
  if ((other || (intent.kind === "no" && q.options.length > 0)) && !q.typed) {
    return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ${w.typeItsName}` }], actions: [], question: { ...q, typed: true, options: [], expires_at: expiry }, household_id: f.household.id };
  }
  const names = homeItems(f);
  const found: Missing[] = tapped ?? only
    ? [{ ...(tapped ?? only)!, status: t.status }]
    : h.items.filter((i) => i.status === "bare" || isGone(i.status)).map((i) => ({ item_id: i.item_id, name: names.get(i.item_id) ?? fromId(i.item_id), status: i.status === "low" ? "low" : t.status }));
  const missing = [...q.missing, ...found];
  const rest = q.things.slice(1);
  const kept = found.length ? null : [t.words, other || !said || intent.kind === "no" || intent.kind === "yes" ? "" : input.text.trim().slice(0, 200)].filter(Boolean).join(": ");
  const note = [q.also?.note, kept].filter(Boolean).join(", ");
  const base: NoteBase = { ...q, also: note || q.also?.leave ? { ...(note ? { note } : {}), ...(q.also?.leave ? { leave: q.also.leave } : {}) } : undefined };
  if (rest.length) return askThing(f, base, rest, missing, now, expiry);
  return confirmFirst(f, base, missing, now);
}

/** After her Haan: her words to the family and her days off, with the missing things that were read back with them. */
function withAlso(f: HomeFacts, also: AlsoSaid | undefined, d: CookDecision | null, now: Date): CookDecision {
  const done: CookDecision = d ?? { replies: [], actions: [], question: null, household_id: f.household.id };
  const extra: Out[] = [];
  const actions: CookAction[] = [];
  if (also?.note) {
    const p = passOnWords(also.note, false, f, null, now);
    actions.push(...p.actions);
    // "Paneer ghar walon ko bata diya" already says it: never told twice.
    if (!done.replies.length && !also.leave?.length) extra.push(...p.replies);
  }
  if (also?.leave?.length) {
    const p = takeLeaves([f], also.leave, now);
    actions.push(...p.actions);
    extra.push(...p.replies);
  }
  // One message, with the question that goes on (the dishes) last, so it is what she answers.
  const [head, ...tail] = done.replies;
  const tag = `${homeTag(f)}: `;
  const off = also?.leave?.length ? `${W(f).leaveNoted(capital(leaveDays(W(f), also.leave, ist(now).date)))} ` : "";
  const first = head && off ? { ...head, body: `${tag}${off}${capital(head.body.replace(tag, ""))}` } : (head ?? extra[0]);
  return { ...done, replies: [...(first ? [first] : []), ...tail], actions: [...done.actions, ...actions] };
}

/** She named the home after saying what she had to say: it is taken for that home now. */
function forNamedHome(input: CookInput, f: HomeFacts, note: { text: string; reading: Reading; voice: boolean }): CookDecision {
  const id = f.household.id;
  const d = decideForHomes({ ...input, homes: [f], open: null, last_home: { household_id: id, at: input.now.toISOString() }, text: note.text, reading: note.reading, voice: note.voice });
  return { ...d, actions: [{ type: "last_home", household_id: id }, ...d.actions], question: d.question === "keep" ? null : d.question, household_id: id };
}

/** "Kal", "kal aur parso ka din", "kal se Shanivaar tak": the days off in her words. */
function leaveDays(w: WaWords, dates: IsoDate[], today: IsoDate): string {
  const run = dates.length > 2 && dates.every((d, i) => i === 0 || d === addDays(dates[i - 1]!, 1));
  return run ? w.fromTo(w.leaveDay(dates[0]!, today), w.leaveDay(dates.at(-1)!, today)) : listHindi(dates.map((d) => w.leaveDay(d, today)), w.and);
}

/** Several days off at once: each day is saved and told to the family; she gets one reply. */
function takeLeaves(homes: HomeFacts[], dates: IsoDate[], now: Date): Piece {
  const each = dates.map((d) => takeLeave(homes, d, now));
  return { replies: each[0]?.replies ?? [], actions: each.flatMap((p) => p.actions) };
}

/** A note with no check open. "Aloo gobi ke liye maida aur capsicum": when the dish before "ke liye" is on the plan, the things are for that meal. */
function noteFor(text: string, f: HomeFacts, now: Date): { date: null; meal_ids: string[]; today: null; for?: MealFor } {
  const base = { date: null, meal_ids: [] as string[], today: null };
  const said = clean(text);
  const at = said.search(/ (ke|k) (liye|lie)( |$)/);
  if (at <= 0) return base;
  const head = ` ${said.slice(0, at)} `;
  const today = ist(now).date;
  const meal = f.meals
    .filter((m) => m.id && m.date >= today && !m.cooked_at && !m.no_cooking)
    .sort((a, b) => (a.date === b.date ? (a.meal === "lunch" ? -1 : 1) : a.date < b.date ? -1 : 1))
    .find((m) => m.dishes.some((d) => head.includes(` ${clean(d.name)} `)));
  return meal ? { ...base, for: { date: meal.date, meal_id: meal.id } } : base;
}

/** The missing things, then her words for the family and her days off: everything she said, before one "Sahi hai ji?". */
function readBackAll(f: HomeFacts, q: Extract<OpenQuestion, { type: "confirm_missing" }>, now: Date): string {
  if (!q.also) return readBackLine(f, q, now);
  const w = W(f);
  const parts = [
    q.missing.length ? readBackLine(f, q, now).slice(0, -w.rightAsk.length).trim() : "",
    q.also.leave ? w.leaveNoted(capital(leaveDays(w, q.also.leave, ist(now).date))) : "",
    q.also.note ? w.willPassOn(q.also.note) : "",
  ];
  return [...parts.filter(Boolean), w.rightAsk].join(" ");
}

/** "Kal ke liye: paneer nahi, tamatar kam. Sahi hai ji?" With today's meals in the check too, each thing under the day that needs it first. */
function readBackLine(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; missing: Missing[]; for?: MealFor }, now: Date): string {
  const w = W(f);
  const today = ist(now).date;
  const said = (xs: Missing[]) => xs.map((m) => `${spokenOf(f, m)} ${w.missingWord(m.status === "low")}`).join(", ");
  const keyOf = (x: { item_id: string | null; name: string }) => x.item_id ?? x.name.toLowerCase();
  const todayMeals = q.today ? mealsOfDay(f, q.today.date).filter((m) => q.today!.meal_ids.includes(m.id)) : [];
  const forToday = q.today && q.date ? q.missing.filter((x) => todayMeals.some((m) => m.dishes.some((d) => d.ingredients.some((i) => keyOf(i) === keyOf(x))))) : [];
  const forNext = q.missing.filter((x) => !forToday.includes(x));
  const lead = (d: IsoDate | null) => w.readBackLead(d && d !== today ? w.day(d, today) : null);
  if (!q.date && !q.today && q.for) return w.readBack(lead(q.for.date), said(q.missing));
  if (!q.date && !q.today && f.schedule) {
    // Something ran out, with no check open: under the day it will go to (as applyMissing decides).
    const next = nextDay(f, now);
    const nowMeals = mealsOfDay(f, today).filter((m) => m.dishes.length && !m.no_cooking);
    const nextMeals = mealsOfDay(f, next).filter((m) => m.dishes.length && !m.no_cooking);
    const uses = (ms: MealRow[], x: Missing) => ms.some((m) => m.dishes.some((d) => d.ingredients.some((i) => keyOf(i) === keyOf(x))));
    const later = q.missing.filter((x) => !uses(nowMeals, x) && uses(nextMeals, x));
    const soon = q.missing.filter((x) => !later.includes(x));
    if (soon.length && later.length) return w.readBack(`${lead(null)}: ${said(soon)}. ${lead(next)}`, said(later));
    if (later.length) return w.readBack(lead(next), said(later));
  }
  if (forToday.length && forNext.length) return w.readBack(`${lead(null)}: ${said(forToday)}. ${lead(q.date)}`, said(forNext));
  const only = forToday.length ? null : q.date ?? (q.today ? q.today.date : null);
  return w.readBack(lead(only), said(q.missing));
}

function spokenOf(f: HomeFacts, m: Missing): string {
  for (const meal of f.meals) for (const d of meal.dishes) for (const i of d.ingredients) if (i.item_id && i.item_id === m.item_id) return spokenIn(f, i);
  return m.item_id ? m.item_id.replace(/_/g, " ") : m.name.toLowerCase();
}

function applyMissing(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; missing: Missing[]; for?: MealFor }, now: Date): CookDecision {
  const today = ist(now).date;
  const cook = cookName(f);
  const date = q.date ?? today;
  const dayMeals = mealsOfDay(f, date).filter((m) => m.dishes.length && !m.no_cooking);
  const missing = missingForDay(dayMeals.length ? dayMeals : mealsOfDay(f, date), q.missing);
  const by = q.date && f.schedule ? neededByFor(f, q.date, q.meal_ids) : null;
  const names = listWords(q.missing.map((m) => `${m.name}${m.status === "low" ? " (running low)" : ""}`));
  const actions: CookAction[] = [];
  if (q.date) {
    actions.push({ type: "check_answer", household_id: f.household.id, date: q.date, meal_ids: q.meal_ids, missing, needed_by: by?.toISOString() ?? null });
    actions.push({
      type: "event",
      household_id: f.household.id,
      kind: q.missing.length ? "check_missing" : "check_ok",
      title: `${cook} checked ${dayName(q.date)}'s food`,
      body: q.missing.length ? `Needed: ${names}.${by ? ` Buy by ${whenLabel(by)}.` : ""} Approve it in Groceries and it goes into the Zepto cart.` : "Everything is at home.",
      dedupe: null,
    });
  } else if (q.for && f.meals.some((m) => m.id === q.for!.meal_id && m.date === q.for!.date && !m.cooked_at)) {
    // She named the dish it is for: the list gets it for that dish's day and meal.
    const meal = f.meals.find((m) => m.id === q.for!.meal_id)!;
    actions.push({ type: "report_missing", household_id: f.household.id, date: meal.date, missing: q.missing.map((x) => ({ ...x, for_meals: [meal.meal] })) });
    actions.push({ type: "event", household_id: f.household.id, kind: "ran_out", title: `${cook} added to your shopping list`, body: `Needed for ${meal.date === today ? "today" : dayName(meal.date)}'s ${meal.meal}: ${names}. Approve it in Groceries and it goes into the Zepto cart.`, dedupe: null });
  } else {
    // Something ran out: for today, unless only the next cooking day's meals need it.
    const keyOf = (x: { item_id: string | null; name: string }) => x.item_id ?? x.name.toLowerCase();
    const uses = (ms: MealRow[], x: Missing) => ms.some((m) => m.dishes.some((d) => d.ingredients.some((i) => keyOf(i) === keyOf(x))));
    const next = f.schedule ? nextDay(f, now) : null;
    const nextMeals = next ? mealsOfDay(f, next).filter((m) => m.dishes.length && !m.no_cooking) : [];
    const later = next ? q.missing.filter((x) => !uses(dayMeals, x) && uses(nextMeals, x)) : [];
    const nowList = q.missing.filter((x) => !later.includes(x));
    if (nowList.length) actions.push({ type: "report_missing", household_id: f.household.id, date: today, missing: missingForDay(dayMeals.length ? dayMeals : mealsOfDay(f, today), nowList) });
    if (next && later.length) actions.push({ type: "report_missing", household_id: f.household.id, date: next, missing: missingForDay(nextMeals, later) });
    const words = (xs: Missing[]) => listWords(xs.map((m) => `${m.name}${m.status === "low" ? " (running low)" : ""}`));
    const body = later.length && next ? [nowList.length ? `Needed today: ${words(nowList)}.` : "", `Needed for ${dayName(next)}: ${words(later)}.`, "Approve it in Groceries and it goes into the Zepto cart."].filter(Boolean).join(" ") : `${names}. Approve it in Groceries and it goes into the Zepto cart.`;
    actions.push({ type: "event", household_id: f.household.id, kind: "ran_out", title: `${cook} added to your shopping list`, body, dedupe: null });
  }
  const body = q.missing.length ? addedLine(f, q.missing) : `${homeTag(f)}: ${W(f).allGood}`;
  return { replies: [{ household_id: f.household.id, body }], actions, question: null, household_id: f.household.id };
}

/** "*Sharma ghar*: paneer aur tamatar (kam) ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!" */
function addedLine(f: HomeFacts, missing: Missing[]): string {
  const w = W(f);
  const things = listHindi([...new Set(missing.map((m) => `${spokenOf(f, m)}${m.status === "low" ? w.lowTag : ""}`))], w.and);
  return `${homeTag(f)}: ${w.added(things)}`;
}

/** " for today and Thursday", " for Thursday", " for today" */
function checkedDays(q: { date: IsoDate | null; today?: TodayCheck | null }, now: Date): string {
  const days = [q.today ? "today" : null, q.date && q.date !== ist(now).date ? dayName(q.date) : q.date ? "today" : null].filter(Boolean) as string[];
  return days.length ? ` for ${listWords([...new Set(days)])}` : "";
}

/**
 * Her answer to a visit's check, saved at once. Each missing thing goes to the day that needs it
 * first: today's (for the meals she is about to cook) or the next cooking day's. An empty list
 * means everything for both days is at home.
 */
function applyCheck(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at?: string }, found: Missing[], now: Date, title?: string): CookDecision {
  const cook = cookName(f);
  const keyOf = (x: { item_id: string | null; name: string }) => x.item_id ?? x.name.toLowerCase();
  const todayMeals = q.today ? mealsOfDay(f, q.today.date).filter((m) => q.today!.meal_ids.includes(m.id)) : [];
  const usedToday = (x: Missing) => todayMeals.some((m) => m.dishes.some((d) => d.ingredients.some((i) => keyOf(i) === keyOf(x))));
  const forToday = q.today ? found.filter((x) => !q.date || usedToday(x)) : [];
  const forNext = q.date ? found.filter((x) => !forToday.includes(x)) : [];
  const actions: CookAction[] = [];
  if (q.today && forToday.length) actions.push({ type: "report_missing", household_id: f.household.id, date: q.today.date, missing: missingForDay(todayMeals.length ? todayMeals : mealsOfDay(f, q.today.date), forToday) });
  const by = q.date && f.schedule ? neededByFor(f, q.date, q.meal_ids) : null;
  if (q.date) {
    const dayMeals = mealsOfDay(f, q.date).filter((m) => m.dishes.length && !m.no_cooking);
    actions.push({ type: "check_answer", household_id: f.household.id, date: q.date, meal_ids: q.meal_ids, missing: missingForDay(dayMeals.length ? dayMeals : mealsOfDay(f, q.date), forNext), needed_by: by?.toISOString() ?? null });
  }
  const names = (xs: Missing[]) => listWords(xs.map((m) => `${m.name}${m.status === "low" ? " (running low)" : ""}`));
  const body = !found.length
    ? "Everything is at home."
    : [
        forToday.length ? `Needed today: ${names(forToday)}.` : "",
        forNext.length && q.date ? `Needed for ${dayName(q.date)}: ${names(forNext)}.${by ? ` Buy by ${whenLabel(by)}.` : ""}` : "",
        "Approve it in Groceries and it goes into the Zepto cart.",
      ].filter(Boolean).join(" ");
  actions.push({ type: "event", household_id: f.household.id, kind: found.length ? "check_missing" : "check_ok", title: title ?? `${cook} checked ${listWords([q.today ? "today's" : "", q.date ? `${dayName(q.date)}'s` : ""].filter(Boolean))} food`, body, dedupe: null });
  const named = namedLines(f, q, now);
  const readBack = named.length ? `\n\n${W(f).confirmedIntro}\n${named.join("\n")}` : "";
  const first = found.length ? addedLine(f, found) : `${homeTag(f)}: ${W(f).allGood}`;
  // With dishes still to confirm, they are asked by name in the same message; otherwise she gets them read back together.
  const reply = `${first}${readBack}`;
  const chain = askDish(f, { type: "confirm_dish", household_id: f.household.id, queue: dishQueue(seenMeals(f, q, now).map((x) => x.meal)), together: true, done: 0, expires_at: new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString() }, now);
  return { replies: [chain ? joined({ household_id: f.household.id, body: first }, chain.out) : { household_id: f.household.id, body: reply }], actions, question: chain ? chain.question : null, household_id: f.household.id };
}

/** When the check's things are needed: the visit that cooks them (the evening visit for dinner). */
function neededByFor(f: HomeFacts, date: IsoDate, mealIds: string[]): Date {
  const s = f.schedule!;
  const meals = f.meals.filter((m) => mealIds.includes(m.id));
  if (s.second_arrives_at && meals.length && meals.every((m) => m.meal === "dinner")) return neededBy(date, { ...s, arrives_at: s.second_arrives_at });
  return neededBy(date, s);
}

// ---------- Between her messages ----------

/** How long "Sahi hai ji?" waits for an answer before it is asked once more. */
export const REMIND_AFTER_MS = 15 * 60_000;
/** How long after the usual time, with no message, the cook is asked if they have reached. After `until` it is too late to be useful. */
export const ARRIVAL_ASK = { after: 15 * 60_000, until: 45 * 60_000 };

/** A message the bot sends on its own. `key`: it goes out once, however many workers run. */
export interface AskOnce {
  key: string;
  reply: Out;
}

/** Something was read back as missing and never answered: asked once more. Nothing goes on the list without a yes. */
function reminder(f: HomeFacts, open: OpenQuestion | null, now: Date): AskOnce | null {
  if (!open || (open.type !== "confirm_missing" && open.type !== "which_item") || open.household_id !== f.household.id || !open.missing.length) return null;
  const waited = now.getTime() - askedAt(open);
  if (waited < REMIND_AFTER_MS || waited > QUESTION_LIFETIME_MS || Date.parse(open.expires_at) <= now.getTime()) return null;
  const a = askAgain(open, new Map([[f.household.id, f]]), now);
  if (!a) return null;
  return { key: `remind:${("chain" in open && open.chain) || open.expires_at}`, reply: { household_id: f.household.id, body: `${homeTag(f)}: ${W(f).remind(a.line)}`, ...(a.buttons ? { buttons: a.buttons } : {}) } };
}

/**
 * "Have you reached the home?", 15 minutes after the usual time of a visit. Quiet on a day off, with no
 * food planned for the visit, when the cook has already written or tapped, and while another question or
 * home is being talked about. The database picks only cooks WhatsApp allows a message to.
 */
export function arrivalAsk(f: HomeFacts, open: OpenQuestion | null, now: Date, talkingAbout: { household_id: string; at: string } | null = null): (AskOnce & { question: OpenQuestion }) | null {
  const s = f.schedule;
  const today = ist(now).date;
  if (!s || !f.cook?.consent_at || !isCookDay(today, s)) return null;
  const late = (t: string) => now.getTime() - atIst(today, t).getTime();
  const due = (t: string) => late(t) >= ARRIVAL_ASK.after && late(t) <= ARRIVAL_ASK.until;
  const second = !!s.second_arrives_at && due(s.second_arrives_at);
  if (!second && !due(s.arrives_at)) return null;
  const visit = second ? s.second_arrives_at! : s.arrives_at;

  // What was said since the day began, or for the evening visit since halfway between the two.
  const since = second ? atIst(today, s.arrives_at).getTime() + (atIst(today, visit).getTime() - atIst(today, s.arrives_at).getTime()) / 2 : atIst(today, "00:00").getTime();
  const heardSince = (t: string | null | undefined) => !!t && Date.parse(t) >= since;
  if (heardSince(f.last_cook_message_at)) return null;
  const all = mealsOfDay(f, today);
  const meals = all.filter((m) => (s.second_arrives_at ? (m.meal === "dinner") === second : true));
  if (!meals.some((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && !m.not_cooked_at && m.people !== 0)) return null;
  if (meals.some((m) => heardSince(m.started_at) || heardSince(m.with_cook_at))) return null;

  // An arrival question nobody answered never holds up the next visit's.
  const old = open?.type === "arrived" && (open.household_id === f.household.id || now.getTime() - askedAt(open) > QUESTION_LIFETIME_MS);
  if (open && !old && Date.parse(open.expires_at) > now.getTime()) return null;
  if (talkingAbout && talkingAbout.household_id !== f.household.id && now.getTime() - Date.parse(talkingAbout.at) < 45 * 60_000) return null;
  const w = W(f);
  return {
    key: `arrived:${today}:${visit}`,
    reply: { household_id: f.household.id, body: `${homeTag(f)}: ${w.arrivedAsk}`, buttons: w.arrivedButtons },
    question: { type: "arrived", household_id: f.household.id, date: today, asked_at: now.toISOString(), expires_at: tillTonight(now) },
  };
}

/**
 * Run every minute for a home whose cook is here (she wrote in the last 45 minutes):
 * the family picked the next day while she is still in the kitchen, or changed
 * today's menu after she had it. Both are replies inside her 24-hour window.
 */
export function sweepHome(f: HomeFacts, open: OpenQuestion | null, now: Date, talkingAbout: { household_id: string; at: string } | null = null): Piece & { question: OpenQuestion | null | "keep"; once?: AskOnce } {
  // One home at a time: a home speaks only once she has opened it by its name (or its visit), in the
  // last 45 minutes, and never while she is answering another home's question.
  const opened = talkingAbout && talkingAbout.household_id === f.household.id && now.getTime() - Date.parse(talkingAbout.at) < 45 * 60_000;
  const otherAsking = open && Date.parse(open.expires_at) > now.getTime() && questionHome(open) && questionHome(open) !== f.household.id;
  // Even when the home was opened longer ago: a note can come an hour after its name.
  const remind = reminder(f, open, now);
  const once = remind ? { once: remind } : {};
  const actions: CookAction[] = [];
  if (!opened || otherAsking) return { replies: [], actions, question: "keep", ...once };
  const replies: Out[] = [];
  let question: OpenQuestion | null | "keep" = "keep";
  const changed = menuChanged(f, now);
  if (changed) {
    replies.push(changed);
    const ids = mealsOfDay(f, ist(now).date).filter((m) => m.with_cook_at).map((m) => m.id).filter(Boolean);
    actions.push({ type: "menu_given", household_id: f.household.id, meal_ids: ids });
  }
  const busy = open && Date.parse(open.expires_at) > now.getTime() && (open.type === "what_missing" || open.type === "confirm_missing" || open.type === "which_item" || open.type === "confirm_note" || open.type === "confirm_leave");
  if (cookPresent(f, now) && !busy) {
    const c = checkMessage(f, now, { onlyIfPicked: true });
    if (c.replies.length) {
      replies.push(...c.replies);
      actions.push(...c.actions);
      // A read-back she was called away from still waits behind the new question.
      question = c.question && open?.waiting ? { ...c.question, waiting: open.waiting } : c.question;
    }
  }
  return { replies, actions, question, ...once };
}

// ---------- Small words ----------

function capital(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

export function listHindi(names: string[], and = "aur"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
}
