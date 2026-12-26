// Every word the WhatsApp bot says to the cook, in the languages WhatsApp speaks.
// Hinglish (Roman script) is the default. English is for a cook who asks for it, or
// whose home picked it. Any other language the cook set in the app gets Hinglish here
// until its WhatsApp words are written and checked.
//
// Rules for every phrase: one or two short lines, one thing at a time, nothing the cook didn't need,
// kind ("ji" / "please"), never a gendered verb, and the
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
  /** Every dish by name in one message, a line for each meal. */
  dishesAsk(lines: string): string;
  /** After the dish was described. */
  dishAgain: string;
  rightNow: string; // the dishes question again, without the dishes
  oneByOne: string; // before the first dish, when she says the list isn't clear
  dishButtons: string[];
  /** What the dish is, from what goes in it. */
  madeWith(things: string): string;
  /** Still not clear after the description: the family is told, and the next dish is asked. */
  dishFamilyWillTell: string;
  dishesDone: string;
  notLinked: string;
  loginLink(homes: string, slot: string): string;
  thanks: string;
  consentNoFirst: string;
  consentNoLater(names: string): string;
  consentFirst(homes: string): string;
  consentLater(tag: string): string;
  /** The hello was sent and something else came back: only the question. */
  consentAgain: string;
  /** The hello once more in the language she just picked: only what her yes is for. */
  consentShort: string;
  /** Once, right after her first Haan: under the video, or above the food while there is no video. */
  howTo(short: string): string;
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
  nextUndecided(plain: string): string;
  nextChecked(plain: string, dishes: string): string;
  /** Is this meal of today cooked? One meal at a time. */
  cookedAsk(meal: string): string;
  cookedButtons: string[];
  /** Today's meal in one line: already cooked, not cooked, or just what it is. */
  todayCooked(meal: string, dishes: string): string;
  todayNotCooked(meal: string, dishes: string): string;
  inShort(title: string, dishes: string): string;
  /** A later day with more or fewer people than usual: that meal, how many, and its food if picked. */
  otherCount(date: IsoDate, meal: string, people: number, usual: number, dishes: string): string;
  /** The same, for days in a row ("Rohan is away till Thursday"): no food, just how many. */
  otherCountDays(from: IsoDate, to: IsoDate, people: number, usual: number): string;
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
  explainIntro: "yeh dekhiye ji:",
  explainVideo: "Video",
  confirmedIntro: "Yeh banega:",
  dishAsk: (title, dish) => `*${title}*: ${dish}. Theek hai ji?`,
  dishesAsk: (lines) => `${lines}\n\nTheek hai ji?`,
  dishAgain: "Ab theek hai ji?",
  rightNow: "Upar wala khana theek hai ji?",
  oneByOne: "ek-ek karke dekhte hain ji.",
  dishButtons: ["Theek hai", "Samajh nahi aaya"],
  madeWith: (things) => `Isme ${things} lagta hai.`,
  dishFamilyWillTell: "theek hai ji, ghar wale bata denge.",
  dishesDone: "shukriya ji!",
  notLinked: "Namaste ji! Yeh number kisi ghar se juda nahi hai. Ghar walon se kahiye ki Sorted app mein jod dein.",
  loginLink: (homes, slot) => `${homes} ke liye app ka link:\n${slot}\n15 minute tak chalega. Kisi aur ko mat bhejiye.`,
  thanks: "Shukriya ji!",
  consentNoFirst: "theek hai ji. Jab chahein, *Haan* likh dijiye.",
  consentNoLater: (names) => `Theek hai ji, ${names} ko nahi joda.`,
  consentFirst: (homes) =>
    `Namaste ji! Main Sorted hoon, ${homes} ki taraf se. Roz ka khana yahin mil jayega.\n\n` +
    `Aapka number aur voice note sirf isi kaam ke liye rahenge. Kabhi hum bhi poochh lenge. Theek hai ji?\n\n_English ke liye *English*, band karne ke liye *Stop* likhiye._`,
  switchedHome: (before, now) => `*${before}* ki baat band. Ab sirf *${now}* ki baat:`,
  consentLater: (tag) => `${tag} ne bhi aapko joda hai. Wahan ka khana bhi yahin dikhayein?`,
  consentAgain: "Shuru karein ji?",
  consentShort: "Roz ka khana yahin mil jayega. Aapka number aur voice note sirf isi kaam ke liye rahenge. Theek hai ji?",
  howTo: (short) => `Shukriya ji! Ghar pahunch kar bas *${short}* likh dijiye.`,
  whatRanOut: "kya khatam hua ji? Likh ya bol dijiye.",
  leaveAsk: (day, names) => `${day} chhutti? ${names} ko bata dein?`,
  leaveNo: (names) => `Theek hai ji, ${names} ko nahi bataya.`,
  leaveDone: (names) => `Theek hai ji, ${names} ko bata diya.`,
  tellAgain: "theek hai ji, phir se bata dijiye kya kam hai.",
  whatMissing: (hasList) => (hasList ? "kya kam hai ji? Chuniye, ya likh / bol dijiye." : "kya kam hai ji? Likh ya bol dijiye."),
  pickDone: "ghar walon ko bata diya. Shukriya ji!",
  notUnderstoodExample: "samajh nahi aaya ji. Aise likhiye: *paneer nahi hai*.",
  thanksBack: "shukriya ji 🙏",
  sorry: "samajh nahi aaya ji.",
  help: (short) => `samajh nahi aaya ji. Khane ke liye *${short}* likhiye. Kuch kam ho to aise: *paneer nahi hai*.`,
  passedOn: "ghar walon ko bata diya.",
  confirmNote: (words) => `"${words}". Ghar walon ko bata dein?`,
  noteNo: "theek hai ji. Phir se likh ya bol dijiye.",
  pickNotFound: "yeh nahi mila ji. Naam likh dijiye.",
  pickAdded: (name) => `${name} ghar walon ko bhej diya.`,
  pickNoted: (name) => `${name} likh liya.`,
  anythingElse: "Aur kuch? Nahi to *Bas, itna hi* dabaiye.",
  toldThanks: "Shukriya ji!",
  homeNotLinked: (said) => `*${said}* aapke number se juda nahi hai. Ghar walon se kahiye ki app mein jod dein.`,
  whichHome: (options) => `Kaun sa ghar ji?\n${options}`,
  checkQuestion: (today, next) => `${today ? (next ? `Aaj aur ${next} ka` : "Aaj ka") : next ? `${next[0]!.toUpperCase()}${next.slice(1)} ka` : "Sab"} saamaan hai ji?`,
  readBack: (lead, spoken) => `${lead}: ${spoken}. Sahi hai ji?`,
  readBackLead: (day) => (day ? `${day[0]!.toUpperCase()}${day.slice(1)} ke liye` : "Aaj"),
  missingWord: (low) => (low ? "kam" : "nahi"),
  lowTag: " (kam)",
  ok: "theek hai ji.",
  menuNotDecided: "aaj ka menu abhi tay nahi hua.",
  cookedThanks: "shukriya ji!",
  dishChanged: "menu badla hai ji. Ab yeh hai:",
  madeOtherButton: "Kuch aur banaya",
  madeOtherAsk: "aaj kya bana ji? Chuniye.",
  madeOtherList: "Dish chuniye",
  madeOtherNone: "Inme se nahi",
  insteadOf: (t) => `${t} ki jagah`,
  swapped: (made, title, dishes) => `theek hai ji, aaj ${made}. Ab *${title.toUpperCase()}*: ${dishes}.`,
  madeOtherTold: "theek hai ji. Kya bana? Likh ya bol dijiye.",
  madeOtherNothing: "theek hai ji. Kya bana? Likh ya bol dijiye.",
  added: (things) => `${things} ghar walon ko bata diya. Shukriya ji!`,
  allGood: "shukriya ji!",
  notToday: (meal) => `*Aaj ${lowerMeal(meal)}*: aaj nahi banana hai.`,
  todayUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* abhi tay nahi hua. Jo ghar mein hai, usse bana lijiye.`,
  nothingToday: "Aaj ke liye kuch tay nahi hua. Jo ghar mein hai, usse bana lijiye.",
  arrived: (things) => `${things} aa gaya hai.`,
  notArrived: (things) => `${things} abhi nahi aaya.`,
  people: (n, spice) => `${n} log${spice ? `, ${SPICE_HI[spice]}` : ""}`,
  keepFood: (n) => `${n} log ka khana alag rakh dijiye.`,
  leftOut: (things) => ` (${things} nahi)`,
  menuChanged: "aaj ka menu badla hai ji.",
  today: (meal) => `Aaj ${lowerMeal(meal)}`,
  nextTitle: (date, today, meal) => {
    const day = hindiDay(date, today);
    const plain = `${day[0]!.toUpperCase()}${day.slice(1)} ${lowerMeal(meal)}`;
    return { title: `${plain} ke liye`, plain, day: day === "kal" ? hindiDayName(date) : "" };
  },
  nextUndecided: (plain) => `*${plain}* abhi tay nahi hua.`,
  nextChecked: (plain, dishes) => `*${plain}*: ${dishes}. Saamaan hai.`,
  cookedAsk: (meal) => `Aaj ka ${lowerMeal(meal)} ban gaya?`,
  cookedButtons: ["Ban gaya", "Abhi nahi"],
  todayCooked: (meal, dishes) => `*Aaj ${lowerMeal(meal)}* ban gaya hai: ${dishes}.`,
  todayNotCooked: (meal, dishes) => `*Aaj ${lowerMeal(meal)}* nahi bana: ${dishes}.`,
  inShort: (title, dishes) => `*${title}*: ${dishes}.`,
  otherCount: (date, meal, n, usual, dishes) => `*${capitalDay(hindiDayName(date))} ${dayAndMonth(date)} ${lowerMeal(meal)}*: ${n} log, ${moreOrFewer(n, usual, "zyada", "kam")}.${dishes && ` ${dishes}.`}`,
  otherCountDays: (from, to, n, usual) => `*${capitalDay(hindiDayName(from))} ${dayAndMonth(from)}${to === from ? "" : ` se ${hindiDayName(to)} ${dayAndMonth(to)}`}*: ${n} log, ${moreOrFewer(n, usual, "zyada", "kam")}.`,
  todayWasUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* ke liye kuch tay nahi hua tha.`,
  todayLaterUndecided: (meal) => `*Aaj ${lowerMeal(meal)}* abhi tay nahi hua.`,
  nextNotCooking: (plain) => `*${plain}*: nahi banana hai.`,
  tomorrowOff: "*Kal* aapki chhutti hai.",
  pickButton: "Saamaan chuniye",
  pickDoneRow: "Bas, itna hi",
  day: (date, today) => hindiDay(date, today),
  languageSet: "Theek hai ji, ab Hinglish.",
  takeYourTime: "aaram se ji.",
  noPictures: "photo nahi dikhti ji. Likh ya bol dijiye.",
  voiceEmpty: "awaaz saaf nahi aayi ji. Phir se bol dijiye.",
  planIs: "plan yeh hai:",
  arrivedAsk: "kya aap ghar par hain?",
  arrivedButtons: ["Haan ji", "Aaj nahi"],
  notTodayDone: "theek hai ji, ghar walon ko bata diya.",
  stopped: "theek hai ji, ab pehle se message nahi aayega.",
  remind: (line) => `ek baar bata dijiye ji. ${line}`,
  sayAgain: "theek se sunai nahi diya ji. Ek baar phir bol dijiye.",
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

const capitalDay = (d: string) => d[0]!.toUpperCase() + d.slice(1);
/** "2 January". */
const dayAndMonth = (date: IsoDate) => `${Number(date.slice(8))} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(date.slice(5, 7)) - 1]}`;
const moreOrFewer = (n: number, usual: number, more: string, fewer: string) => `${Math.abs(n - usual)} ${n > usual ? more : fewer}`;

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
  explainIntro: "here is each dish:",
  explainVideo: "Video",
  confirmedIntro: "To cook:",
  dishAsk: (title, dish) => `*${title}*: ${dish}. Is that clear?`,
  dishesAsk: (lines) => `${lines}\n\nIs that clear?`,
  dishAgain: "Is it clear now?",
  rightNow: "Is the food above clear?",
  oneByOne: "let's go one by one.",
  dishButtons: ["Yes, clear", "Not clear"],
  madeWith: (things) => `It is made with ${things}.`,
  dishFamilyWillTell: "okay, the family will explain it.",
  dishesDone: "thank you!",
  notLinked: "Namaste! This number isn't linked to a home yet. Please ask the family to add it in the Sorted app.",
  loginLink: (homes, slot) => `App link for ${homes}:\n${slot}\nIt works for 15 minutes. Please don't share it.`,
  thanks: "Thank you!",
  consentNoFirst: "okay. Whenever you're ready, send *Yes*.",
  consentNoLater: (names) => `Okay, I haven't added ${names}.`,
  consentFirst: (homes) =>
    `Namaste! I'm Sorted, from ${homes}. You'll get each day's food here.\n\n` +
    `Your number and voice notes are used only for this. I may also ask you sometimes. Okay?\n\n_To stop, send *Stop*._`,
  switchedHome: (before, now) => `Done with *${before}*. Now only *${now}*:`,
  consentLater: (tag) => `${tag} has added you too. Shall I show their food here as well?`,
  consentAgain: "Shall we start?",
  consentShort: "You'll get each day's food here. Your number and voice notes are used only for this. Okay?",
  howTo: (short) => `Thank you! When you reach the home, just send *${short}*.`,
  whatRanOut: "what has run out? Please type or say it.",
  leaveAsk: (day, names) => `Day off ${day}? Shall I tell ${names}?`,
  leaveNo: (names) => `Okay, I haven't told ${names}.`,
  leaveDone: (names) => `Okay, I've told ${names}.`,
  tellAgain: "okay, please tell me again what's missing.",
  whatMissing: (hasList) => (hasList ? "what's missing? Choose, type or say it." : "what's missing? Type or say it."),
  pickDone: "I've told the family. Thank you!",
  notUnderstoodExample: "sorry, I didn't understand. Write it like this: *no paneer*.",
  thanksBack: "thank you 🙏",
  sorry: "sorry, I didn't understand.",
  help: (short) => `sorry, I didn't understand. For the food, send *${short}*. If something's missing: *no paneer*.`,
  passedOn: "I've told the family.",
  confirmNote: (words) => `"${words}". Shall I tell the family?`,
  noteNo: "okay. Please type or say it again.",
  pickNotFound: "I couldn't find that. Please type its name.",
  pickAdded: (name) => `I've sent ${name} to the family.`,
  pickNoted: (name) => `Noted ${name}.`,
  anythingElse: "Anything else? If not, tap *That's all*.",
  toldThanks: "Thank you!",
  homeNotLinked: (said) => `*${said}* isn't linked to your number. Please ask the family to add it in the app.`,
  whichHome: (options) => `Which home?\n${options}`,
  checkQuestion: (today, next) => (today || next ? `Is everything for ${[today ? "today" : "", next ?? ""].filter(Boolean).join(" and ")} at home?` : "Is everything at home?"),
  readBack: (lead, spoken) => `${lead}: ${spoken}. Is that right?`,
  readBackLead: (day) => (day ? `For ${day}` : "Today"),
  missingWord: (low) => (low ? "low" : "missing"),
  lowTag: " (low)",
  ok: "okay.",
  menuNotDecided: "today's menu isn't decided yet.",
  cookedThanks: "thank you!",
  dishChanged: "the menu has changed. Now:",
  madeOtherButton: "Made something else",
  madeOtherAsk: "what did you make today? Please choose.",
  madeOtherList: "Pick the dish",
  madeOtherNone: "None of these",
  insteadOf: (t) => `For ${t.toLowerCase()}`,
  swapped: (made, title, dishes) => `okay, ${made} today. Now *${title.toUpperCase()}*: ${dishes}.`,
  madeOtherTold: "okay. What was made? Please type or say it.",
  madeOtherNothing: "okay. What was made? Please type or say it.",
  added: (things) => `I've told the family: ${things}. Thank you!`,
  allGood: "thank you!",
  notToday: (meal) => `*Today's ${lowerMeal(meal)}*: no cooking today.`,
  todayUndecided: (meal) => `*Today's ${lowerMeal(meal)}* isn't decided yet. Please make something with what's at home.`,
  nothingToday: "Nothing is decided for today. Please make something with what's at home.",
  arrived: (things) => `${things} has come.`,
  notArrived: (things) => `${things} hasn't come yet.`,
  people: (n, spice) => `${n} ${n === 1 ? "person" : "people"}${spice ? `, ${SPICE_EN[spice]}` : ""}`,
  keepFood: (n) => `Please keep food aside for ${n}.`,
  leftOut: (things) => ` (no ${things})`,
  menuChanged: "today's menu has changed.",
  today: (meal) => `Today's ${lowerMeal(meal)}`,
  nextTitle: (date, today, meal) => {
    const day = enDay(date, today);
    const plain = day === "today" ? `Today's ${lowerMeal(meal)}` : day === "tomorrow" ? `Tomorrow's ${lowerMeal(meal)}` : `${day}'s ${lowerMeal(meal)}`;
    return { title: `For ${plain.charAt(0).toLowerCase()}${plain.slice(1)}`, plain, day: day === "tomorrow" ? dayName(date) : "" };
  },
  nextUndecided: (plain) => `*${plain}* isn't decided yet.`,
  nextChecked: (plain, dishes) => `*${plain}*: ${dishes}. Things are at home.`,
  cookedAsk: (meal) => `Is today's ${lowerMeal(meal)} cooked?`,
  cookedButtons: ["Yes, cooked", "Not yet"],
  todayCooked: (meal, dishes) => `*Today's ${lowerMeal(meal)}* is cooked: ${dishes}.`,
  todayNotCooked: (meal, dishes) => `*Today's ${lowerMeal(meal)}* wasn't cooked: ${dishes}.`,
  inShort: (title, dishes) => `*${title}*: ${dishes}.`,
  otherCount: (date, meal, n, usual, dishes) => `*${dayName(date)} ${dayAndMonth(date)} ${lowerMeal(meal)}*: ${n} people, ${moreOrFewer(n, usual, "more", "fewer")}.${dishes && ` ${dishes}.`}`,
  otherCountDays: (from, to, n, usual) => `*${dayName(from)} ${dayAndMonth(from)}${to === from ? "" : ` to ${dayName(to)} ${dayAndMonth(to)}`}*: ${n} people, ${moreOrFewer(n, usual, "more", "fewer")}.`,
  todayWasUndecided: (meal) => `Nothing was decided for *today's ${lowerMeal(meal)}*.`,
  todayLaterUndecided: (meal) => `*Today's ${lowerMeal(meal)}* isn't decided yet.`,
  nextNotCooking: (plain) => `*${plain}*: no cooking.`,
  tomorrowOff: "*Tomorrow* is your day off.",
  pickButton: "Choose items",
  pickDoneRow: "That's all",
  day: (date, today) => enDay(date, today),
  languageSet: "Okay, English now.",
  takeYourTime: "take your time.",
  noPictures: "I can't see pictures. Please type or say it.",
  voiceEmpty: "I couldn't hear that clearly. Please say it again.",
  planIs: "this is the plan:",
  arrivedAsk: "have you reached the home?",
  arrivedButtons: ["Yes", "Not today"],
  notTodayDone: "okay, I've told the family.",
  stopped: "okay, I won't message you first any more.",
  remind: (line) => `one quick check, please. ${line}`,
  sayAgain: "I couldn't make that out. Please say it once more.",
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
