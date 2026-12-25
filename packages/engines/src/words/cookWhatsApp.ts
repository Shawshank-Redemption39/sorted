// Every word the WhatsApp bot says to the cook, in the languages WhatsApp speaks.
// Hinglish (Roman script) is the default. English is for a cook who asks for it, or
// whose home picked it. Any other language the cook set in the app gets Hinglish here
// until its WhatsApp words are written and checked.
//
// Rules for every phrase: short, kind ("ji" / "please"), never a gendered verb, and the
// home's name is added by the caller, never here.

import type { CookLanguage } from "../../../shared/src/index.ts";
import { dayName, daysBetween, hindiDay, hindiDayName, mealWord } from "../days/days.ts";
import type { IsoDate } from "../../../shared/src/index.ts";

export type WaLanguage = "hinglish" | "en";

/** The language WhatsApp writes in for a cook's chosen language. */
export function waLanguage(l: CookLanguage | null | undefined): WaLanguage {
  return l === "en" ? "en" : "hinglish";
}

export type Spice = "mild" | "medium" | "hot";

export interface WaWords {
  lang: WaLanguage;
  and: string;
  or: string;
  yesNo: string[];
  checkButtons: string[];
  /** After the dishes were explained: the same question, without "not clear". */
  checkButtonsShort: string[];
  /** She said the menu is not clear: each dish again by name, day in front, with a video. */
  explainIntro: string;
  explainVideo: string;
  /** "Yeh banega:" before the dishes she just said yes to, each with its day. */
  confirmedIntro: string;
  /** One dish at a time, by name, the day in capitals in front. */
  dishAsk(title: string, dish: string): string;
  dishButtons: string[];
  /** What the dish is, from what goes in it. */
  madeWith(things: string): string;
  dishExplain: string;
  /** Still not clear after the description: the family is told, and the next dish is asked. */
  dishFamilyWillTell: string;
  dishesDone: string;
  hello: string;
  notLinked: string;
  loginLink(homes: string, slot: string): string;
  thanks: string;
  consentThanks(names: string): string;
  consentNoFirst: string;
  consentNoLater(names: string): string;
  consentFirst(homes: string, short: string): string;
  consentLater(tag: string): string;
  switchedHome(before: string, now: string): string;
  whatRanOut: string;
  leaveAsk(day: string, names: string): string;
  leaveNo(names: string): string;
  leaveDone(names: string): string;
  tellAgain: string;
  whatMissing(hasList: boolean): string;
  pickDone: string;
  notUnderstoodExample: string;
  thanksBack: string;
  sorry: string;
  help(short: string): string;
  passedOn: string;
  confirmNote(words: string): string;
  noteNo: string;
  pickNotFound: string;
  pickAdded(name: string): string;
  pickNoted(name: string): string;
  anythingElse: string;
  toldThanks: string;
  whichHome(options: string): string;
  /** She named a home that isn't linked to her number. */
  homeNotLinked(said: string): string;
  checkQuestion(today: boolean, next: string | null): string;
  readBack(lead: string, spoken: string): string;
  readBackLead(day: string | null): string;
  missingWord(low: boolean): string;
  lowTag: string;
  ok: string;
  menuNotDecided: string;
  cookedThanks: string;
  /** Under "done cooking": she made a dish from another day. */
  dishChanged: string;
  madeOtherButton: string;
  madeOtherAsk: string;
  madeOtherList: string;
  madeOtherNone: string;
  /** A section of the list: "Aaj lunch ki jagah". */
  insteadOf(todayMeal: string): string;
  /** She made a later day's dish today: the two days are swapped, and she is told what that day is now. */
  swapped(madeToday: string, laterTitle: string, laterDishes: string): string;
  madeOtherTold: string;
  madeOtherNothing: string;
  added(things: string): string;
  allGood: string;
  notToday(meal: string): string;
  todayUndecided(meal: string): string;
  nothingToday: string;
  arrived(things: string): string;
  notArrived(things: string): string;
  people(n: number, spice: Spice | null | undefined): string;
  keepFood(n: number): string;
  leftOut(things: string): string;
  menuChanged: string;
  today(meal: string): string;
  /** "Kal dinner ke liye" and the day's name when it is tomorrow ("Guruvaar"). */
  nextTitle(date: IsoDate, today: IsoDate, meal: string): { title: string; plain: string; day: string };
  nextUndecided(plain: string, willTell: boolean): string;
  nextChecked(plain: string, day: string, dishes: string, byFamily: boolean): string;
  /** Is this meal of today cooked? One meal at a time. */
  cookedAsk(meal: string): string;
  cookedButtons: string[];
  /** Today's meal in one line: already cooked, not cooked, or just what it is. */
  todayCooked(meal: string, dishes: string): string;
  todayNotCooked(meal: string, dishes: string): string;
  inShort(title: string, dishes: string): string;
  /** Its time has passed and nothing was ever picked. */
  todayWasUndecided(meal: string): string;
  /** Not picked yet, and it is for a later visit. */
  todayLaterUndecided(meal: string): string;
  nextNotCooking(plain: string): string;
  tomorrowOff: string;
  pickButton: string;
  pickDoneRow: string;
  day(date: IsoDate, today: IsoDate): string;
  languageSet: string;
  /** She asked for a moment: the question waits. */
  takeYourTime: string;
  /** A photo, sticker or anything else without words. */
  noPictures: string;
  voiceEmpty: string;
  /** A voice note whose words made no sense. */
  sayAgain: string;
  /** 15 minutes after the usual time, with no message yet. */
  arrivedAsk: string;
  arrivedButtons: string[];
  notTodayDone: string;
  /** "Mujhe message mat bhejo". */
  stopped: string;
  /** The read-back, once more, when it got no answer. */
  remind(line: string): string;
  /** Before the plan, when what the cook said they'd make is something else. */
  planIs: string;
  /** What was clear in a note with an unclear thing in it. */
  noted(things: string): string;
  whichThing(words: string, choose: boolean): string;
  somethingElse: string;
  typeItsName: string;
  /** The question at the end of every read-back. */
  rightAsk: string;
  leaveNoted(days: string): string;
  willPassOn(words: string): string;
  leaveDay(date: IsoDate, today: IsoDate): string;
  fromTo(a: string, b: string): string;
}

const SPICE_HI: Record<Spice, string> = { mild: "kam teekha", medium: "medium teekha", hot: "zyada teekha" };
const SPICE_EN: Record<Spice, string> = { mild: "mild", medium: "medium spicy", hot: "extra spicy" };

const lowerMeal = (m: string) => mealWord(m).toLowerCase();

const hinglish: WaWords = {
  lang: "hinglish",
  and: "aur",
  or: "ya",
  yesNo: ["Haan ji", "Nahi"],
  checkButtons: ["Haan ji", "Kuch kam hai"],
  checkButtonsShort: ["Haan ji", "Kuch kam hai"],
  explainIntro: "koi baat nahi ji. Ek ek karke dekhiye, din ke saath:",
  explainVideo: "Video",
  confirmedIntro: "Yeh banega:",
  dishAsk: (title, dish) => `*${title}*: ${dish}. Theek hai ji?`,
  dishButtons: ["Theek hai", "Samajh nahi aaya"],
  madeWith: (things) => `Isme ${things} lagta hai.`,
  dishExplain: "koi baat nahi ji.",
  dishFamilyWillTell: "koi baat nahi ji, ghar wale aapko bata denge.",
  dishesDone: "sab pakka. Bahut shukriya ji!",
  hello: "Namaste ji!",
  notLinked: "Namaste ji! Yeh number abhi kisi ghar se juda nahi hai. Ghar walon se kahiye ki Sorted app mein aapka number jod dein.",
  loginLink: (homes, slot) => `${homes} ke liye Sorted app ka link:\n${slot}\n15 minute tak chalega, sirf ek baar. Yeh link kisi aur ko mat bhejiye.`,
  thanks: "Bahut dhanyavaad ji!",
  consentThanks: (names) => `Bahut dhanyavaad ji! Ab se ghar pahunch kar bas ${names} likh dijiye.`,
  consentNoFirst: "koi baat nahi ji. Jab chahein, *Haan* likh dijiye.",
  consentNoLater: (names) => `Theek hai ji. ${names} ko kuch nahi bataya jayega.`,
  consentFirst: (homes, short) =>
    `Namaste ji! Main Sorted hoon. ${homes} ne aapko yahan joda hai.\n` +
    `Har roz ghar pahunch kar bas *${short}* likh dijiye. Aaj kya banana hai aur kitna, yahin mil jayega. Agle din ka saamaan bhi ek baar dekh lijiye. Jo kam ho bata dijiye, ghar wale mangwa lenge. Phone karne ki zaroorat nahi padegi. Kabhi aapka message na aaye to yahan se ek baar poochh lenge.\n\n` +
    `Aapka number aur voice note sirf khane ke kaam ke liye rakhe jaate hain. Theek hai?\n\n_English chahiye to *English* likh dijiye._`,
  switchedHome: (before, now) => `*${before}* ki baat band. Ab sirf *${now}* ki baat:`,
  consentLater: (tag) =>
    `${tag} ne bhi aapko Sorted par joda hai. Wahan ka menu aur saamaan bhi yahin milega.\n` +
    `Aapka number aur voice note sirf khane ke kaam ke liye rakhe jaate hain. ${tag} ke liye theek hai?`,
  whatRanOut: "kya khatam hua hai? Likh kar ya bol kar bata dijiye.",
  leaveAsk: (day, names) => `${day} chhutti? ${names} ko bata dein?`,
  leaveNo: (names) => `Theek hai ji, ${names} ko kuch nahi bataya.`,
  leaveDone: (names) => `Theek hai ji, ${names} ko bata diya. Aaram kijiye!`,
  tellAgain: "koi baat nahi, phir se bata dijiye kya kam hai.",
  whatMissing: (hasList) => `koi baat nahi. Kya kam hai? ${hasList ? "*Saamaan chuniye* dabakar ek-ek karke chuniye, ya sab ek saath likh / bol dijiye (jaise: paneer, tamatar, pyaz)." : "Sab ek saath likh ya bol dijiye (jaise: paneer, tamatar, pyaz)."}`,
  pickDone: "theek hai ji, ghar walon ko bata diya. Shukriya ji!",
  notUnderstoodExample: "maaf kijiye, samajh nahi aaya. Aise likh dijiye: *paneer nahi hai, tamatar kam hai*.",
  thanksBack: "shukriya ji 🙏",
  sorry: "maaf kijiye, samajh nahi aaya.",
  help: (short) => `maaf kijiye, samajh nahi aaya. Ghar pahunch kar bas *${short}* likh dijiye, menu mil jayega. Kuch kam ho to aise likh dijiye: *paneer nahi hai, tamatar kam hai*.`,
  passedOn: "ghar walon ko bata diya hai.",
  confirmNote: (words) => `maine yeh suna: "${words}". Yeh ghar walon ko bhej doon?`,
  noteNo: "koi baat nahi. Phir se bol dijiye, ya likh kar bata dijiye.",
  pickNotFound: "maaf kijiye, yeh nahi mila. Likh kar bata dijiye kya kam hai.",
  pickAdded: (name) => `${name} ghar walon ko bhej diya.`,
  pickNoted: (name) => `${name} likh liya.`,
  anythingElse: "Aur kuch kam hai? Phir se chuniye, ya sabse upar *Bas, itna hi* dabaiye.",
  toldThanks: "Woh dekh kar mangwa lenge, shukriya ji!",
  homeNotLinked: (said) => `*${said}* aapke number se juda nahi hai. Ghar walon se kahiye ki app mein aapka yeh number jod dein.`,
  whichHome: (options) => `Kaun sa ghar? Ghar ka naam likh dijiye (ya number):\n${options}`,
  checkQuestion: (today, next) => (today ? (next ? `Aaj aur ${next} ka sab saamaan ghar mein hai?` : "Aaj ka sab saamaan ghar mein hai?") : next ? `${next[0]!.toUpperCase()}${next.slice(1)} ka sab saamaan ghar mein hai?` : "Kya sab saamaan ghar mein hai?"),
  readBack: (lead, spoken) => `${lead}: ${spoken}. Sahi hai ji?`,
  readBackLead: (day) => (day ? `${day[0]!.toUpperCase()}${day.slice(1)} ke liye` : "Aaj"),
  missingWord: (low) => (low ? "kam" : "nahi"),
  lowTag: " (kam)",
  ok: "theek hai ji.",
  menuNotDecided: "aaj ka menu abhi tay nahi hua.",
  cookedThanks: "bahut shukriya ji!",
  dishChanged: "menu badal gaya hai ji. Ab yeh hai:",
  madeOtherButton: "Kuch aur banaya",
  madeOtherAsk: "koi baat nahi ji. Aaj kya bana? Neeche se chuniye.",
  madeOtherList: "Dish chuniye",
  madeOtherNone: "Inme se nahi",
  insteadOf: (t) => `${t} ki jagah`,
  swapped: (made, title, dishes) => `theek hai ji, likh liya: aaj ${made} bana. Ab *${title.toUpperCase()}*: ${dishes}.`,
  madeOtherTold: "theek hai ji, ghar walon ko bata diya hai. Kya bana, likh kar ya bol kar bata dijiye.",
  madeOtherNothing: "theek hai ji. Kya bana, likh kar ya bol kar bata dijiye, ghar walon ko bata denge.",
  added: (things) => `${things} ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!`,
  allGood: "bahut accha, shukriya ji!",
  notToday: (meal) => `*Aaj ${lowerMeal(meal)}*: aaj nahi banana hai.`,
  todayUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* abhi tay nahi hua. Jo ghar mein hai, usse bana lijiye.`,
  nothingToday: "Aaj ke liye kuch tay nahi hua. Jo ghar mein hai, usse bana lijiye.",
  arrived: (things) => `${things} aa gaya hai.`,
  notArrived: (things) => `${things} abhi nahi aaya.`,
  people: (n, spice) => `${n} log${spice ? `, ${SPICE_HI[spice]}` : ""}`,
  keepFood: (n) => `${n} log ka khana alag rakh dijiye.`,
  leftOut: (things) => ` (${things} nahi)`,
  menuChanged: "maaf kijiye, aaj ka menu badla hai.",
  today: (meal) => `Aaj ${lowerMeal(meal)}`,
  nextTitle: (date, today, meal) => {
    const day = hindiDay(date, today);
    const plain = `${day[0]!.toUpperCase()}${day.slice(1)} ${lowerMeal(meal)}`;
    return { title: `${plain} ke liye`, plain, day: day === "kal" ? hindiDayName(date) : "" };
  },
  nextUndecided: (plain, willTell) => `*${plain}* abhi tay nahi hua.${willTell ? " Ghar wale tay karenge to yahin bata denge." : ""}`,
  nextChecked: (plain, day, dishes, byFamily) => `*${plain}*${day ? ` (${day})` : ""}: ${dishes}. ${byFamily ? "Ghar walon ne saamaan dekh liya hai." : "Saamaan pehle hi dekh liya gaya hai."}`,
  cookedAsk: (meal) => `Aaj ka ${lowerMeal(meal)} ban gaya?`,
  cookedButtons: ["Ban gaya", "Abhi nahi"],
  todayCooked: (meal, dishes) => `*Aaj ${lowerMeal(meal)}* ban gaya hai: ${dishes}.`,
  todayNotCooked: (meal, dishes) => `*Aaj ${lowerMeal(meal)}* nahi bana: ${dishes}.`,
  inShort: (title, dishes) => `*${title}*: ${dishes}.`,
  todayWasUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* ke liye kuch tay nahi hua tha.`,
  todayLaterUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* abhi tay nahi hua.`,
  nextNotCooking: (plain) => `*${plain}*: nahi banana hai.`,
  tomorrowOff: "*Kal* aapki chhutti hai.",
  pickButton: "Saamaan chuniye",
  pickDoneRow: "Bas, itna hi",
  day: (date, today) => hindiDay(date, today),
  languageSet: "Theek hai ji, ab se Hinglish mein likhenge.",
  takeYourTime: "koi baat nahi ji, aaram se dekh kar bata dijiye.",
  noPictures: "yahan sirf likha hua ya voice note samajh aata hai. Likh kar ya bol kar bata dijiye.",
  voiceEmpty: "voice note mein awaaz saaf nahi aayi. Phir se bol dijiye, ya likh dijiye.",
  planIs: "plan yeh hai:",
  arrivedAsk: "kya aap ghar par hain?",
  arrivedButtons: ["Haan ji", "Aaj nahi"],
  notTodayDone: "theek hai ji, ghar walon ko bata diya. Shukriya!",
  stopped: "theek hai ji, ab yahan se pehle message nahi aayega. Aap jab chahein likh dijiye.",
  remind: (line) => `bas ek baar bata dijiye ji. ${line}`,
  sayAgain: "awaaz saaf samajh nahi aayi. Ek baar phir bol dijiye, ya likh dijiye.",
  noted: (things) => `${things} likh liya.`,
  whichThing: (words, choose) => `*${words}* matlab kya, ji? ${choose ? "Neeche se chuniye." : "Naam likh ya bol dijiye."}`,
  somethingElse: "Kuch aur",
  typeItsName: "uska naam likh ya bol dijiye.",
  rightAsk: "Sahi hai ji?",
  leaveNoted: (days) => `${days} chhutti.`,
  willPassOn: (words) => `Ghar walon ko yeh bhi bata dein: "${words}".`,
  leaveDay: (date, today) => (daysBetween(today, date) === 2 ? "parso" : daysBetween(today, date) > 6 ? `${Number(date.slice(8))} tarikh` : hindiDay(date, today)),
  fromTo: (a, b) => `${a} se ${b} tak`,
};

/** "today", "tomorrow", or the day's name. */
function enDay(date: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, date);
  return diff === 0 ? "today" : diff === 1 ? "tomorrow" : dayName(date);
}
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

const en: WaWords = {
  lang: "en",
  and: "and",
  or: "or",
  yesNo: ["Yes", "No"],
  checkButtons: ["Yes, all there", "Something's missing"],
  checkButtonsShort: ["Yes, all there", "Something's missing"],
  explainIntro: "no problem. Here is each dish again, with its day:",
  explainVideo: "Video",
  confirmedIntro: "This is what gets made:",
  dishAsk: (title, dish) => `*${title}*: ${dish}. Is that clear?`,
  dishButtons: ["Yes, clear", "Not clear"],
  madeWith: (things) => `It is made with ${things}.`,
  dishExplain: "no problem.",
  dishFamilyWillTell: "no problem, the family will explain it to you.",
  dishesDone: "all confirmed. Thank you so much!",
  hello: "Namaste!",
  notLinked: "Namaste! This number isn't linked to a home yet. Please ask the family to add your number in the Sorted app.",
  loginLink: (homes, slot) => `Your Sorted app link for ${homes}:\n${slot}\nIt works for 15 minutes, once only. Please don't send this link to anyone else.`,
  thanks: "Thank you so much!",
  consentThanks: (names) => `Thank you so much! From now on, when you reach the home just send ${names}.`,
  consentNoFirst: "no problem. Whenever you're ready, just send *Yes*.",
  consentNoLater: (names) => `Okay. ${names} won't be told anything.`,
  consentFirst: (homes, short) =>
    `Namaste! I'm Sorted. ${homes} added you here.\n` +
    `Every day when you reach the home, just send *${short}*. You'll get what to cook today and how much. Please also check the things for the next day. Tell me what's missing and the family will order it. No need to phone anyone. If I don't hear from you, I may ask you once here.\n\n` +
    `Your number and voice notes are kept only for the cooking. Is that okay?`,
  switchedHome: (before, now) => `Done with *${before}*. Now only *${now}*:`,
  consentLater: (tag) =>
    `${tag} has also added you on Sorted. You'll get their menu and shopping here too.\n` +
    `Your number and voice notes are kept only for the cooking. Is that okay for ${tag}?`,
  whatRanOut: "what has run out? Please type it or send a voice note.",
  leaveAsk: (day, names) => `Day off ${day}? Shall I tell ${names}?`,
  leaveNo: (names) => `Okay, I haven't told ${names} anything.`,
  leaveDone: (names) => `Okay, I've told ${names}. Take rest!`,
  tellAgain: "no problem, please tell me again what's missing.",
  whatMissing: (hasList) => `no problem. What's missing? ${hasList ? "Tap *Choose items* to pick them one by one, or type / say them all at once (like: paneer, tomato, onion)." : "Type or say them all at once (like: paneer, tomato, onion)."}`,
  pickDone: "okay, I've told the family. Thank you!",
  notUnderstoodExample: "sorry, I didn't understand. Please write it like this: *no paneer, tomatoes low*.",
  thanksBack: "thank you 🙏",
  sorry: "sorry, I didn't understand.",
  help: (short) => `sorry, I didn't understand. When you reach the home, just send *${short}* to get the menu. If something's missing, write it like this: *no paneer, tomatoes low*.`,
  passedOn: "I've told the family.",
  confirmNote: (words) => `I heard: "${words}". Shall I send this to the family?`,
  noteNo: "no problem. Please say it again, or type it.",
  pickNotFound: "sorry, I couldn't find that. Please type what's missing.",
  pickAdded: (name) => `I've sent ${name} to the family.`,
  pickNoted: (name) => `Noted ${name}.`,
  anythingElse: "Anything else? Choose again, or tap *That's all* at the top.",
  toldThanks: "They'll check and order it, thank you!",
  homeNotLinked: (said) => `*${said}* isn't linked to your number. Please ask the family to add this number in their app.`,
  whichHome: (options) => `Which home? Please type its name (or the number):\n${options}`,
  checkQuestion: (today, next) => (today ? (next ? `Is everything for today and ${next} at home?` : "Is everything for today at home?") : next ? `Is everything for ${next} at home?` : "Is everything at home?"),
  readBack: (lead, spoken) => `${lead}: ${spoken}. Is that right?`,
  readBackLead: (day) => (day ? `For ${day}` : "Today"),
  missingWord: (low) => (low ? "low" : "missing"),
  lowTag: " (low)",
  ok: "okay.",
  menuNotDecided: "today's menu isn't decided yet.",
  cookedThanks: "thank you so much!",
  dishChanged: "the menu has changed. It is now:",
  madeOtherButton: "Made something else",
  madeOtherAsk: "no problem. What did you make today? Please pick it below.",
  madeOtherList: "Pick the dish",
  madeOtherNone: "None of these",
  insteadOf: (t) => `Instead of ${t.toLowerCase()}`,
  swapped: (made, title, dishes) => `okay, noted: ${made} was made today. Now *${title.toUpperCase()}*: ${dishes}.`,
  madeOtherTold: "okay, the family has been told. Please type or say what was made.",
  madeOtherNothing: "okay. Please type or say what was made, and the family will be told.",
  added: (things) => `I've sent ${things} to the family. They'll check and order it, thank you!`,
  allGood: "very good, thank you!",
  notToday: (meal) => `*Today's ${lowerMeal(meal)}*: no cooking today.`,
  todayUndecided: (meal) => `*Today's ${lowerMeal(meal)}* isn't decided yet. Please make something with what's at home.`,
  nothingToday: "Nothing is decided for today. Please make something with what's at home.",
  arrived: (things) => `${things} has come.`,
  notArrived: (things) => `${things} hasn't come yet.`,
  people: (n, spice) => `${n} people${spice ? `, ${SPICE_EN[spice]}` : ""}`,
  keepFood: (n) => `Please keep food aside for ${n}.`,
  leftOut: (things) => ` (no ${things})`,
  menuChanged: "sorry, today's menu has changed.",
  today: (meal) => `Today's ${lowerMeal(meal)}`,
  nextTitle: (date, today, meal) => {
    const day = enDay(date, today);
    const plain = day === "today" ? `Today's ${lowerMeal(meal)}` : day === "tomorrow" ? `Tomorrow's ${lowerMeal(meal)}` : `${day}'s ${lowerMeal(meal)}`;
    return { title: `For ${plain.charAt(0).toLowerCase()}${plain.slice(1)}`, plain, day: day === "tomorrow" ? dayName(date) : "" };
  },
  nextUndecided: (plain, willTell) => `*${plain}* isn't decided yet.${willTell ? " I'll tell you here when the family decides." : ""}`,
  nextChecked: (plain, day, dishes, byFamily) => `*${plain}*${day ? ` (${day})` : ""}: ${dishes}. ${byFamily ? "The family has already checked the things." : "The things are already checked."}`,
  cookedAsk: (meal) => `Is today's ${lowerMeal(meal)} cooked?`,
  cookedButtons: ["Yes, cooked", "Not yet"],
  todayCooked: (meal, dishes) => `*Today's ${lowerMeal(meal)}* is cooked: ${dishes}.`,
  todayNotCooked: (meal, dishes) => `*Today's ${lowerMeal(meal)}* wasn't cooked: ${dishes}.`,
  inShort: (title, dishes) => `*${title}*: ${dishes}.`,
  todayWasUndecided: (meal) => `Nothing was decided for *today's ${lowerMeal(meal)}*.`,
  todayLaterUndecided: (meal) => `*Today's ${lowerMeal(meal)}* isn't decided yet.`,
  nextNotCooking: (plain) => `*${plain}*: no cooking.`,
  tomorrowOff: "*Tomorrow* is your day off.",
  pickButton: "Choose items",
  pickDoneRow: "That's all",
  day: (date, today) => enDay(date, today),
  languageSet: "Okay, I'll write in English from now on.",
  takeYourTime: "no problem, please check and tell me.",
  noPictures: "I can only read text and voice notes here. Please type it or say it.",
  voiceEmpty: "I couldn't hear the voice note clearly. Please say it again, or type it.",
  planIs: "this is the plan:",
  arrivedAsk: "have you reached the home?",
  arrivedButtons: ["Yes", "Not today"],
  notTodayDone: "okay, I've told the family. Thank you!",
  stopped: "okay, I won't message you first any more. You can still write to me any time.",
  remind: (line) => `just one quick check, please. ${line}`,
  sayAgain: "I couldn't make that out. Please say it once more, or type it.",
  noted: (things) => `Noted ${things}.`,
  whichThing: (words, choose) => `What is *${words}*? ${choose ? "Please choose below." : "Please type or say its name."}`,
  somethingElse: "Something else",
  typeItsName: "please type or say its name.",
  rightAsk: "Is that right?",
  leaveNoted: (days) => `Day off: ${days}.`,
  willPassOn: (words) => `I'll also tell the family: "${words}".`,
  leaveDay: (date, today) => (daysBetween(today, date) > 6 ? `on the ${ordinal(Number(date.slice(8)))}` : enDay(date, today)),
  fromTo: (a, b) => `from ${a} to ${b}`,
};

export function waWords(l: CookLanguage | WaLanguage | null | undefined): WaWords {
  return l === "en" ? en : hinglish;
}

export { cap as capitalFirst };
