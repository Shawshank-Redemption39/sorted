// The cook's side of the daily conversation, as plain rules: facts in, replies and actions out.
//
// Every visit is one message (the redesign of 21 December):
//   1. "Aaj lunch": what to make for this visit's meal, with every ingredient and roughly how much.
//   2. "Kal lunch ke liye": the same meal on the next cooking day, with every ingredient.
//   3. One question for both: "Aaj aur kal ka sab saamaan ghar mein hai?" Buttons: Haan ji, Kuch kam hai.
// A cook who comes twice a day gets lunch on the first visit and dinner on the second.
// What she says is missing, by text or voice, goes on the list at once for the day that needs it
// first (today's cooking or the next day's), her reply names each thing, and the family is told
// the same minute. The 7 pm Zepto cart picks it up. Sorted asks at most two questions per visit and never
// messages her first: every reply here answers something she sent.
//
// Cook words are Roman-script Hinglish, short, sweet and respectful ("ji", "aap", please and
// thank you, never an order and never blame), and every message names the home.

import type { HomeFacts, Ingredient, IsoDate, Made, Meal, MealRow, Missing } from "../../../shared/src/index.ts";
import { addDays, dayName, hindiDay, hindiDayName, ist, mealWord, neededBy, whenLabel } from "../days/days.ts";
import { cookPresent, ingredientsOf, isLocked, listWords, mealsOfDay, missingForDay, nextDay, rowsForMeal } from "../meals/meals.ts";
import { whichHome, type CookHome } from "../mapping/whichHome.ts";
import { dishWithIngredients } from "../meals/amounts.ts";
import type { Reading } from "../voice/ruleReader.ts";
import { pronouns } from "../words/pronouns.ts";

export const QUESTION_LIFETIME_MS = 3 * 3600_000;
export const CONSENT_VERSION = "poc-1";
/** Where the one-time app link goes in a reply. The bot's plumbing fills it in after making the link. */
export const LOGIN_LINK_SLOT = "{{login_link}}";
/** Where she did it, for what the family is told. */
export type Via = "whatsapp" | "app";

export type OpenQuestion =
  | { type: "consent"; household_ids?: string[]; expires_at: string; then_login?: boolean } // no list: every home she hasn't said Haan for; then_login: she asked for the app link first
  | { type: "which_home"; options: { number: number; household_id: string; name: string }[]; expires_at: string }
  // date: the next cooking day being checked (null: only today's); today: this visit's meals, checked too.
  | { type: "check"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; expires_at: string }
  // picked: what she has already tapped in the list, so it isn't offered again.
  | { type: "what_missing"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; tries: number; picked?: string[]; expires_at: string }
  // No longer asked (what she says is missing is saved at once); still answered for questions sent before.
  | { type: "confirm_missing"; household_id: string; date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null; missing: Missing[]; expires_at: string }
  | { type: "confirm_leave"; date: IsoDate; household_ids: string[]; expires_at: string };

/** Today's meals in a check: what she has to cook now. */
export interface TodayCheck {
  date: IsoDate;
  meal_ids: string[];
}

export interface CookInput {
  cook: { id: string } | null;
  homes: HomeFacts[]; // her active homes, each with its full facts (each home's name for her and her Haan are in home.cook)
  open: OpenQuestion | null;
  last_home: { household_id: string; at: string } | null;
  text: string;
  now: Date;
  reading: Reading; // the rule reader's understanding of the text
  ai_reading: Reading | null; // filled on a second pass when the rules found nothing
  ai_available: boolean;
  /** The text came from a voice note, for what the family is told when her words are passed on. */
  voice?: boolean;
}

export interface Out {
  household_id: string | null;
  body: string;
  buttons?: string[]; // up to 3 reply buttons, 20 characters each
  list?: PickList; // a button that opens a list she taps one row of (WhatsApp allows 10 rows in all)
}

/** A WhatsApp list: "Saamaan chuniye" opens each dish's ingredients. */
export interface PickList {
  button: string;
  sections: { title: string; rows: { id: string; title: string }[] }[];
}

/** The id a tapped row comes back with: "sorted:miss:paneer", or "sorted:done" for "Bas, itna hi". */
export const PICK_PREFIX = "sorted:miss:";
export const PICK_DONE = "sorted:done";

export type CookAction =
  | { type: "consent"; household_ids: string[] }
  | { type: "menu_given"; household_id: string; meal_ids: string[] }
  | { type: "check_sent"; household_id: string; meal_ids: string[] }
  | { type: "check_answer"; household_id: string; date: IsoDate; meal_ids: string[]; missing: (Missing & { for_meals: string[] })[]; needed_by: string | null }
  | { type: "report_missing"; household_id: string; date: IsoDate; missing: (Missing & { for_meals: string[] })[] }
  | { type: "started"; household_id: string; meal_ids: string[] }
  | { type: "cooked"; household_id: string; meal_ids: string[]; made?: { meal_id: string; position: number; made: Made }[] }
  | { type: "leave"; household_ids: string[]; date: IsoDate }
  | { type: "login_link" } // make her a one-time link; it replaces LOGIN_LINK_SLOT in the reply
  | { type: "event"; household_id: string; kind: string; title: string; body: string | null; dedupe: string | null }
  | { type: "last_home"; household_id: string };

export interface CookDecision {
  replies: Out[];
  actions: CookAction[];
  /** The question now waiting for her answer; "keep" leaves the current one as it is. */
  question: OpenQuestion | null | "keep";
  household_id: string | null; // the home this message was about, for the message log
  needs_ai: boolean;
}

// ---------- Her words ----------

export type CookIntent =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "all_there" }
  | { kind: "something_missing" }
  | { kind: "started" }
  | { kind: "cooked" }
  | { kind: "ran_out" }
  | { kind: "leave"; when: "today" | "tomorrow" }
  | { kind: "menu" }
  | { kind: "login" }
  | { kind: "number"; n: number }
  | { kind: "thanks" }
  | { kind: "pick"; key: string } // a row she tapped in the list
  | { kind: "pick_done" }
  | { kind: "free" };

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const YES = new Set(["haan", "han", "ha", "haa", "haan ji", "ji haan", "ji han", "ji", "yes", "y", "ok", "okay", "theek", "theek hai", "thik hai", "thik", "sahi", "sahi hai", "bilkul", "हाँ", "हां", "जी", "सही", "सही है", "ठीक है", "👍", "✅"]);
const NO = new Set(["nahi", "nahin", "nai", "na", "no", "n", "galat", "galat hai", "नहीं", "नही", "ना", "गलत", "👎", "❌"]);
const ALL_THERE = new Set(["sab hai", "sab kuch hai", "sabkuch hai", "sab hai ji", "sab", "haan sab hai", "sab theek hai", "sab ghar par hai", "sab ghar pe hai", "all there", "all ok", "everything", "सब है", "सब कुछ है"]);
const SOMETHING_MISSING = new Set(["kuch kam hai", "kuch kam", "kuch nahi hai", "kam hai", "kuch missing hai", "कुछ कम है"]);
const STARTED = new Set(["shuru", "shuru kar rahi hoon", "shuru kar raha hoon", "shuru kar diya", "start", "started", "शुरू"]);
const COOKED = new Set(["ho gaya", "ho gya", "hogaya", "ban gaya", "khana ban gaya", "done", "finished", "हो गया", "बन गया"]);
const RAN_OUT = new Set(["kuch khatam", "kuch khatam hai", "kuch khatam ho gaya", "कुछ ख़त्म", "कुछ खत्म"]);
const MENU = new Set(["menu", "aaj ka menu", "aaj kya banana hai", "kya banana hai", "hi", "hello", "hii", "hey", "namaste", "namaskar", "help", "madad", "मेनू", "नमस्ते", "?"]);

// A thank-you or an "okay" that answers nothing: she gets a short thanks back, never the menu again.
const THANKS = new Set(["thank you", "thank you ji", "thanks", "thanks ji", "thank u", "thanku", "thnx", "thx", "ty", "shukriya", "shukriya ji", "dhanyavaad", "dhanyawad", "dhanyavad", "dhanyavaad ji", "ok ji", "okay ji", "theek hai ji", "thik hai ji", "ji theek hai", "acha", "accha", "achha", "acha ji", "accha ji", "achha ji", "hmm", "hm", "🙏", "👍🏻", "👍🏽", "🙂", "😊", "शुक्रिया", "धन्यवाद", "अच्छा", "ठीक है जी"]);

const LOGIN = new Set(["login", "log in", "app login", "sorted login", "login karo", "login link", "app", "app kholo", "app link", "app ka link", "link", "link bhejo", "लॉगिन", "लॉग इन", "ऐप"]);

export function parseCook(text: string): CookIntent {
  const raw = text.trim();
  if (raw === PICK_DONE) return { kind: "pick_done" };
  if (raw.startsWith(PICK_PREFIX)) return { kind: "pick", key: raw.slice(PICK_PREFIX.length) };
  const t = clean(text);
  if (/^[1-9]$/.test(t)) return { kind: "number", n: Number(t) };
  if (LOGIN.has(t)) return { kind: "login" };
  if (ALL_THERE.has(t)) return { kind: "all_there" };
  if (SOMETHING_MISSING.has(t)) return { kind: "something_missing" };
  if (STARTED.has(t)) return { kind: "started" };
  if (COOKED.has(t)) return { kind: "cooked" };
  if (RAN_OUT.has(t)) return { kind: "ran_out" };
  if (/(^| )(chhutti|chutti|chhuti|छुट्टी|leave)( |$)/.test(t) || /nahi aa(u|oo)ng[ia]|nahi aa paung[ia]/.test(t)) {
    return { kind: "leave", when: /(^| )(kal|कल|tomorrow)( |$)/.test(t) ? "tomorrow" : "today" };
  }
  if (YES.has(t)) return { kind: "yes" };
  if (NO.has(t)) return { kind: "no" };
  if (THANKS.has(t)) return { kind: "thanks" };
  if (MENU.has(t)) return { kind: "menu" };
  return { kind: "free" };
}

/** The word a cook would use for an item: "tamatar" for tomato, "paneer", "aata". */
export function spokenName(i: Ingredient): string {
  const id = (i.item_id ?? "").replace(/_/g, " ");
  const inBrackets = i.name.toLowerCase().match(/\(([^)]+)\)/)?.[1];
  if (inBrackets) return inBrackets;
  const roman = i.names.find((n) => /^[a-z][a-z ]*$/i.test(n));
  if (i.item_id && !i.item_id.includes("_") && i.name.toLowerCase() === id && (!roman || roman.includes(" "))) return id;
  if (roman && roman.split(" ").length <= 2) return roman.toLowerCase();
  return i.name.toLowerCase();
}

const homeTag = (f: HomeFacts) => `*${f.household.name}*`;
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

/** "Aaj lunch (4 log, kam teekha):" then one line a dish with how much to make. */
function mealBlock(f: HomeFacts, m: MealRow, title: string): string[] {
  const people = m.people ?? f.household.eaters;
  const spice = m.spice ? `, ${SPICE_WORDS[m.spice]}` : "";
  const lines = [`*${title}* (${people} log${spice}):`];
  for (const d of m.dishes) {
    const out = (d.left_out ?? []).map(spokenName);
    lines.push(dishWithIngredients(d, people, spokenName) + (out.length ? ` (${listHindi(out)} nahi)` : ""));
  }
  if (m.keep_food) lines.push(`${m.keep_food} log ka khana alag rakh dijiye.`);
  return lines;
}

/** Today's part of the visit: what to make now, for this visit's meals. */
export function todayMenu(f: HomeFacts, now: Date, only: Meal[] | null = visitMeals(f, now)): Piece & { lines: string[]; decided: MealRow[] } {
  const today = ist(now).date;
  const meals = forVisit(mealsOfDay(f, today), only);
  const lines: string[] = [];
  const decided: MealRow[] = [];
  for (const m of meals) {
    if (m.no_cooking) lines.push(`*Aaj ${mealWord(m.meal).toLowerCase()}*: aaj nahi banana hai.`);
    else if (m.dishes.length) {
      if (lines.length) lines.push("");
      lines.push(...mealBlock(f, m, `Aaj ${mealWord(m.meal).toLowerCase()}`));
      decided.push(m);
    }
  }
  const undecided = meals.filter((m) => !m.no_cooking && !m.dishes.length);
  for (const m of undecided) lines.push(`*Aaj ${mealWord(m.meal).toLowerCase()}* abhi tay nahi hua. Jo ghar mein hai, usse bana lijiye.`);

  const actions: CookAction[] = [{ type: "last_home", household_id: f.household.id }];
  if (!decided.length) {
    const allOff = meals.length > 0 && meals.every((m) => m.no_cooking);
    if (!allOff)
      actions.push({
        type: "event",
        household_id: f.household.id,
        kind: "today_unpicked",
        title: `${cookName(f)} is here and today's food isn't picked`,
        body: `Pick it in the app now, or ${pronouns(f.cook?.gender).theyll} cook with what's at home.`,
        dedupe: `today_unpicked:${today}`,
      });
    if (!meals.length) lines.push("Aaj ke liye kuch tay nahi hua. Jo ghar mein hai, usse bana lijiye.");
    return { replies: [], actions, lines, decided };
  }

  // What was missing for today: bought or not.
  const rows = decided.flatMap((m) => rowsForMeal(m, f.list));
  const uniq = (xs: string[]) => [...new Set(xs)];
  const came = uniq(rows.filter((r) => r.bought_at).map((r) => r.name.toLowerCase()));
  const notYet = uniq(rows.filter((r) => !r.bought_at).map((r) => r.name.toLowerCase()));
  if (came.length) lines.push(`${capital(listHindi(came))} aa gaya hai.`);
  if (notYet.length) lines.push(`${capital(listHindi(notYet))} abhi nahi aaya.`);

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
  const lines = changed.flatMap((m) => (m.no_cooking || !m.dishes.length ? [`*Aaj ${mealWord(m.meal).toLowerCase()}*: aaj nahi banana hai.`] : mealBlock(f, m, `Aaj ${mealWord(m.meal).toLowerCase()}`)));
  return { household_id: f.household.id, body: `${homeTag(f)}: maaf kijiye, aaj ka menu badla hai.\n\n${lines.join("\n")}` };
}

/** Meals of the next cooking day that she has not checked since they were last picked. */
export function mealsToCheck(f: HomeFacts, now: Date, only: Meal[] | null = visitMeals(f, now)): { date: IsoDate; meals: MealRow[]; unpicked: MealRow[] } {
  const date = nextDay(f, now);
  const all = forVisit(mealsOfDay(f, date), only).filter((m) => !m.no_cooking);
  const picked = all.filter((m) => m.dishes.length);
  const toCheck = picked.filter((m) => !(m.checked_at && Date.parse(m.checked_at) >= Date.parse(m.picked_at ?? "")) && !(m.check_sent_at && Date.parse(m.check_sent_at) >= Date.parse(m.picked_at ?? "")));
  return { date, meals: toCheck, unpicked: all.filter((m) => !m.dishes.length) };
}

/** "Kal lunch ke liye (Guruvaar" or "Somvaar lunch ke liye (" */
function nextTitle(date: IsoDate, today: IsoDate, meal: Meal): { title: string; day: string } {
  const day = hindiDay(date, today);
  return { title: `${capital(day)} ${mealWord(meal).toLowerCase()} ke liye`, day: day === "kal" ? hindiDayName(date) : "" };
}

/**
 * The check: the next cooking day's same meal, with every ingredient and how much. With `today`
 * (the visit's meals she is about to cook), today's things are checked in the same question:
 * "Aaj aur kal ka sab saamaan ghar mein hai?"
 */
export function checkMessage(f: HomeFacts, now: Date, opts: { onlyIfPicked?: boolean; only?: Meal[] | null; today?: MealRow[] } = {}): Piece & { question: OpenQuestion | null; lines: string[] } {
  const today = ist(now).date;
  const only = opts.only === undefined ? visitMeals(f, now) : opts.only;
  const { date, meals, unpicked } = mealsToCheck(f, now, only);
  const todayIds = (opts.today ?? []).filter((m) => !m.started_at && !m.cooked_at && m.id).map((m) => m.id);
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
  if (!meals.length) {
    if (opts.onlyIfPicked || (!unpicked.length && !todayCheck)) return { replies: [], actions: [], question: null, lines: [] };
    const lines = unpicked.map((m) => `*${nextTitle(date, today, m.meal).title.replace(/ ke liye$/, "")}* abhi tay nahi hua. Ghar wale tay karenge to yahin bata denge.`);
    const actions = unpicked.length ? [unpickedEvent] : [];
    if (!todayCheck) return { replies: [], lines, actions, question: null };
    // Nothing to check for the next day yet: today's things are still checked.
    lines.push("", "Aaj ka sab saamaan ghar mein hai?");
    return { replies: [], lines, actions, question: { type: "check", household_id: f.household.id, date: null, meal_ids: [], today: todayCheck, expires_at } };
  }
  const lines: string[] = [];
  for (const m of meals) {
    const people = m.people ?? f.household.eaters;
    const t = nextTitle(date, today, m.meal);
    if (lines.length) lines.push("");
    lines.push(`*${t.title}* (${t.day ? `${t.day}, ` : ""}${people} log):`);
    for (const d of m.dishes) lines.push(dishWithIngredients(d, people, spokenName));
  }
  for (const m of unpicked) lines.push(`*${nextTitle(date, today, m.meal).title.replace(/ ke liye$/, "")}* abhi tay nahi hua.`);
  lines.push("", todayCheck ? `Aaj aur ${hindiDay(date, today)} ka sab saamaan ghar mein hai?` : "Kya sab saamaan ghar mein hai?");
  const question: OpenQuestion = { type: "check", household_id: f.household.id, date, meal_ids: meals.map((m) => m.id), today: todayCheck, expires_at };
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}\n\n${lines.join("\n")}`, buttons: CHECK_BUTTONS }],
    lines,
    actions: [{ type: "check_sent", household_id: f.household.id, meal_ids: meals.map((m) => m.id) }],
    question,
  };
}

/** Her answers to the check, as buttons. */
export const CHECK_BUTTONS = ["Haan ji", "Kuch kam hai"];

/** The whole visit, in one message: a greeting, today's meal, then the next day's, and one question for both. */
export function visitReply(f: HomeFacts, now: Date): Piece & { question: OpenQuestion | null } {
  const a = todayMenu(f, now);
  const b = checkMessage(f, now, { today: a.decided });
  const parts = [`Namaste ji! ${homeTag(f)}`, a.lines.join("\n"), b.lines.join("\n")].filter((x) => x.trim());
  return {
    replies: [{ household_id: f.household.id, body: parts.join("\n\n"), ...(b.question ? { buttons: CHECK_BUTTONS } : {}) }],
    actions: [...a.actions, ...b.actions],
    question: b.question,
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

export function decideCook(input: CookInput): CookDecision {
  const { cook, homes } = input;
  if (!cook || !homes.length) {
    return { replies: [{ household_id: null, body: "Namaste ji! Yeh number abhi kisi ghar se juda nahi hai. Ghar walon se kahiye ki Sorted app mein aapka number jod dein." }], actions: [], question: null, household_id: null, needs_ai: false };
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

/** Her one-time app link. The slot is filled in by the bot, only for her own number. */
function loginReply(homes: HomeFacts[]): Out {
  return { household_id: null, body: `${listHindi(homes.map((h) => h.household.name))} ke liye Sorted app ka link:\n${LOGIN_LINK_SLOT}\n15 minute tak chalega, sirf ek baar. Yeh link kisi aur ko mat bhejiye.` };
}

/** Asking for her Haan: the first time, or when she names a home that added her later. Null: carry on. */
function consentStep(input: CookInput, agreed: HomeFacts[], pending: HomeFacts[]): CookDecision | null {
  const { now } = input;
  const out = (replies: Out[], actions: CookAction[] = [], question: OpenQuestion | null | "keep" = "keep", household_id: string | null = null): CookDecision => ({ replies, actions, question, household_id, needs_ai: false });
  const expiry = new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();
  const open = input.open && Date.parse(input.open.expires_at) > now.getTime() ? input.open : null;
  const intent = parseCook(input.text);
  const ids = (hs: HomeFacts[]) => hs.map((h) => h.household.id);
  const asked = open?.type === "consent" ? pending.filter((h) => !open.household_ids || open.household_ids.includes(h.household.id)) : [];

  if (asked.length && intent.kind === "yes") {
    const nowAgreed = [...agreed, ...asked];
    const byId = new Map(nowAgreed.map((h) => [h.household.id, h]));
    const lastHome = input.last_home && now.getTime() - Date.parse(input.last_home.at) < QUESTION_LIFETIME_MS ? input.last_home.household_id : null;
    const which = whichHome({ message: input.text, homes: cookHomes(nowAgreed), openConversationLinkId: lastHome, now: ist(now).time });
    const resolved = which.kind === "home" ? byId.get(which.link_id) ?? null : null;
    const home = resolved ?? (nowAgreed.length === 1 ? nowAgreed[0]! : null);
    // She tapped "WhatsApp se login" before saying Haan: after her Haan, the link she asked for.
    if (open?.type === "consent" && open.then_login) {
      return out(
        [{ household_id: null, body: "Bahut dhanyavaad ji!" }, loginReply(nowAgreed)],
        [{ type: "consent", household_ids: ids(asked) }, { type: "login_link" }],
        null,
      );
    }
    const v = home ? visitReply(home, now) : askWhichHome(nowAgreed, expiry);
    return out(
      [{ household_id: null, body: `Bahut dhanyavaad ji! Ab se ghar pahunch kar bas ${listHindi(nowAgreed.map((h) => `*${shortName(h)}*`), "ya")} likh dijiye.` }, ...v.replies],
      [{ type: "consent", household_ids: ids(asked) }, ...v.actions],
      v.question,
      home?.household.id ?? null,
    );
  }
  if (asked.length && intent.kind === "no") {
    if (!agreed.length) return out([{ household_id: null, body: `${listHindi(asked.map(homeTag))}: koi baat nahi ji. Jab chahein, *Haan* likh dijiye.` }], [], open);
    return out([{ household_id: null, body: `Theek hai ji. ${listHindi(asked.map((h) => h.household.name))} ko kuch nahi bataya jayega.` }], [], null);
  }

  // The very first time: say what Sorted keeps and why, in her words, before anything else.
  if (!agreed.length) {
    const first = pending[0]!;
    return out(
      [
        {
          household_id: null,
          body:
            `Namaste ji! Main Sorted hoon. ${listHindi(pending.map((h) => h.household.name))} ne aapko yahan joda hai.\n` +
            `Har roz ghar pahunch kar bas *${shortName(first)}* likh dijiye. Aaj kya banana hai aur kitna, yahin mil jayega. Agle din ka saamaan bhi ek baar dekh lijiye. Jo kam ho bata dijiye, ghar wale mangwa lenge. Phone karne ki zaroorat nahi padegi.\n\n` +
            `Aapka number aur voice note sirf khane ke kaam ke liye rakhe jaate hain. Theek hai?`,
          buttons: ["Haan ji", "Nahi"],
        },
      ],
      [],
      { type: "consent", expires_at: expiry, ...(intent.kind === "login" ? { then_login: true } : {}) },
    );
  }

  // She names a home that added her later: ask for that home before telling her anything about it.
  const which = whichHome({ message: input.text, homes: cookHomes([...agreed, ...pending]), openConversationLinkId: null, now: ist(now).time });
  const named = which.kind === "home" && which.because === "named" ? pending.find((h) => h.household.id === which.link_id) ?? null : null;
  if (named) {
    const tag = homeTag(named);
    return out(
      [
        {
          household_id: null,
          body:
            `${tag} ne bhi aapko Sorted par joda hai. Wahan ka menu aur saamaan bhi yahin milega.\n` +
            `Aapka number aur voice note sirf khane ke kaam ke liye rakhe jaate hain. ${tag} ke liye theek hai?`,
          buttons: ["Haan ji", "Nahi"],
        },
      ],
      [],
      { type: "consent", household_ids: [named.household.id], expires_at: expiry },
    );
  }
  return null;
}

/** Everything else, for the homes she has said Haan for. */
function decideForHomes(input: CookInput): CookDecision {
  const { homes, now } = input;
  const out = (replies: Out[], actions: CookAction[] = [], question: OpenQuestion | null | "keep" = "keep", household_id: string | null = null): CookDecision => ({ replies, actions, question, household_id, needs_ai: false });
  const expiry = new Date(now.getTime() + QUESTION_LIFETIME_MS).toISOString();

  const open = input.open && Date.parse(input.open.expires_at) > now.getTime() ? input.open : null;
  const intent = parseCook(input.text);
  const byId = new Map(homes.map((h) => [h.household.id, h]));
  const lastHome = input.last_home && now.getTime() - Date.parse(input.last_home.at) < QUESTION_LIFETIME_MS ? input.last_home.household_id : null;
  const which = whichHome({ message: input.text, homes: cookHomes(homes), openConversationLinkId: questionHome(open) ?? lastHome, now: ist(now).time });
  const named = which.kind === "home" && which.because === "named" ? byId.get(which.link_id) ?? null : null;
  const resolved = which.kind === "home" ? byId.get(which.link_id) ?? null : null;

  // She names a home, or says hello: the visit reply for that home.
  if (named && (intent.kind === "free" || intent.kind === "menu")) {
    const v = visitReply(named, now);
    return out(v.replies, v.actions, v.question ?? null, named.household.id);
  }

  // Buttons and short commands work at any time.
  const home = resolved;
  if (intent.kind === "login") {
    return out([loginReply(homes)], [{ type: "login_link" }]);
  }
  if (intent.kind === "started" || intent.kind === "cooked") {
    if (!home) return askOrNone(which, homes, expiry);
    const p = intent.kind === "started" ? startCooking(home, now) : doneCooking(home, now);
    return out(p.replies, p.actions, "keep", home.household.id);
  }
  if (intent.kind === "ran_out") {
    if (!home) return askOrNone(which, homes, expiry);
    return out([{ household_id: home.household.id, body: `${homeTag(home)}: kya khatam hua hai? Likh kar ya bol kar bata dijiye.` }], [], { type: "what_missing", household_id: home.household.id, date: null, meal_ids: [], tries: 0, expires_at: expiry }, home.household.id);
  }
  if (intent.kind === "leave") {
    const today = ist(now).date;
    const date = intent.when === "tomorrow" ? addDays(today, 1) : today;
    const day = hindiDay(date, today);
    return out(
      [{ household_id: null, body: `${capital(day)} chhutti? ${listHindi(homes.map((h) => h.household.name))} ko bata dein?`, buttons: ["Haan ji", "Nahi"] }],
      [],
      { type: "confirm_leave", date, household_ids: homes.map((h) => h.household.id), expires_at: expiry },
    );
  }

  // Answers to the question we asked.
  if (open) {
    switch (open.type) {
      case "consent":
        break;
      case "which_home": {
        if (intent.kind === "number") {
          const pick = open.options.find((o) => o.number === intent.n);
          const f = pick ? byId.get(pick.household_id) : null;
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
          const p = takeLeave(fs, open.date, now);
          return out(p.replies, p.actions, null);
        }
        if (intent.kind === "no") {
          const names = open.household_ids.map((id) => byId.get(id)?.household.name).filter(Boolean) as string[];
          return out([{ household_id: null, body: `Theek hai ji, ${listHindi(names)} ko kuch nahi bataya.` }], [], null);
        }
        break;
      }
      case "check":
      case "what_missing":
      case "confirm_missing": {
        const f = byId.get(open.household_id);
        if (!f) break;
        const checked = (open.date || open.today) ? open : null;
        if (open.type === "confirm_missing" && intent.kind === "yes") return checked ? applyCheck(f, open, open.missing, now) : applyMissing(f, open, now);
        if (open.type === "confirm_missing" && intent.kind === "no") {
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: koi baat nahi, phir se bata dijiye kya kam hai.` }], [], { type: "what_missing", household_id: f.household.id, date: open.date, meal_ids: open.meal_ids, today: open.today ?? null, tries: 0, expires_at: expiry }, f.household.id);
        }
        if (open.type !== "confirm_missing" && checked && (intent.kind === "all_there" || (open.type === "check" && intent.kind === "yes"))) {
          return applyCheck(f, checked, [], now);
        }
        if (open.type === "check" && (intent.kind === "something_missing" || intent.kind === "no")) {
          const ask: OpenQuestion = { type: "what_missing", household_id: f.household.id, date: open.date, meal_ids: open.meal_ids, today: open.today ?? null, tries: 0, picked: [], expires_at: expiry };
          const list = pickList(f, ask, now);
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: koi baat nahi. Kya kam hai? ${list ? "*Saamaan chuniye* dabakar chun lijiye, ya likh kar / bol kar bata dijiye." : "Likh kar ya bol kar bata dijiye."}`, ...(list ? { list } : {}) }], [], ask, f.household.id);
        }
        // A row tapped in the list: that one thing goes on the list now, and the list comes back for the next.
        if (intent.kind === "pick" && open.type === "what_missing") return pickOne(f, open, intent.key, now, expiry);
        if (intent.kind === "pick_done" && open.type === "what_missing") {
          return out([{ household_id: f.household.id, body: `${homeTag(f)}: theek hai ji, ghar walon ko bata diya. Shukriya ji!` }], [], null, f.household.id);
        }
        if (intent.kind === "free" || intent.kind === "something_missing") {
          const missing = missingFrom(input, f, open.type === "what_missing" || open.type === "check");
          if (missing === "ask_ai") return { ...out([], [], "keep", f.household.id), needs_ai: true };
          // What she says is missing goes on the list at once; her reply names each thing.
          if (missing.length) return checked ? applyCheck(f, checked, missing, now) : applyMissing(f, { ...open, missing }, now);
          if (open.type === "what_missing") {
            // A sentence goes to the family as she wrote it, so nothing she says is lost. A single word is asked again.
            if (worthPassingOn(input)) return { ...passOn(input, f, null, now, `${cookName(f)} says something is missing${checkedDays(open, now)}`), question: null };
            return out([{ household_id: f.household.id, body: `${homeTag(f)}: maaf kijiye, samajh nahi aaya. Aise likh dijiye: *paneer nahi hai, tamatar kam hai*.` }], [], { ...open, tries: open.tries + 1 }, f.household.id);
          }
        }
        break;
      }
    }
  }

  // A note about items with no question open: something ran out today.
  if (home && intent.kind === "free") {
    const missing = missingFrom(input, home, false);
    if (missing === "ask_ai") return { ...out([], [], "keep", home.household.id), needs_ai: true };
    if (missing.length) return applyMissing(home, { date: null, meal_ids: [], missing }, now);
  }

  // A question still waiting for her answer, other than her Haan.
  const asking = open && open.type !== "consent" ? open : null;

  // A row tapped in a list sent earlier, after its question closed: still put on the list.
  if (intent.kind === "pick" && home) {
    const i = home.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients)).find((x) => (x.item_id ?? x.name.toLowerCase()) === intent.key);
    if (i) return applyMissing(home, { date: null, meal_ids: [], missing: [{ item_id: i.item_id, name: i.name, status: "out" }] }, now);
  }
  if (intent.kind === "pick_done") return out([{ household_id: home?.household.id ?? null, body: tagged(home, "shukriya ji 🙏") }], [], null, home?.household.id ?? null);

  // "Thank you", "ok", 👍: while a question waits, it is asked again (an okay never answers a question
  // she hasn't just seen); otherwise a short thanks back, never the whole menu again.
  if (intent.kind === "thanks" || intent.kind === "yes" || intent.kind === "no") {
    const again = asking ? askAgain(asking, byId, now) : null;
    if (again) return out([{ household_id: again.home?.household.id ?? null, body: tagged(again.home, again.line), ...(again.buttons ? { buttons: again.buttons } : {}), ...(again.list ? { list: again.list } : {}) }], [], "keep", again.home?.household.id ?? null);
    if (intent.kind !== "no") return out([{ household_id: home?.household.id ?? null, body: tagged(home, "shukriya ji 🙏") }], [], "keep", home?.household.id ?? null);
  }

  // Hello, or the home's name: the visit for her home.
  if (intent.kind === "menu" || intent.kind === "all_there" || intent.kind === "free") {
    if (which.kind === "ask") return askOrNone(which, homes, expiry);
    if (home && intent.kind !== "free") {
      const v = visitReply(home, now);
      return out(v.replies, v.actions, v.question ?? null, home.household.id);
    }
  }

  // Words Sorted can't read go to the family as she wrote them, and a question still waiting is asked again.
  if (home && intent.kind === "free" && worthPassingOn(input)) return passOn(input, home, asking, now);
  const again = asking ? askAgain(asking, byId, now) : null;
  const body = again
    ? `${tagged(home, "maaf kijiye, samajh nahi aaya.")}\n\n${again.line}`
    : tagged(home, `maaf kijiye, samajh nahi aaya. Ghar pahunch kar bas *${home ? shortName(home) : homes[0] ? shortName(homes[0]) : "ghar ka naam"}* likh dijiye, menu mil jayega. Kuch kam ho to aise likh dijiye: *paneer nahi hai, tamatar kam hai*.`);
  return out([{ household_id: home?.household.id ?? null, body, ...(again?.buttons ? { buttons: again.buttons } : {}), ...(again?.list ? { list: again.list } : {}) }], [], "keep", home?.household.id ?? null);
}

/** "*Sharma ghar*: shukriya ji", or "Shukriya ji" when no home is known. */
function tagged(f: HomeFacts | null | undefined, words: string): string {
  if (!f) return capital(words);
  // "Kal ke liye: paneer nahi" already has its colon: "*Sharma ghar*, kal ke liye: paneer nahi".
  const lower = words.charAt(0).toLowerCase() + words.slice(1);
  return /^[^:]{1,20}: /.test(words) ? `${homeTag(f)}, ${lower}` : `${homeTag(f)}: ${lower}`;
}

/** A sentence or a voice note is passed on; a single word Sorted doesn't know is not. */
function worthPassingOn(input: CookInput): boolean {
  return Boolean(input.voice) || clean(input.text).split(" ").filter((w) => /\p{L}/u.test(w)).length >= 2;
}

/** Her words, as she wrote or said them, go to the family; she is told, and any open question is asked again. */
function passOn(input: CookInput, f: HomeFacts, asking: OpenQuestion | null, now: Date, title?: string): CookDecision {
  const again = asking ? askAgain(asking, new Map([[f.household.id, f]]), now) : null;
  const sameHome = again && (!again.home || again.home.household.id === f.household.id);
  const words = input.text.trim().replace(/\s+/g, " ").slice(0, 500);
  return {
    replies: [{ household_id: f.household.id, body: `${homeTag(f)}: ghar walon ko bata diya hai.${sameHome ? `\n\n${again.line}` : ""}`, ...(sameHome && again.buttons ? { buttons: again.buttons } : {}), ...(sameHome && again.list ? { list: again.list } : {}) }],
    actions: [
      { type: "event", household_id: f.household.id, kind: "cook_note", title: title ?? `${cookName(f)} ${input.voice ? "sent a voice note" : "wrote on WhatsApp"}`, body: `“${words}”`, dedupe: null },
      { type: "last_home", household_id: f.household.id },
    ],
    question: "keep",
    household_id: f.household.id,
    needs_ai: false,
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
          out.push({ section: `${label}: ${d.name}`, key, ingredient: i });
        }
  };
  if (q.today) add("Aaj", mealsOfDay(f, q.today.date).filter((m) => q.today!.meal_ids.includes(m.id)));
  if (q.date) add(capital(hindiDay(q.date, ist(now).date)), f.meals.filter((m) => q.meal_ids.includes(m.id)));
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
    const row = { id: `${PICK_PREFIX}${p.key}`, title: capital(spokenName(p.ingredient)) };
    const sec = sections.find((x) => x.title === p.section);
    if (sec) sec.rows.push(row);
    else sections.push({ title: p.section, rows: [row] });
  }
  if (done) sections.push({ title: "Ho gaya", rows: [{ id: PICK_DONE, title: "Bas, itna hi" }] });
  return { button: "Saamaan chuniye", sections };
}

/** One row tapped: that thing goes on the list for the day that needs it first, and the list comes back. */
function pickOne(f: HomeFacts, q: Extract<OpenQuestion, { type: "what_missing" }>, key: string, now: Date, expiry: string): CookDecision {
  const found = pickables(f, q, now).find((p) => p.key === key);
  const i = found?.ingredient ?? f.meals.flatMap((m) => m.dishes.flatMap((d) => d.ingredients)).find((x) => (x.item_id ?? x.name.toLowerCase()) === key);
  if (!i) return { replies: [{ household_id: f.household.id, body: `${homeTag(f)}: maaf kijiye, yeh nahi mila. Likh kar bata dijiye kya kam hai.` }], actions: [], question: "keep", household_id: f.household.id, needs_ai: false };
  const missing: Missing = { item_id: i.item_id, name: i.name, status: "out" };
  const saved = applyCheck(f, q, [missing], now, `${cookName(f)} says ${i.name} is missing`);
  const next: OpenQuestion = { ...q, picked: [...new Set([...(q.picked ?? []), key])], expires_at: expiry };
  const list = pickList(f, next, now);
  const said = `${homeTag(f)}: ${spokenName(i)} list mein daal diya hai.`;
  return {
    replies: [{ household_id: f.household.id, body: list ? `${said} Aur kuch kam hai?` : `${said} Ghar walon ko bata diya, shukriya ji!`, ...(list ? { list } : {}) }],
    actions: saved.actions,
    question: list ? next : null,
    household_id: f.household.id,
    needs_ai: false,
  };
}

/** The open question again, in the same words and with the same buttons, without the home's name in front. */
function askAgain(q: OpenQuestion, byId: Map<string, HomeFacts>, now: Date): { home: HomeFacts | null; line: string; buttons?: string[]; list?: PickList } | null {
  const today = ist(now).date;
  switch (q.type) {
    case "consent":
      return null;
    case "which_home":
      return { home: null, line: `Aaj kaun sa ghar? Number bhej dijiye:\n${q.options.map((o) => `${o.number}. ${o.name}`).join("\n")}` };
    case "confirm_leave": {
      const names = q.household_ids.map((id) => byId.get(id)?.household.name).filter(Boolean) as string[];
      return { home: null, line: `${capital(hindiDay(q.date, today))} chhutti? ${listHindi(names)} ko bata dein?`, buttons: ["Haan ji", "Nahi"] };
    }
    case "check": {
      const f = byId.get(q.household_id);
      if (!f) return null;
      const days = q.today ? (q.date ? `Aaj aur ${hindiDay(q.date, today)}` : "Aaj") : capital(hindiDay(q.date ?? today, today));
      return { home: f, line: `${days} ka sab saamaan ghar mein hai?`, buttons: CHECK_BUTTONS };
    }
    case "what_missing": {
      const f = byId.get(q.household_id);
      if (!f) return null;
      const list = pickList(f, q, now);
      return { home: f, line: list ? "Kya kam hai? *Saamaan chuniye* dabakar chun lijiye, ya likh kar / bol kar bata dijiye." : "Kya kam hai? Likh kar ya bol kar bata dijiye.", ...(list ? { list } : {}) };
    }
    case "confirm_missing": {
      const f = byId.get(q.household_id);
      return f ? { home: f, line: readBackLine(f, q.date, q.missing, now), buttons: ["Haan ji", "Nahi"] } : null;
    }
  }
}

// ---------- Her steps, the same on WhatsApp and in the app ----------

/** Shuru: today's picked meals are locked. `only` narrows it to one meal (the app's button on a meal). */
export function startCooking(home: HomeFacts, now: Date, only?: Meal): Piece {
  const today = ist(now).date;
  const meals = mealsOfDay(home, today).filter((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && (!only || m.meal === only));
  const toStart = meals.filter((m) => !m.started_at);
  if (!toStart.length) return { replies: [{ household_id: home.household.id, body: meals.length ? `${homeTag(home)}: theek hai ji.` : `${homeTag(home)}: aaj ka menu abhi tay nahi hua.` }], actions: [] };
  return {
    replies: [{ household_id: home.household.id, body: `${homeTag(home)}: theek hai ji.` }],
    actions: [
      { type: "started", household_id: home.household.id, meal_ids: toStart.map((m) => m.id) },
      { type: "event", household_id: home.household.id, kind: "started", title: `${cookName(home)} started cooking`, body: "Today's menu can't be changed now.", dedupe: `started:${today}:${toStart.map((m) => m.meal).join(",")}` },
      { type: "last_home", household_id: home.household.id },
    ],
  };
}

const MADE_WORDS: Record<Made, string> = { less: "Less than usual", same: "", more: "More than usual" };

/** Ho gaya / Ban gaya: today's meals are cooked. In the app she can add how much she made of each dish. */
export function doneCooking(home: HomeFacts, now: Date, only?: Meal, made: { meal: Meal; position: number; made: Made }[] = []): Piece {
  const today = ist(now).date;
  const meals = mealsOfDay(home, today).filter((m) => m.dishes.length && !m.no_cooking && !m.cooked_at && (!only || m.meal === only));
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
    replies: [{ household_id: home.household.id, body: `${homeTag(home)}: bahut shukriya ji!` }],
    actions: [
      { type: "cooked", household_id: home.household.id, meal_ids: meals.map((m) => m.id), ...(madeRows.length ? { made: madeRows } : {}) },
      ...(meals.length
        ? [{ type: "event" as const, household_id: home.household.id, kind: "cooked", title: `${cookName(home)} is done cooking`, body: [listWords(meals.map((m) => mealWord(m.meal))) + " cooked.", ...notes].join(" "), dedupe: `cooked:${today}:${meals.map((m) => m.meal).join(",")}` }]
        : []),
    ],
  };
}

/** Chhutti: she won't come on this day. Each home is told. */
export function takeLeave(homes: HomeFacts[], date: IsoDate, now: Date, via: Via = "whatsapp"): Piece {
  const today = ist(now).date;
  const where = via === "app" ? "in the app" : "on WhatsApp";
  return {
    replies: [{ household_id: null, body: `Theek hai ji, ${listHindi(homes.map((f) => f.household.name))} ko bata diya. Aaram kijiye!` }],
    actions: [
      { type: "leave", household_ids: homes.map((f) => f.household.id), date },
      ...homes.map((f) => ({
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

function askWhichHome(homes: HomeFacts[], expiry: string): Piece & { question: OpenQuestion } {
  const options = homes.map((h, i) => ({ number: i + 1, household_id: h.household.id, name: h.household.name }));
  return {
    replies: [{ household_id: null, body: `Namaste ji! Aaj kaun sa ghar? Number bhej dijiye:\n${options.map((o) => `${o.number}. ${o.name}`).join("\n")}` }],
    actions: [],
    question: { type: "which_home", options, expires_at: expiry },
  };
}

function askOrNone(_which: unknown, homes: HomeFacts[], expiry: string): CookDecision {
  const a = askWhichHome(homes, expiry);
  return { replies: a.replies, actions: [], question: a.question, household_id: null, needs_ai: false };
}

/** A readable name for an item that is on none of this home's dishes: "green_peas" is "Green peas". */
const fromId = (id: string) => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/_/g, " ");

/** What she says is missing, from the rules, or the AI if the rules found nothing. */
function missingFrom(input: CookInput, f: HomeFacts, listing: boolean): Missing[] | "ask_ai" {
  const reading = input.ai_reading ?? input.reading;
  const names = new Map<string, string>();
  for (const m of f.meals) for (const d of m.dishes) for (const i of d.ingredients) if (i.item_id) names.set(i.item_id, i.name);
  const found: Missing[] = [];
  for (const c of reading.changes) {
    if (c.action === "out" || c.action === "spoiled") found.push({ item_id: c.item_id, name: names.get(c.item_id) ?? fromId(c.item_id), status: "out" });
    else if (c.action === "running_out" || c.action === "some") found.push({ item_id: c.item_id, name: names.get(c.item_id) ?? fromId(c.item_id), status: "low" });
  }
  // Asked "what's missing?", a bare list of items means they are missing.
  if (listing) for (const id of reading.unclear_items) if (!found.some((x) => x.item_id === id)) found.push({ item_id: id, name: names.get(id) ?? fromId(id), status: "out" });
  if (!found.length && !input.ai_reading && input.ai_available && reading.leftover_words) return "ask_ai";
  return found;
}

/** "Kal ke liye: paneer nahi, tamatar kam. Sahi hai ji?" */
function readBackLine(f: HomeFacts, date: IsoDate | null, missing: Missing[], now: Date): string {
  const spoken = missing.map((m) => `${spokenOf(f, m)} ${m.status === "low" ? "kam" : "nahi"}`).join(", ");
  const lead = date ? `${capital(hindiDay(date, ist(now).date))} ke liye` : "Aaj";
  return `${lead}: ${spoken}. Sahi hai ji?`;
}

function spokenOf(f: HomeFacts, m: Missing): string {
  for (const meal of f.meals) for (const d of meal.dishes) for (const i of d.ingredients) if (i.item_id && i.item_id === m.item_id) return spokenName(i);
  return m.item_id ? m.item_id.replace(/_/g, " ") : m.name.toLowerCase();
}

function applyMissing(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; missing: Missing[] }, now: Date): CookDecision {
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
      body: q.missing.length ? `Needed: ${names}.${by ? ` Buy by ${whenLabel(by)}.` : ""} It's on your list.` : "Everything is at home.",
      dedupe: null,
    });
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
    const body = later.length && next ? [nowList.length ? `Needed today: ${words(nowList)}.` : "", `Needed for ${dayName(next)}: ${words(later)}.`, "Open Groceries to buy it."].filter(Boolean).join(" ") : `${names}. Open Groceries to buy it.`;
    actions.push({ type: "event", household_id: f.household.id, kind: "ran_out", title: `${cook} added to your shopping list`, body, dedupe: null });
  }
  const body = q.missing.length ? addedLine(f, q.missing) : `${homeTag(f)}: bahut accha, shukriya ji!`;
  return { replies: [{ household_id: f.household.id, body }], actions, question: null, household_id: f.household.id, needs_ai: false };
}

/** "*Sharma ghar*: paneer aur tamatar (kam) list mein daal diya hai. Ghar walon ko bata diya, shukriya ji!" */
function addedLine(f: HomeFacts, missing: Missing[]): string {
  const things = listHindi([...new Set(missing.map((m) => `${spokenOf(f, m)}${m.status === "low" ? " (kam)" : ""}`))]);
  return `${homeTag(f)}: ${things} list mein daal diya hai. Ghar walon ko bata diya, shukriya ji!`;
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
function applyCheck(f: HomeFacts, q: { date: IsoDate | null; meal_ids: string[]; today?: TodayCheck | null }, found: Missing[], now: Date, title?: string): CookDecision {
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
        "It's on your list.",
      ].filter(Boolean).join(" ");
  actions.push({ type: "event", household_id: f.household.id, kind: found.length ? "check_missing" : "check_ok", title: title ?? `${cook} checked ${listWords([q.today ? "today's" : "", q.date ? `${dayName(q.date)}'s` : ""].filter(Boolean))} food`, body, dedupe: null });
  const reply = found.length ? addedLine(f, found) : `${homeTag(f)}: bahut accha, shukriya ji!`;
  return { replies: [{ household_id: f.household.id, body: reply }], actions, question: null, household_id: f.household.id, needs_ai: false };
}

/** When the check's things are needed: the visit that cooks them (the evening visit for dinner). */
function neededByFor(f: HomeFacts, date: IsoDate, mealIds: string[]): Date {
  const s = f.schedule!;
  const meals = f.meals.filter((m) => mealIds.includes(m.id));
  if (s.second_arrives_at && meals.length && meals.every((m) => m.meal === "dinner")) return neededBy(date, { ...s, arrives_at: s.second_arrives_at });
  return neededBy(date, s);
}

// ---------- Between her messages ----------

/**
 * Run every minute for a home whose cook is here (she wrote in the last 45 minutes):
 * the family picked the next day while she is still in the kitchen, or changed
 * today's menu after she had it. Both are replies inside her 24-hour window.
 */
export function sweepHome(f: HomeFacts, open: OpenQuestion | null, now: Date): Piece & { question: OpenQuestion | null | "keep" } {
  const replies: Out[] = [];
  const actions: CookAction[] = [];
  let question: OpenQuestion | null | "keep" = "keep";
  const changed = menuChanged(f, now);
  if (changed) {
    replies.push(changed);
    const ids = mealsOfDay(f, ist(now).date).filter((m) => m.with_cook_at).map((m) => m.id).filter(Boolean);
    actions.push({ type: "menu_given", household_id: f.household.id, meal_ids: ids });
  }
  const busy = open && Date.parse(open.expires_at) > now.getTime() && (open.type === "what_missing" || open.type === "confirm_missing" || open.type === "confirm_leave");
  if (cookPresent(f, now) && !busy) {
    const c = checkMessage(f, now, { onlyIfPicked: true });
    if (c.replies.length) {
      replies.push(...c.replies);
      actions.push(...c.actions);
      question = c.question;
    }
  }
  return { replies, actions, question };
}

// ---------- Small words ----------

function capital(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

export function listHindi(names: string[], and = "aur"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
}
