// The cook's language: her choice, the words in it, and the names of dishes, items and days.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import {
  COOK_LANGUAGES,
  LOCALES,
  hindiDayName,
  inScript,
  listIn,
  say,
  spokenName,
  type CookDish,
  type CookLanguage,
  type CookWord,
  type Ingredient,
  type IsoDate,
  type Meal,
  type Weekday,
} from "../lib/engines";

const LANG_KEY = "sorted-cook-language";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAY_DATE: Record<Weekday, IsoDate> = { sun: "2026-12-06", mon: "2026-12-07", tue: "2026-12-08", wed: "2026-12-09", thu: "2026-12-10", fri: "2026-12-11", sat: "2026-12-12" };

export function storedLanguage(): CookLanguage {
  const v = localStorage.getItem(LANG_KEY) as CookLanguage | null;
  return v && COOK_LANGUAGES.includes(v) ? v : "hinglish";
}
export function storeLanguage(lang: CookLanguage) {
  localStorage.setItem(LANG_KEY, lang);
}

export interface Words {
  lang: CookLanguage;
  t: (word: CookWord, vars?: Record<string, string | number>) => string;
  list: (names: string[]) => string;
  meal: (meal: Meal | string) => string;
  dish: (d: Pick<CookDish, "name" | "name_hi">) => string;
  item: (i: Ingredient) => string;
  /** "Guruvaar, 17 Dec" */
  dayTitle: (date: IsoDate) => string;
  dayName: (date: IsoDate) => string;
  weekday: (d: Weekday) => string;
  monthName: (month: IsoDate) => string;
  dayShort: (date: IsoDate) => string;
}

// Some phones' browsers have no Nepali dates and would show English ones. Then these are used.
const NE_DAYS = ["आइतबार", "सोमबार", "मंगलबार", "बुधबार", "बिहिबार", "शुक्रबार", "शनिबार"];
const NE_MONTHS = ["जनवरी", "फेब्रुअरी", "मार्च", "अप्रिल", "मे", "जुन", "जुलाई", "अगस्ट", "सेप्टेम्बर", "अक्टोबर", "नोभेम्बर", "डिसेम्बर"];
const hasLocale = (l: string) => {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(l).length > 0;
  } catch {
    return false;
  }
};

export function wordsFor(lang: CookLanguage): Words {
  const utc = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
  const intl = (opts: Intl.DateTimeFormatOptions, date: IsoDate) => new Intl.DateTimeFormat(LOCALES[lang], { ...opts, timeZone: "UTC" }).format(utc(date));
  if (lang === "ne" && !hasLocale(LOCALES.ne)) return nepaliWords(utc);
  const dayName = (date: IsoDate) => (lang === "hinglish" ? hindiDayName(date) : intl({ weekday: "long" }, date));
  return {
    lang,
    t: (word, vars) => say(lang, word, vars),
    list: (names) => listIn(lang, names),
    meal: (meal) => say(lang, meal === "breakfast" ? "meal_breakfast" : meal === "lunch" ? "meal_lunch" : "meal_dinner"),
    dish: (d) => (lang === "hi" || lang === "ne" || lang === "bho" ? d.name_hi || d.name : d.name),
    item: (i) => (lang === "en" ? i.name : (inScript(lang, i.names) ?? capital(spokenName(i)))),
    dayName,
    dayTitle: (date) => (lang === "hinglish" ? `${hindiDayName(date)}, ${utc(date).getUTCDate()} ${MONTHS[utc(date).getUTCMonth()]}` : intl({ weekday: "long", day: "numeric", month: "short" }, date)),
    weekday: (d) => dayName(WEEKDAY_DATE[d]),
    monthName: (month) => (lang === "hinglish" ? MONTHS_LONG[utc(month).getUTCMonth()]! : intl({ month: "long" }, month)),
    dayShort: (date) => (lang === "hinglish" ? `${hindiDayName(date).slice(0, 3)} ${utc(date).getUTCDate()}` : intl({ weekday: "short", day: "numeric" }, date)),
  };
}

function nepaliWords(utc: (d: IsoDate) => Date): Words {
  const lang: CookLanguage = "ne";
  const dayName = (date: IsoDate) => NE_DAYS[utc(date).getUTCDay()]!;
  const day = (date: IsoDate) => utc(date).getUTCDate();
  const month = (date: IsoDate) => NE_MONTHS[utc(date).getUTCMonth()]!;
  return {
    lang,
    t: (word, vars) => say(lang, word, vars),
    list: (names) => listIn(lang, names),
    meal: (meal) => say(lang, meal === "breakfast" ? "meal_breakfast" : meal === "lunch" ? "meal_lunch" : "meal_dinner"),
    dish: (d) => d.name_hi || d.name,
    item: (i) => inScript(lang, i.names) ?? capital(spokenName(i)),
    dayName,
    dayTitle: (date) => `${dayName(date)}, ${day(date)} ${month(date)}`,
    weekday: (d) => dayName(WEEKDAY_DATE[d]),
    monthName: month,
    dayShort: (date) => `${dayName(date).replace(/बार$/, "")} ${day(date)}`,
  };
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

const Ctx = createContext<(Words & { setLang: (l: CookLanguage) => void }) | null>(null);

/** `server` is her saved language once she is signed in; before that the phone remembers her choice. */
export function WordsProvider({ server, onChange, children }: { server?: CookLanguage; onChange?: (l: CookLanguage) => void; children: ReactNode }) {
  const [local, setLocal] = useState<CookLanguage>(storedLanguage);
  const lang = server ?? local;
  const setLang = useCallback(
    (l: CookLanguage) => {
      storeLanguage(l);
      setLocal(l);
      onChange?.(l);
    },
    [onChange],
  );
  const value = useMemo(() => ({ ...wordsFor(lang), setLang }), [lang, setLang]);
  return (
    <Ctx.Provider value={value}>
      <div lang={LOCALES[lang].slice(0, 2)} className="cook">
        {children}
      </div>
    </Ctx.Provider>
  );
}

export function useWords() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWords outside WordsProvider");
  return v;
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Reads text out in her language, if this phone can. */
export function speak(lang: CookLanguage, text: string) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LOCALES[lang];
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
}
export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;
