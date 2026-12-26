// Sorted's own engine for a cook's words. No AI service and no cost: it splits a note into its
// parts, reads each part, and says honestly which part it could not read.
//
//   "Paneer nahi hai, aloo hai, gas bhi khatam, kal nahi aaungi"
//     -> paneer out · aloo there · "gas bhi khatam" for the family · leave tomorrow
//
// How it works:
//   1. Hindi letters are written in Roman, and every word is folded so spelling doesn't matter.
//   2. Each word gets a role: an item, "not", "finished", "little", "need", a day, a question word…
//   3. The note is cut into clauses, so "aloo hai par paneer nahi" is two facts, not one.
//   4. Each clause becomes one part. A word nobody knows is never dropped: it makes the clause
//      "unclear" (asked about) or "tell" (the family hears it in the cook's own words).
// It knows nothing about homes or dates; the conversation decides what to do with the parts.

import { normalizeName, type NamedItem } from "../catalog/names.ts";

export type ItemStatus = "out" | "low" | "some" | "have" | "plenty" | "bought" | "spoiled" | "used_extra" | "bare";
/** Which day a leave is about: days from today, a weekday (0 = Sunday), or a date of the month. */
/** One day, or every day of "Monday se Wednesday tak". */
export type OneDay = { add: number } | { weekday: number } | { date: number };
export type DayRef = OneDay | { from: OneDay; to: OneDay };
/** What an unnamed thing could be: "hari wali cheez", "masala", "dal", or an unknown name (null). */
export type ThingHint = "green" | "white" | "red" | "yellow" | "black" | "round" | "leaf" | "powder" | "masala" | "chilli" | "dal" | "kaddu" | "nenua" | "veg" | "all" | null;

export type Part =
  | { k: "item"; item_id: string; status: ItemStatus; amount: number | null; words: string }
  | { k: "thing"; hint: ThingHint; status: "out" | "low"; words: string; unknown?: boolean } // unknown: a name nobody knows, maybe misheard
  | { k: "all_there" }
  | { k: "yes" }
  | { k: "no" }
  | { k: "wait" } // "ruko, dekh ke batati hoon"
  | { k: "cooked"; meal: "breakfast" | "lunch" | "dinner" | null }
  | { k: "started" }
  | { k: "not_yet"; words: string } // "10 min mein ho jayega"
  | { k: "leave"; days: DayRef[]; span: number | null; words: string }
  | { k: "coming"; words: string } // "aaj aaungi": in a voice note, easily a misheard "aaj nahi aaungi"
  | { k: "menu"; words?: string } // "aaj kya banau"; words: only when it was a question, not a hello
  | { k: "amounts"; words: string } // "kitne log hai", "paneer kitna dalna hai": today's menu answers it
  | { k: "prefers"; how: "voice" | "text"; words: string } // "padhna nahi aata", "bol ke batao" / "likh ke bhejo"
  | { k: "explain" } // "kaise banate hai"
  | { k: "makes"; day: number | null; dish: string[]; words: string } // "today I will make rajma": checked against the plan
  | { k: "chat" } // "itni garmi hai", "tension mat lo": friendly talk, nothing for the bot or the family to do
  | { k: "question"; words: string }
  | { k: "tell"; words: string; sure: boolean }; // sure: about something it knows (gas, guests), not just unknown words

// ---------- 1. Letters ----------

const CONS: Record<string, string> = { क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h", ळ: "l" };
const VOWEL: Record<string, string> = { अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e" };
const MATRA: Record<string, string> = { "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };

/** One Hindi word in Roman letters, the way people type it: "पनीर" -> "paneer", "खत्म" -> "khatm". */
export function romanWord(word: string): string {
  if (!/[\u0900-\u097f]/.test(word)) return word;
  const out: { s: string; v: boolean; schwa?: boolean }[] = [];
  const cs = [...word.normalize("NFD")];
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]!;
    if (CONS[c]) {
      let r = CONS[c]!;
      if (cs[i + 1] === "\u093c") {
        r = c === "ड" ? "r" : c === "ढ" ? "rh" : c === "ज" ? "z" : r;
        i++;
      }
      out.push({ s: r, v: false });
      const n = cs[i + 1];
      if (n === "\u094d") i++;
      else if (n && MATRA[n]) {
        out.push({ s: MATRA[n]!, v: true });
        i++;
      } else out.push({ s: "a", v: true, schwa: true });
    } else if (VOWEL[c]) out.push({ s: VOWEL[c]!, v: true });
    else if (c === "ं" || c === "ँ") out.push({ s: "n", v: false });
    else if (c >= "०" && c <= "९") out.push({ s: String(c.charCodeAt(0) - 0x966), v: false });
    else if (!/[\u0900-\u097f]/.test(c)) out.push({ s: c, v: false });
  }
  // The unspoken "a": at the end of a word, and between "vowel consonant _ consonant vowel".
  if (out.length > 2 && out.at(-1)!.schwa) out.pop();
  for (let i = out.length - 3; i >= 2; i--) if (out[i]!.schwa && !out[i - 1]!.v && out[i - 2]!.v && !out[i + 1]!.v && out[i + 2]!.v) out.splice(i, 1);
  return out.map((x) => x.s).join("");
}

const foldCache = new Map<string, string>();
/** A word's sound, whatever the script and spelling: "Tamaatar", "tamatar" and "टमाटर" are one. */
function fold(word: string): string {
  let f = foldCache.get(word);
  if (f === undefined) {
    f = normalizeName(romanWord(word)).replace(/ /g, "");
    if (foldCache.size < 20_000) foldCache.set(word, f);
  }
  return f;
}
const skeleton = (f: string) => f[0]! + f.slice(1).replace(/[aeiouy]/g, "");

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return row[b.length]!;
}

// ---------- 2. Words and their roles ----------

type Tag =
  | "ITEM" | "GROUP" | "NEG" | "BE" | "WAS" | "OUT" | "LOW" | "NEED" | "GOT" | "FOUND" | "SEE" | "SOME" | "PLENTY" | "BAD" | "EXTRA" | "ITNA" | "ONLY" | "HI" | "NUM" | "UNIT" | "SOON"
  | "AND" | "BUT" | "TO" | "BHI" | "SAB" | "KUCH" | "EXCEPT" | "WALA" | "DESC" | "CHEEZ" | "WOH" | "FOR"
  | "YES" | "NO" | "WAIT" | "HELLO" | "THANKS" | "HERE" | "SORRY"
  | "KHANA" | "MEAL" | "DONE" | "BANA" | "MAKING" | "MAKE" | "START" | "FUTURE" | "BURNT" | "INSTEAD" | "PUT"
  | "LEAVE" | "COME" | "CANT" | "GO" | "DAY" | "WEEKDAY" | "DATE" | "DAYS" | "TIME" | "SE" | "ILL" | "YOUR"
  | "KYA" | "QW" | "HOWMANY" | "HOW" | "YA" | "PEOPLE" | "SPICE" | "MENU" | "VIDEO" | "KNOW" | "DISH"
  | "THING" | "KAAM" | "FILL" | "X";

// Spelled the ordinary way; the folding takes care of the rest. Words in several scripts need no second entry.
const WORDS: Partial<Record<Tag, string>> = {
  NEG: "mat illa ille nahi nahin nhi nhin nai nei ni nehi not no dont don't isnt isn't didnt didn't doesnt doesn't hasnt hasn't havent haven't wasnt wasn't without naikhe naikhey naike chaina chhaina nako nahiye",
  BE: "hai h he hain hay hae is are there der have having has had rakha rakhi rakhe pada padi pade ahe aahe aahet ba baa achha achhi achhe",
  WAS: "tha thi thhe was were",
  OUT: "khatam khatm khtm khtam khattam katam khatum finish finished finis over khali empty missing sampala sampali sampale sanpala sanpali sanpale sampla sampli sample samplay sesh shesh sakiyo sakyo oraa oraail oraagail orail khallas gone out",
  LOW: "kam thoda thodi thode thora thori thore less low little few small chhota chota zara jara",
  NEED: "chahiye chaiye chahie chahiya chaahiye chiye mangwa mangva mangwao mangwana mangwani mangwado mangwalo mangwaa mangava mangavao mangvao mangao manga mangana mangaana laane need needed want wants wanted buy purchase bring order lana laana lani lao laao laiye lete leke",
  GOT: "aaya aayi aaye ayi aya aye laya layi laye laaya laayi laaye came come bought kharida kharidi mangaya mangayi",
  FOUND: "mila mili mile mil milgaya milgayi found milta milti hata hatao hatado hataiye cancel",
  SEE: "dikh dikha dikhi dikhta dikhai",
  SOME: "bacha bachi bache bachaa left aadha adha aadhi half",
  PLENTY: "bahut bohot bhut kaafi kafi full bhara bhari plenty enough",
  BAD: "kharab sad sada sadi sade sadgaya expire expired rotten spoiled spoilt",
  EXTRA: "zyada jyada zada",
  ITNA: "itna itni itne utna utni",
  ONLY: "sirf bas only just keval",
  HI: "hi",
  UNIT: "kilo kg kilogram litre liter ltr packet pack pkt dozen darjan gram bunch gaddi piece pcs pc dabba dabbe dibba bottle",
  SOON: "hone",
  AND: "aur or and tatha aru ani",
  BUT: "lekin magar but par pr isliye kyunki kyonki because",
  TO: "to toh",
  BHI: "bhi also too v",
  SAB: "sab saab sabhi sabkuch all everything sb saara sara saari poora",
  KUCH: "kuch kuchh koi something something's somethings nothing anything",
  EXCEPT: "alawa alava chhod chhodke chhodkar except siva",
  WALA: "wala wali wale vala vali",
  CHEEZ: "cheez chiz cheej cheezein cheeze thing things saman saaman samaan",
  WOH: "woh wo vo voh yeh ye jo that this us iske uske isme usme inka",
  FOR: "liye lie",
  YES: "haan han haa ha hn haanji hanji jee yes yess y ok okay okk okey k theek thik thk sahi bilkul haaan sure right correct",
  WAIT: "ruko rukiye ruk wait minute mint second dekhti dekhta dekhte dekhkar dekha pata malum maloom check",
  HELLO: "hi hii hello hey namaste namaskar pranam ram raam morning good suprabhat salaam salam radhe",
  THANKS: "happy diwali holi eid navratri rakhi mubarak thanks thank shukriya dhanyavaad dhanyawad",
  HERE: "pahunch pahunchi pahuncha pahonch pohoch reached",
  SORRY: "sorry maaf",
  KHANA: "khana khaana food khane",
  DONE: "done ready taiyar taiyaar tayyar cooked",
  BANA: "bana bani bane ban bna banaya banayi banaye pak paka paki pake pakaya pakayi bandiya bangaya made",
  MAKE: "banau banaun banana banani banane banao banega banegi banenge banta banti bante banate banati banata banaye banaungi banaunga banaoon make cook making",
  START: "shuru shuroo start started chalu",
  BURNT: "jal jala jali jalgaya burnt",
  INSTEAD: "jagah badle instead",
  PUT: "dalna dalni daalna daalni dalu daalu dalun dalo daalo daal dalta",
  LEAVE: "chhutti chutti chhuti chuti chhutiya chuttiya leave holiday off",
  COME: "yenar yenaar aaungi aaunga aungi aunga aaugi aauga aaoongi aaoonga aaoongee aaungee ayegi ayega aayegi aayega aayenge aana aane aau aaun aati aate coming",
  CANT: "sakti sakta sakte paungi paunga paayegi payega paaungi paaunga paoongi paoonga payenge paoge can't cant won't wont",
  GO: "nikal nikli ja jaa jaana jana jaungi jaunga gaon gaav village chali chala",
  TIME: "subah shaam sham dopahar raat morning evening late jaldi baje time ghanta ghante der",
  SE: "se tak",
  ILL: "bimar beemar bimaar bukhar tabiyat tabiyet ill sick fever hospital doctor dard",
  YOUR: "aapki aapka aapke apki",
  KYA: "kya kia what",
  QW: "kahan kaha kidhar kab where when kaun kaunsa kaunsi kiska kisko kyun kyon why who which",
  HOWMANY: "kitna kitni kitne kitno",
  HOW: "kaise kaisey kese how recipe",
  YA: "ya",
  PEOPLE: "log logo logon jan people",
  SPICE: "teekha tikha teekhi spicy mirchi_level",
  MENU: "menu",
  VIDEO: "video",
  DISH: "dish",
  THING:
    "gas गैस मिक्सर cylinder silinder pani paani light bijli mixer mixi grinder fridge freezer cooker gasstove chulha oven microwave fan sabun soap vim surf detergent foil tissue bartan bartano jhadu jhaadu pocha kachra kachre dustbin thaili garbage key chabi chaabi lock tala darwaza darwaja gate paisa paise rupaye rupay rs advance salary pagar tankha tankhwah guest guests mehmaan mehman call phone number link mandir bhabhi haath chot behen bhai didi_sister bachcha baccha beti beta",
  FILL:
    "ji didi bhaiya bhaiyya bhai_ji madam sir maam mam mem ma'am sahab saab memsahab aunty uncle akka anna please pls plz ka ki ke ko mein me main mai mujhe mera meri mere hum humko ne na naa abhi ab ek_dum to_ hu hoon hun ho hua hui hue huye raha rahi rahe gaya gayi gaye gya gyi gail geche hoye hogaya hogayi hogya jayega jaega diya di dijiye dijiyega do_ de dena dedo lo le lijiye lena liya li kar karke karo karna ghar par_ per fridge_in the a an it i we in of on my kitchen rasoi are arre arey hmm achha_ accha acha phir fir waise wese dekho dekh dekhiye dekhlo lijiyega kal_ bol bola boli rahi_ ki_ kahin bilkul_ poori ekdum bhai aap ap log_ maine humne aapne unhone usne aapko unko lijiyega dijiyega kijiyega bilkul will shall would give also_ upar neeche andar wahan yahan pe pr_ din_ aana_ hota hoti baaki baki bakaya dono teeno charo batao bataiye bata chal chalega se_ kha hogi hoga hogaa wapas dobara aaj_ jaisa itne_ padega padegi rakh batati batate bataungi lungi lunga milega milegi lagega lagegi गई गए गयी हुई गया jayega jayegi",
  KAAM: "",
};

// Before folding: words that would fold into another word ("kaam", work, sounds like "kam", little).
const RAW: Record<string, Tag> = { but: "BUT", kami: "LOW",  kaam: "KAAM", काम: "KAAM", "👍": "YES", "👌": "YES", "✅": "YES", "🙏": "THANKS", h: "BE", n: "NEG", na: "FILL", ना: "FILL", khali: "OUT", khaali: "OUT", खाली: "OUT", pata: "WAIT", पता: "WAIT", good: "HELLO", band: "THING", बंद: "THING", min: "WAIT", mins: "WAIT", par: "BUT", v: "BHI", koi: "KUCH", am: "FILL", pakka: "FILL", पक्का: "FILL", bazaar: "FILL", bazar: "FILL", बाजार: "FILL", बाज़ार: "FILL", know: "WAIT", now: "FILL", more: "FILL", where: "QW", the: "WAS", थे: "WAS", aye: "GOT", shayad: "FILL", शायद: "FILL", jao: "GO", jaao: "GO", जाओ: "GO", khate: "FILL", khata: "FILL", khati: "FILL", खाते: "FILL", arre: "FILL", अरे: "FILL", bachche: "PEOPLE", bacche: "PEOPLE", bachcha: "PEOPLE", baccha: "PEOPLE", बच्चे: "PEOPLE", बच्चा: "PEOPLE", में: "FILL", bahar: "FILL", बाहर: "FILL", barish: "FILL", baarish: "FILL", बारिश: "FILL", kitchen: "FILL", किचन: "FILL", usme: "WOH", usmein: "WOH", isme: "WOH", ismein: "WOH", उसमें: "WOH", इसमें: "WOH", पैकेट: "UNIT", चीज: "CHEEZ", चीज़: "CHEEZ" };

const NUMBER: Record<string, number> = { ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, bees: 20, pandrah: 15 };
const WEEKDAYS: Record<string, number> = { ravivaar: 0, ravivar: 0, itvaar: 0, itwar: 0, sunday: 0, somvaar: 1, somwar: 1, monday: 1, mangalvaar: 2, mangalwar: 2, mangal: 2, tuesday: 2, budhvaar: 3, budhwar: 3, budh: 3, wednesday: 3, guruvaar: 4, guruwar: 4, veervaar: 4, brihaspativaar: 4, thursday: 4, shukravaar: 5, shukrawar: 5, shukra: 5, friday: 5, shanivaar: 6, shaniwar: 6, shanichar: 6, saturday: 6 };
const DAYS: Record<string, number> = { aaj: 0, today: 0, kal: 1, tomorrow: 1, udya: 1, udyaa: 1, parso: 2, parson: 2, parsoon: 2, narso: 3 };
const MEALS: Record<string, "breakfast" | "lunch" | "dinner"> = { nashta: "breakfast", naashta: "breakfast", breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };
const COLOUR: Record<string, ThingHint> = { hari: "green", hara: "green", hare: "green", green: "green", safed: "white", safaid: "white", white: "white", lal: "red", laal: "red", red: "red", peela: "yellow", peeli: "yellow", yellow: "yellow", kala: "black", kali: "black", kaali: "black", black: "black", gol: "round", round: "round", patta: "leaf", patti: "leaf", patte: "leaf", powder: "powder" };
const GROUPS: Record<string, ThingHint> = { sabzi: "veg", sabji: "veg", subzi: "veg", subji: "veg", sabziyan: "veg", vegetable: "veg", vegetables: "veg", masala: "masala", masale: "masala", mirch: "chilli", mirchi: "chilli", mirchee: "chilli", chilli: "chilli", chili: "chilli", dal: "dal", kaddu: "kaddu", nenua: "nenua", rashan: "all", ration: "all", grocery: "all" };

/** Names cooks from other states use, on top of the catalog's. */
const MORE_NAMES: Record<string, string> = { coriander: "coriander_leaves", mosaru: "curd", perugu: "curd", dim: "egg", lau: "bottle_gourd", kohda: "pumpkin", konhda: "pumpkin", peyaj: "onion", peyanj: "onion", piyaj: "onion", begun: "brinjal", kopi: "cauliflower", "karua tel": "mustard_oil", "kadwa tel": "mustard_oil", tarkari: "", nun: "salt", noon: "salt", chamal: "rice", bhat: "", posto: "poppy_seeds", lanka: "green_chilli", "dhaniya patta": "coriander_leaves", "dhaniya patti": "coriander_leaves", "chai patti": "tea", "shimla mirchi": "capsicum" };

/** Item names that are everyday Hindi or English words in a sentence: "10 min", "banana hai", "alu nei", "cheez", "then". */
const NOT_ITEMS = new Set(["tak", "taak", "meen", "min", "nei", "चीज़", "then", "mor", "puli", "paal", "peru", "loni", "masa", "mula", "mitha", "miri", "tup", "ellu", "aval", "madh", "flower", "banana", "mirchi", "मिरची", "kaddu", "kaddoo", "कद्दू", "orange"].map(fold));

/** Everyday words that only happen to sound like food: "milenge" is not mooli, "khabar" is not khopra. */
const NEVER_FOOD = new Set(["milenge", "milega", "milegi", "milungi", "milunga", "ladka", "ladki", "malik", "malkin", "sahib", "suraj", "battery", "khabar", "padhna", "khelna", "lamba", "patla"].map(fold));

const LEXICON = new Map<string, { tag: Tag; n?: number; hint?: ThingHint; meal?: "breakfast" | "lunch" | "dinner" }>();
const add = (w: string, v: { tag: Tag; n?: number; hint?: ThingHint; meal?: "breakfast" | "lunch" | "dinner" }) => {
  const f = fold(w);
  if (f && !LEXICON.has(f)) LEXICON.set(f, v);
};
for (const [w, n] of Object.entries(DAYS)) add(w, { tag: "DAY", n });
for (const [w, n] of Object.entries(WEEKDAYS)) add(w, { tag: "WEEKDAY", n });
for (const [w, meal] of Object.entries(MEALS)) add(w, { tag: "MEAL", meal });
for (const [w, n] of Object.entries(NUMBER)) add(w, { tag: "NUM", n });
for (const [w, hint] of Object.entries(GROUPS)) add(w, { tag: "GROUP", hint });
for (const [w, hint] of Object.entries(COLOUR)) add(w, { tag: "DESC", hint });
for (const [tag, list] of Object.entries(WORDS)) for (const w of list.split(" ").filter((x) => x && !x.includes("_"))) add(w, { tag: tag as Tag });
for (const w of ["tarikh", "taarikh", "date"]) add(w, { tag: "DATE" });
for (const w of ["din", "days", "day"]) add(w, { tag: "DAYS" });
const KNOWS = new Set(["aata", "aati", "aate", "ata", "ati"].map(fold));

interface Tok { raw: string; f: string; tag: Tag; n?: number; hint?: ThingHint; meal?: "breakfast" | "lunch" | "dinner"; item?: string; guessed?: boolean; q?: boolean; stop?: boolean }

interface NameList { exact: Map<string, string>; long: { key: string[]; item: string }[]; single: { f: string; sk: string; item: string }[] }
const nameLists = new WeakMap<NamedItem[], NameList>();
function nameList(items: NamedItem[]): NameList {
  const had = nameLists.get(items);
  if (had) return had;
  const exact = new Map<string, string>();
  const long: NameList["long"] = [];
  const known = new Set(items.map((i) => i.id));
  const put = (name: string, item: string) => {
    const key = name.split(/[\s-]+/).map(fold).filter(Boolean);
    if (!key.length) return;
    if (key.length > 1) long.push({ key, item });
    else if (!NOT_ITEMS.has(key[0]!) && !exact.has(key[0]!)) exact.set(key[0]!, item);
  };
  // What an item is really called comes before a name cut short: "moong dal" is the yellow one, not "Moong dal (green, split)".
  const short = (it: NamedItem) => [it.name.replace(/\s*\([^)]*\)/g, ""), ...(it.name.match(/\(([^)]+)\)/)?.slice(1) ?? [])];
  const full = (it: NamedItem) => [it.id.replace(/_/g, " "), ...it.names, ...(it.name.includes("(") ? [] : [it.name])];
  for (const namesOf of [full, short])
    for (const it of items)
      for (const n of namesOf(it)) {
        put(n, it.id);
        if (/^[a-z]{3,}$/i.test(n)) for (const p of [`${n}s`, `${n}es`]) put(p, it.id);
      }
  for (const [n, id] of Object.entries(MORE_NAMES)) if (known.has(id)) put(n, id);
  long.sort((a, b) => b.key.length - a.key.length);
  const single = [...exact].filter(([f]) => f.length >= 4).map(([f, item]) => ({ f, sk: skeleton(f), item }));
  const made = { exact, long, single };
  nameLists.set(items, made);
  return made;
}

/** The item a misspelt word sounds like: "timatar", "tmtr", "panner". Only when one item clearly fits. */
function soundsLike(f: string, names: NameList): string | null {
  if (f.length < 3 || /\d/.test(f)) return null;
  const sk = skeleton(f);
  let best: { item: string; d: number } | null = null;
  let tie = false;
  for (const n of names.single) {
    if (n.f[0] !== f[0]) continue;
    const d = sk.length >= 3 && sk === n.sk ? 0.5 : f.length >= 5 && Math.abs(n.f.length - f.length) <= 2 ? distance(f, n.f) : 9;
    const limit = f.length >= 8 ? 2 : 1;
    if (d > limit) continue;
    if (!best || d < best.d) { best = { item: n.item, d }; tie = false; }
    else if (d === best.d && n.item !== best.item) tie = true;
  }
  return best && !tie ? best.item : null;
}

function tokens(text: string, names: NameList, homeWords: Set<string>): Tok[] {
  const out: Tok[] = [];
  // Skin tones and joiners on an emoji mean nothing here.
  const tidy = text.normalize("NFC").toLowerCase().replace(/[\u{1f3fb}-\u{1f3ff}\ufe0f\u200d]/gu, "").replace(/([👍👌✅🙏])/gu, " $1 ").replace(/’/g, "'").replace(/(?![👍👌✅🙏])\p{Extended_Pictographic}/gu, (e) => (/\d/.test(e) ? e : " "));
  for (const m of tidy.matchAll(/([^\s.,!?;:।॥"“”()\n/]+)|([.,!?;:।॥\n]+)/gu)) {
    if (m[2]) {
      const last = out.at(-1);
      if (last) {
        last.stop = true;
        if (m[2].includes("?")) last.q = true;
      }
      continue;
    }
    for (const raw of m[1]!.split(/-+/).filter(Boolean)) out.push({ raw, f: fold(raw), tag: "X" });
  }
  // Longest item names first: "hari mirch" before "mirch".
  for (const { key, item } of names.long)
    for (let i = 0; i + key.length <= out.length; i++)
      if (key.every((k, j) => out[i + j]!.f === k && !out[i + j]!.item && (j === key.length - 1 || !out[i + j]!.stop))) {
        const t = out.slice(i, i + key.length);
        out.splice(i, key.length, { raw: t.map((x) => x.raw).join(" "), f: key.join(" "), tag: "ITEM", item, stop: t.at(-1)!.stop, q: t.at(-1)!.q });
      }
  for (let i = 0; i < out.length; i++) {
    const t = out[i]!;
    if (t.item) continue;
    const next = out[i + 1];
    const prev = out[i - 1];
    if (homeWords.has(t.f) || homeWords.has(t.raw)) { t.tag = "FILL"; continue; }
    // English "the" is also Hindi "the" (were): "in the fridge", "that the order", "the chicken".
    if (t.raw === "the" && (!prev || prev.stop || /^(in|on|at|from|of|that|is|and|but|for|all)$/.test(prev.raw))) { t.tag = "FILL"; continue; }
    if (/^(fridge|freezer)$/.test(t.raw) && (prev?.raw === "in" || (prev?.raw === "the" && out[i - 2]?.raw === "in"))) { t.tag = "FILL"; continue; }
    // "fridge mein": where, not a broken fridge. "aa gaya" is arriving; "le aana" is asking for it.
    if (/^(mein|me|main|में)$/.test(next?.raw ?? "") && /^(fridge|freezer|फ्रिज)$/.test(t.raw)) { t.tag = "FILL"; continue; }
    if (/^(aa|आ)$/.test(t.raw) && /^(ga?y|गय|गई|गए)/.test(next?.raw ?? "")) { t.tag = out.slice(0, i).some((x) => (x.item || x.tag === "SAB" || x.tag === "CHEEZ") && !x.stop) ? "GOT" : "HERE"; continue; }
    if (/^(le|lete|leke|ले|लेते)$/.test(t.raw) && /^(aa|आ)/.test(next?.raw ?? "")) { t.tag = "NEED"; next!.tag = "FILL"; i++; continue; }
    if (/^(likh|लिख)$/.test(t.raw) && next && out.slice(0, i).some((x) => x.item)) { t.tag = "NEED"; next.tag = "FILL"; i++; continue; }
    // "Paneer bhej do" asks for it; "haan bhej do" is a yes to what was read back.
    if (/^(bhej|bhejo|bhejiye|भेज)$/.test(t.raw)) { t.tag = out.some((x) => x.item) ? "NEED" : "YES"; continue; }
    const item = names.exact.get(t.f);
    // "mujhe nahi aata banana": knowing how, not flour.
    if (KNOWS.has(t.f) && prev?.tag === "NEG" && out.some((x) => /^(mujhe|mujko|dish|yeh|ye|banana|banane|मुझे|यह|ये)$/.test(x.raw))) { t.tag = "KNOW"; continue; }
    if (RAW[t.raw]) { t.tag = RAW[t.raw]!; if (t.raw !== "par" || !(prev && /^(ghar|time|gate|yahan|wahan)$/.test(prev.raw))) continue; t.tag = "FILL"; continue; }
    // "banana khatam" is the fruit; "kya banana hai" is cooking.
    if (t.raw === "banana" && next && ["over", "finish", "finished", "khatam", "nahi", "not", "less", "low"].includes(next.raw)) { t.tag = "ITEM"; t.item = "banana"; continue; }
    if (item) { t.tag = "ITEM"; t.item = item; continue; }
    if (/^\d+$/.test(t.f)) { t.tag = "NUM"; t.n = Number(t.f); continue; }
    if (/^\d+(ko|th|st|nd|rd)$/.test(t.f)) { t.tag = "DATE"; t.n = Number.parseInt(t.f, 10); continue; }
    if (/^\d+(kg|g|gm|ltr|l|pcs|pkt)$/.test(t.f)) { t.tag = "UNIT"; continue; }
    const known = LEXICON.get(t.f);
    if (known) {
      Object.assign(t, known);
      // "mangwa do", "bata do": the "do" of asking, not two.
      if (t.raw === "do" || t.raw === "दो") if (prev && (prev.tag === "NEED" || /^(bata|kar|bhej|de|rakh|manga|hata|khol)$/.test(fold(prev.raw)))) t.tag = "FILL";
      continue;
    }
    const like = NEVER_FOOD.has(t.f) ? null : soundsLike(t.f, names);
    if (like) { t.tag = "ITEM"; t.item = like; t.guessed = true; }
  }
  return out;
}

// ---------- Small talk ----------

/**
 * Cooks talk the way people do: "arre didi kya bataun, bus late mili… aur haan, paneer nahi hai". These phrases are
 * taken out first, because their words ("nahi", "kam", "kya") would otherwise be read as stock or a question.
 * One line a phrase; a|b is either word, ? after a word means it may be missing.
 */
const CHAT_PHRASES = `
tension|chinta|fikar mat|nahi lo|lijiye|karo|kijiye|kariye|karna|lena
don't|dont worry
koi baat nahi
kya bataun|batau|bataoon|kahun|kahoon
suno|suniye|sunie|suniyega na?
aap|sab sab? log? kaise|kaisi|kaisa ho|hain|hai aap?
kaise|kaisi|kaisa ho|hain|hai aap|sab|didi|bhaiya
how are you
main|mein bhi? theek|thik|badhiya hoon|hun|hu
ghar pe|par|mein? sab theek|thik|badhiya hai?
happy new year
mera? mann|man nahi lag raha|rha
chai pi li|liya|rahi|raha maine? hai|hoon?
maine|aapne|humne|unhone kal|pehle|subah? bhi? hi? bola|kaha|bataya tha na? didi|bhaiya? ki?
bhaiya|didi|madam|sir ne bola|kaha|bataya tha ki?
kal hi|bhi maine bola|kaha|bataya tha bhaiya|didi|aapko? ko?
main? bol|keh|kah|bata rahi|raha thi|tha|hoon na? ki?
aap? befikar|befikr raho|rahiye|rahein
galat dekha|bola|suna|likha tha|thi
abhi kahan
thank|thanks you? so? much?
shukriya|dhanyavaad
arre|are? suniye|sunie|suno|sunna na?
haan? haan? didi|bhaiya? boliye|bolo|bataiye
woh? main? dekh rahi|raha thi|tha
chalo|chaliye
koi dikkat|दिक्कत|problem|pareshani nahi|nahin|nhi hai|he|h?
arre? haan? yaad aaya|aya|aayi
sab ho|kar jayega|jaega|dungi|dunga|lungi|lunga
beta|beti|bachche|bacche kaisa|kaisi|kaise hai|hain aapka|aapki|aapke?
kal? raat? ko? neend nahi|nahin|nhi aayi|ayi|aai
main|hum bana|kar dungi|dunga|doongi|doonga|denge|lungi|lunga
dekh|sun liya|lijiyega|lijiye maine?
`.trim().split("\n").map((l) => l.split(" ").map((w) => ({ maybe: w.endsWith("?"), any: new Set(w.replace(/\?$/, "").split("|").map(fold)) })));

/** Takes small talk out of the words. What stood on either side of it was said separately. */
function withoutChat(all: Tok[]): { rest: Tok[]; chatted: boolean } {
  let rest: Tok[] = [];
  let chatted = false;
  for (let i = 0; i < all.length; ) {
    let best = 0;
    for (const p of CHAT_PHRASES) {
      let j = i;
      let ok = true;
      for (const w of p) {
        // Not across a full stop or comma: "maine dekha. Paneer nahi hai".
        if (all[j] && !(j > i && all[j - 1]!.stop) && w.any.has(all[j]!.f)) j++;
        else if (!w.maybe) { ok = false; break; }
      }
      if (ok) best = Math.max(best, j - i);
    }
    if (!best) { rest.push(all[i++]!); continue; }
    chatted = true;
    const last = rest.at(-1);
    if (last) rest = [...rest.slice(0, -1), { ...last, stop: true }];
    i += best;
  }
  return { rest, chatted };
}

/** Weather, the bus, prices, being tired: a clause about these is talk, unless it says more. */
const CHAT_TOPIC = /^(garmi|thand|thandi|thandd|baarish|barish|baarisha|dhoop|mausam|bus|bas_|auto|rickshaw|traffic|metro|mehn?g[aei]+|neend|thak|thaki|thake|weather|expensive)$/;
const FAMILY = /^(behen|behan|bahan|bhai|beti|beta|bete|pati|saas|sasur|nanad|bachche|bacche|mummy|maa)$/;
function isChat(c: Tok[]): boolean {
  const w = c.map((t) => romanWord(t.raw));
  if (has(c, "ILL", "LEAVE", "THING") && !w.some((x) => FAMILY.test(x))) return false;
  if (has(c, "ILL", "LEAVE", "COME", "CANT")) return false;
  // Hindi letters write the bus and "only" the same: बस.
  // "Late ho jayega khana": news, whatever the reason.
  if (has(c, "TIME") && w.some((x) => /^(jaye?g[ai]+|jaeg[ai]+|hog[ai]+)$/.test(x))) return false;
  // "Garmi hai, AC chala do": asked for something.
  if (w.some((x) => /^(ac|chala|chalao|laga|lagao)$/.test(x))) return false;
  const topic = (w.some((x) => CHAT_TOPIC.test(x)) || (w.includes("bas") && w.some((x) => /^(late|let)$/.test(x)))) && !has(c, "NEG");
  const mine = w.some((x) => FAMILY.test(x)) && has(c, "WAS") && !has(c, "NEG");
  const busy = has(c, "KAAM") && has(c, "WAS") && !has(c, "NEG");
  if (!topic && !mine && !busy) return false;
  return !c.some((t) => t.tag === "ITEM") || w.some((x) => /^mehn?g/.test(x));
}

// ---------- 3. Clauses ----------

const PREDICATE = new Set<Tag>(["NEG", "BE", "WAS", "OUT", "LOW", "NEED", "GOT", "FOUND", "SOME", "PLENTY", "BAD", "SEE", "EXTRA"]);
const LEADS = new Set<Tag>(["NUM", "UNIT", "ONLY", "LOW", "WOH"]);
const isThing = (t: Tok) => t.tag === "ITEM" || t.tag === "GROUP" || t.tag === "CHEEZ" || t.tag === "THING";

function clauses(all: Tok[]): Tok[][] {
  const out: Tok[][] = [];
  let cur: Tok[] = [];
  const cut = () => { if (cur.length) out.push(cur); cur = []; };
  for (let i = 0; i < all.length; i++) {
    const t = all[i]!;
    const next = all[i + 1];
    const said = cur.some((x) => PREDICATE.has(x.tag) || x.tag === "BANA" || x.tag === "COME" || x.tag === "LEAVE" || x.tag === "THING" || x.tag === "DONE");
    if (t.tag === "AND" || t.tag === "BUT") {
      // "ek aur cheez": one more thing, not "and".
      if (cur.at(-1)?.tag === "NUM" && next?.tag === "CHEEZ") { cur.push({ ...t, tag: "FILL" }); continue; }
      cut();
      if (t.stop) continue;
      continue;
    }
    if (t.tag === "TO" && said && all.slice(i + 1, i + 5).some((x) => ["KYA", "QW", "HOW", "HOWMANY", "BANA"].includes(x.tag))) { cut(); continue; }
    if (t.tag === "ONLY" && said && next && !["NUM", "HI"].includes(next.tag) && cur.some((x) => x.tag === "SAB" || x.tag === "KUCH")) cut();
    // Speech comes without commas. "Kal nahi aa paungi | parso aa jaungi", "…late ho gayi | khana bana diya hai",
    // "tamatar nahi hai | kaise banaun", "bana diya sab | main nikal rahi hoon".
    const ahead = all.slice(i + 1, i + 6);
    if ((t.tag === "DAY" || t.tag === "WEEKDAY") && cur.some((x) => x.tag === "NEG") && cur.some((x) => x.tag === "COME" || x.tag === "CANT") && ahead.some((x) => ["COME", "CANT", "GO"].includes(x.tag) || x.raw === "aa" || x.raw === "आ")) cut();
    if (t.tag === "KHANA" && cur.length > 2 && (next?.tag === "BANA" || next?.tag === "DONE") && cur.some((x) => /^(gaya|gayi|gaye|tha|thi|hai|hoon)$/.test(romanWord(x.raw)))) cut();
    // "Paneer nahi hai | kya karu didi".
    if (t.tag === "KYA" && said && cur.some((x) => x.tag === "ITEM") && /^kar(u|oo)n?$/.test(romanWord(next?.raw ?? ""))) cut();
    // "Tamatar khatam hai | kya aap mangwa doge", "doodh khatam ho gaya | kab aayega", "paneer nahi hai | kya banau".
    // "Paneer nahi hai kya" has nothing after it, and stays a question.
    if ((t.tag === "KYA" || t.tag === "QW") && cur.some((x) => x.tag === "ITEM") && cur.some((x) => x.tag === "NEG" || x.tag === "OUT" || x.tag === "LOW") && ahead.some((x) => ASKS_FOR.test(romanWord(x.raw)))) cut();
    if (t.tag === "HOW" && said && cur.some((x) => x.tag === "ITEM") && next && WHAT_NOW.test(romanWord(next.raw))) cut();
    if (/^(main|mein|mai|main)$/.test(romanWord(t.raw)) && cur.some((x) => x.tag === "BANA") && ahead.some((x) => x.tag === "GO")) cut();
    if (isThing(t) && cur.some((x) => x.tag === "BANA") && cur.some((x) => x.tag === "SAB" || x.tag === "KHANA") && !cur.some(isThing) && !cur.some((x) => x.tag === "NEG")) cut();
    // "Have potato no onion".
    if (t.tag === "NEG" && next && isThing(next) && cur[0]?.tag === "BE" && cur.some(isThing)) cut();
    // "Everything is there | no coriander".
    if (t.tag === "NEG" && next && isThing(next) && !cur.some(isThing) && cur.some((x) => x.tag === "SAB") && !cur.some((x) => x.tag === "NEG")) cut();
    // A new thing after something was said about the last one: "aloo hai | paneer nahi hai".
    if (isThing(t) && said && cur.some((x) => (isThing(x) && x.tag !== "CHEEZ") || x.tag === "SAB") && !cur.some((x) => x.tag === "BANA" || x.tag === "INSTEAD" || x.tag === "EXCEPT")) {
      const carried: Tok[] = [];
      while (cur.length && LEADS.has(cur.at(-1)!.tag) && PREDICATE.has(cur.at(-2)?.tag ?? "X") && (cur.at(-1)!.tag !== "LOW")) carried.unshift(cur.pop()!);
      cut();
      cur = carried;
    }
    cur.push(t);
    if (t.stop) cut();
  }
  cut();
  // "Not coming Friday and Saturday": a last clause with only days belongs to the days off before it.
  const onlyDays = (c: Tok[]) => c.some((t) => t.tag === "DAY" || t.tag === "WEEKDAY") && c.every((t) => ["DAY", "WEEKDAY", "FILL"].includes(t.tag)) && !c.at(-1)!.q;
  const off = out.at(-2);
  if (off && onlyDays(out.at(-1)!) && off.some((t) => t.tag === "DAY" || t.tag === "WEEKDAY") && (off.some((t) => t.tag === "LEAVE") || (off.some((t) => t.tag === "COME" || t.tag === "CANT") && off.some((t) => t.tag === "NEG" || t.tag === "CANT")))) off.push(...out.pop()!);
  // "Kal aur parso nahi aaungi", "sharma, paneer khatam": a clause with only days joins the next one.
  for (let i = out.length - 2; i >= 0; i--) {
    const c = out[i]!;
    if (onlyDays(c)) out.splice(i, 2, [...c, ...out[i + 1]!]);
  }
  return out;
}

// ---------- 4. One clause at a time ----------

const has = (c: Tok[], ...tags: Tag[]) => c.some((t) => tags.includes(t.tag));
const wordsOf = (c: Tok[]) => c.map((t) => t.raw).join(" ");

/** What a clause says about its things: the last thing said wins ("laye the, woh khatam ho gaya"). */
function statusOf(c: Tok[]): ItemStatus {
  while (c.length > 1 && c.at(-1)!.tag === "FILL") c = c.slice(0, -1);
  // "Nahi, tamatar hai": the "nahi" is about what was said before.
  const first = c.findIndex((t) => t.tag !== "NEG" && t.tag !== "FILL");
  if (first > 0 && c.slice(0, first).some((t) => t.tag === "NEG") && c[first]!.tag === "ITEM" && c.at(-1)!.tag === "BE" && !c.slice(first).some((t) => t.tag === "NEG")) c = c.slice(first);
  // "Achha, tamatar khatam hai": how a sentence starts, not that there is some.
  while (c.length > 1 && /^(achha|acha|accha|achchha|अच्छा)$/.test(c[0]!.raw)) c = c.slice(1);
  let s: ItemStatus = "bare";
  const near = (i: number, tag: Tag, back: number, ahead: number) => c.some((t, j) => t.tag === tag && j >= i - back && j <= i + ahead);
  for (let i = 0; i < c.length; i++) {
    const t = c[i]!;
    const next = c.slice(i + 1, i + 3);
    switch (t.tag) {
      case "OUT":
        s = next[0]?.tag === "NEG" ? "have" : next.some((x) => x.tag === "SOON") ? "low" : "out";
        if (s === "have") i++;
        break;
      case "LOW":
        s = next[0]?.tag === "NEG" ? "have" : "low";
        if (next[0]?.tag === "NEG") i++;
        break;
      case "NEED":
        s = c[i - 1]?.tag === "NEG" || next[0]?.tag === "NEG" ? "plenty" : "out";
        if (next[0]?.tag === "NEG") i++;
        break;
      case "GOT":
      case "FOUND":
        s = c[i - 1]?.tag === "NEG" || next[0]?.tag === "NEG" ? "out" : t.tag === "GOT" ? "bought" : "have";
        break;
      case "SOME":
        s = c[i - 1]?.tag === "NEG" || next[0]?.tag === "NEG" ? "out" : has(c, "NUM", "ONLY", "HI") ? "low" : s === "low" ? "low" : "some";
        break;
      case "PLENTY":
        s = c[i - 1]?.tag === "NEG" || next[0]?.tag === "NEG" ? "low" : "plenty";
        break;
      case "BAD":
        s = "spoiled";
        break;
      case "EXTRA":
        // "Zyada nahi bacha": little is left.
        if (next[0]?.tag === "NEG") return "low";
        s = "used_extra";
        break;
      case "NEG":
        if (near(i, "ITNA", 3, 0) || next[0]?.tag === "PLENTY") s = "low";
        else if (next[0]?.tag === "NEED") break;
        else s = "out";
        break;
      case "BE":
        if (s === "bare" || s === "spoiled") {
          if (has(c, "NUM") && has(c, "ONLY", "HI")) s = "low";
          else if (s === "bare" && !["NEG", "OUT", "LOW"].includes(next[0]?.tag ?? "X")) s = c.length > i + 1 && c.slice(i + 1).some((x) => ["NEG", "OUT", "LOW"].includes(x.tag)) ? "bare" : "have";
        }
        break;
    }
  }
  return s;
}

const isGone = (s: ItemStatus): s is "out" | "low" | "spoiled" | "some" => s === "out" || s === "low" || s === "spoiled" || s === "some";

function daysOf(c: Tok[]): { days: DayRef[]; span: number | null } {
  const days: DayRef[] = [];
  let span: number | null = null;
  // "Monday se Wednesday tak", "25 se 28 tak": every day between.
  const till = c.findIndex((t) => /^(tak|तक)$/.test(t.raw));
  const from = c.findIndex((t) => /^(se|से)$/.test(t.raw));
  if (from > 0 && till > from + 1) {
    const day = (part: Tok[]): OneDay | null => {
      for (const t of [...part].reverse()) {
        if (t.tag === "DAY") return { add: t.n! };
        if (t.tag === "WEEKDAY") return { weekday: t.n! };
        if ((t.tag === "NUM" || t.tag === "DATE") && t.n && t.n <= 31) return { date: t.n };
      }
      return null;
    };
    const [a, b] = [day(c.slice(0, from)), day(c.slice(from + 1, till))];
    if (a && b) return { days: [{ from: a, to: b }], span: null };
  }
  c.forEach((t, i) => {
    if (t.tag === "DAY") days.push({ add: t.n! });
    else if (t.tag === "WEEKDAY") days.push({ weekday: t.n! });
    else if (t.tag === "DATE") {
      const n = t.n ?? (c[i - 1]?.tag === "NUM" ? c[i - 1]!.n : c[i + 1]?.tag === "NUM" ? c[i + 1]!.n : undefined);
      if (n && n <= 31) days.push({ date: n });
    } else if (t.tag === "DAYS" && c[i - 1]?.tag === "NUM") span = c[i - 1]!.n!;
  });
  return { days, span };
}

const spokenIn = (text: string) => text.toLowerCase().split(/[\s.,!?।]+/).filter(Boolean).map(romanWord).join(" ");
/** "Pahunch gayi", "ghar par hoon", "reached": the cook is at the home. Not "aaj ghar par hoon", which may be their own. */
export function saysHere(text: string): boolean {
  const t = spokenIn(text);
  if (/(^| )(nahi|naheen|nahin|nhi|not|abhi tak|aaj|apne|rah[aei]+|rh[ai])( |$)/.test(t)) return false;
  return /(^| )(ghar|home) (par|pe|p|mein|me|men|main) ?(hi )?(hoon|hun|hu|hain|hai|h)( |$)|(^| )(aa|pahu?n?ch|pohu?n?ch|pahonch) ?(gay[aei]+|gya|gyi|gai|chuk[aei]+)( |$)|(^| )(reached|i am here|im here|at home)( |$)/.test(t);
}
/** "Aa rahi hoon", "raaste mein hoon", "not reached yet", "abhi nahi": coming, not there yet. */
export function saysComing(text: string): boolean {
  const t = spokenIn(text);
  if (/(^| )(chhutti|chutti|leave|late|kal|parso)( |$)|nahi aa rah/.test(t)) return false;
  return /(^| )(ra+st[aei]+|on the way|coming|aa rah[aei]+|aa rh[ai]|pahu?n?ch rah[aei]+|nikal[aei]*|not reached|abhi (nahi|naheen|nahin|nhi)|(nahi|naheen|nahin|nhi) (pahu?n?ch[aei]*|abhi)|(pahu?n?ch[aei]*|aayi|aaya) (nahi|nahin|nhi)|minute|min)( |$)/.test(t) && !/(^| )not coming/.test(t);
}

/** "Mat mangwao", "rehne do", "cancel", "zaroorat nahi": leave it. */
export function saysLeaveIt(text: string): boolean {
  const t = spokenIn(text);
  return /(^| )(mat (mang|la|le|bhej)[a-z]*|(rehne|rahne|jaane|jane|chhod|chod) (do|dijiye|dena|de)|cancel|(zaroorat|zarurat|jarurat|jaroorat|zarurath) (nahi|nahin|nhi|naheen))( |$)/.test(t);
}
/** "Mil gaya": found after all. */
export function saysFound(text: string): boolean {
  const t = spokenIn(text);
  return /(^| )mil (gay[aei]+|gya|gyi|gai)( |$)/.test(t) && !/(^| )(nahi|naheen|nahin|nhi|not)( |$)/.test(t);
}
/** "Nahi nahi, main aa rahi hoon": coming, whatever the "nahi" was for. ("Nahi aa rahi hoon" is not coming.) */
const COMING_AFTER_ALL = /^((nahi|naheen|nahin|nhi|no) )+(ji )?(main|mein|mai|hum) (abhi |bas |to )?(aa|pahu?n?ch) ?rah/;

/** What a question after a missing thing asks for: "kya aap mangwa doge", "kab aayega", "kya banau". */
const ASKS_FOR = /^(mang[a-z]*|la|laa|lao|laoge|laogi|le|bhej[a-z]*|bana+(u|oo|v)[a-z]*|kar(u|oo|na|na|en|ein)n?|aayeg[aie]+|aaeg[aie]+|ayeg[aie]+|aaye|milega|milegi|daal[a-z]*|dal(u|oo)n?|chalega)$/;

const WHAT_NOW = /^bana+(u|oo)n?$/;
const WHERE = /^(where|kahan|kaha|kidhar|कहां|कहाँ|किधर)$/;
const WILL_MAKE = /^(make|making|cook|cooking|bana+(u|oo)n?g[ia]+|banaenge|banayenge)$/;

/** One clause's meaning. `before`: the things the clause before it was about. */
function read(c: Tok[], before: Part[], ready: boolean): Part[] {
  const words = wordsOf(c);
  if (isChat(c)) return [{ k: "chat" }];
  // "Rajma bhigo diya tha" is only talk; "bhigoya nahi tha" is news. Neither is rajma running out.
  if (c.some((t) => /^bhig/.test(romanWord(t.raw)))) return has(c, "NEG") ? [{ k: "tell", words, sure: true }] : [{ k: "chat" }];
  // "Kal wali dal bachi hai": leftovers.
  if (c.some((t, i) => t.tag === "DAY" && c[i + 1]?.tag === "WALA") && has(c, "ITEM", "GROUP") && !has(c, "NEG", "OUT")) return [{ k: "tell", words, sure: true }];
  const spoken = c.map((t) => romanWord(t.raw)).join(" ");
  // "Samajh gayi": the same as "I understand".
  if (/(^| )(samajh|samaj) (gayi|gaya|gay[ei]e?|gayaa|aa ga)/.test(spoken) && !has(c, "NEG", "ITEM")) return [{ k: "yes" }];
  // "Dekh ke batati hoon": she will look and say.
  if (/(^| )(dekh|dekhkar|dekhke)( ke| kar)? (bata|bol)/.test(spoken) && !has(c, "ITEM", "NEG")) return [{ k: "wait" }];
  // "Kitchen bhi saaf kar diya": her work is done, and nothing to act on.
  if (/(^| )(saaf|saf|clean) (kar|ho)/.test(spoken) && !has(c, "ITEM", "NEG", "THING")) return [{ k: "chat" }];
  // "Tel ka packet khula hai": there is some. "Do din chalega": and it is running low.
  if (/(^| )khul(a+|i+|ee) /.test(`${spoken} `) && has(c, "ITEM") && !has(c, "NEG", "OUT")) return c.flatMap((t) => (t.tag === "ITEM" ? [{ k: "item" as const, item_id: t.item!, status: "have" as const, amount: null, words: t.raw }] : []));
  const about = before.filter((p): p is Extract<Part, { k: "item" }> => p.k === "item");
  if (about.length && has(c, "NUM") && c.some((t) => t.tag === "DAYS") && /chaleg/.test(spoken)) return about.map((p) => ({ ...p, status: "low" }));
  // "Didi, woh…": nothing was said yet.
  if (c.length <= 3 && c.every((t) => t.tag === "FILL" || t.tag === "WOH") && c.some((t) => t.tag === "WOH")) return [];
  // "doodh wala paneer" is paneer.
  const items = c.filter((t, i) => t.tag === "ITEM" && !(c[i + 1]?.tag === "WALA" && c[i + 2]?.tag === "ITEM"));
  const unknown = c.filter((t) => t.tag === "X");
  const kabKa = c.some((t, i) => t.raw === "kab" && c[i + 1]?.raw === "ka") && has(c, "BANA", "DONE", "YES");
  if (kabKa) return [{ k: "cooked", meal: null }];
  const asks = c.some((t) => t.q || t.raw === "chalega") || has(c, "KYA", "QW", "HOW", "HOWMANY") || (has(c, "YA") && c.at(-1)?.tag === "NEG");
  const tell = (sure = true): Part[] => [{ k: "tell", words, sure }];
  const only = (...tags: Tag[]) => c.every((t) => tags.includes(t.tag));

  // Questions first: a thing named inside a question is not missing.
  // "Tamatar nahi hai, kaise banaun": what to do now, not how the dish is made.
  if (has(c, "HOW") && !items.length && c.some((t) => WHAT_NOW.test(romanWord(t.raw))) && before.some((p) => p.k === "item" && p.status === "out")) return [{ k: "question", words }];
  if (has(c, "HOW") && (has(c, "MAKE", "BANA", "ITEM") || c.length <= 2)) return [{ k: "explain" }];
  // "Mujhe padhna nahi aata": the family should know she can't read.
  if (c.some((t) => /^(padh|parh|likh)n[ai]$|^(पढ़|लिख)ना$/.test(t.raw)) && has(c, "NEG")) return [{ k: "prefers", how: "voice", words }];
  // "Padh nahi sakti", "I can't read", "English nahi aati": the same, and never a day off.
  if (!items.length && has(c, "NEG", "CANT") && /(^| )(padh|parh|read|english|angrezi)( |$)/.test(spoken)) return [{ k: "prefers", how: "voice", words }];
  if (!items.length && has(c, "NEG", "CANT") && /(^| )hindi( |$)/.test(spoken)) return tell();
  const asked = c.map((t) => romanWord(t.raw)).join(" ");
  if (!items.length && /(^| )bol ?(ke|kar) (bata|bhej)/.test(asked)) return [{ k: "prefers", how: "voice", words }];
  if (!items.length && /(^| )likh ?(ke|kar) (bata|bhej)/.test(asked)) return [{ k: "prefers", how: "text", words }];
  if (has(c, "VIDEO") || has(c, "KNOW")) return [{ k: "explain" }];
  if (has(c, "NEG") && c.some((t) => /^sam[ajhi]*(a|i|e|ein)?$/.test(t.f) && t.f.startsWith("sam") && t.f.includes("j"))) return [{ k: "explain" }];
  if (c.some((t) => /^understand(ing)?$|^understood$/.test(t.raw))) return has(c, "NEG") ? [{ k: "explain" }] : [{ k: "yes" }];
  if (has(c, "MENU")) return [{ k: "menu" }];
  if (has(c, "KYA") && has(c, "MAKE", "KHANA", "DISH") && !items.length && !has(c, "GROUP", "INSTEAD")) return [{ k: "menu", words }];
  if (has(c, "HOWMANY") && has(c, "PEOPLE", "PUT", "MAKE", "SPICE", "ITEM", "KHANA") && !has(c, "TIME", "THING")) return [{ k: "amounts", words }];
  if (has(c, "PUT") && asks) return [{ k: "amounts", words }];
  if (asks) return [{ k: "question", words }];

  // "Today I will make rajma", "kal rajma banaungi": what she means to cook.
  if (c.some((t) => WILL_MAKE.test(romanWord(t.raw))) && !has(c, "WAS", "INSTEAD", "NEED", "OUT", "LOW")) {
    const dish = c.filter((t) => t.tag === "ITEM" || t.tag === "X").map((t) => t.raw);
    // "Today I will not make rajma": news, not rajma running out.
    if (dish.length && has(c, "NEG")) return tell();
    if (dish.length) return [{ k: "makes", day: c.find((t) => t.tag === "DAY")?.n ?? null, dish: dish.flatMap((d) => d.split(" ")), words }];
  }

  // Leave and coming.
  if (COMING_AFTER_ALL.test(c.map((t) => romanWord(t.raw)).join(" ")) && !has(c, "LEAVE")) return [{ k: "chat" }];
  const { days: said, span } = daysOf(c);
  // "Aaj nahi, kal aaungi": only today; tomorrow is the day of coming.
  const no = c.findIndex((t) => t.tag === "NEG");
  const back = no > 0 && c[no - 1]!.tag === "DAY" ? c.findIndex((t, i) => i > no && (t.tag === "DAY" || t.tag === "WEEKDAY")) : -1;
  const rest = back > 0 ? c.slice(back) : [];
  const instead = back > 0 && !c.slice(no + 1, back).some((t) => t.tag === "COME" || t.tag === "CANT") && rest.some((t) => t.tag === "COME") && !rest.some((t) => t.tag === "NEG" || t.tag === "CANT" || t.tag === "BHI");
  const days = instead ? daysOf(c.slice(0, no)).days : said;
  const away = has(c, "NEG") || c.some((t) => /^(can't|cant|won't|wont)$/.test(t.raw));
  // "I can't see it", "dekh nahi sakti": can't do something, not can't come.
  const cantDo = has(c, "CANT") && !has(c, "COME", "DAY", "WEEKDAY") && c.some((t) => /^(see|find|hear|open|type|write|understand|dekh|sun|likh|khol|samajh|uth[a]*|bol)$/.test(romanWord(t.raw)));
  const comes = (has(c, "COME", "CANT") && !cantDo) || (c.some((t, i) => t.raw === "aa" && (c[i + 1]?.tag === "FILL" || c[i + 1]?.tag === "CANT")) && !items.length) || (has(c, "ILL", "DAY") && c.some((t) => /^(payega|paayega|paega|पाएगा)$/.test(t.raw)));
  if (!items.length && !has(c, "GROUP") && (!has(c, "THING") || has(c, "ILL")) && (has(c, "LEAVE") ? true : comes && away)) {
    // "Nahi, aaj chhutti hai": the "nahi" answers a question, it doesn't cancel the day off.
    const answers = /^(nahi|nahin|nhi|naheen|no)$/.test(romanWord(c[0]!.raw)) && has(c, "DAY") && c.filter((t) => t.tag === "NEG").length === 1 && c[1]?.tag !== "LEAVE";
    if (has(c, "LEAVE") && ((has(c, "NEG") && !answers) || c.some((t) => t.raw.startsWith("cancel")))) return tell();
    if (has(c, "YOUR") || has(c, "TIME")) return tell();
    return [{ k: "leave", days, span, words }];
  }
  if (!items.length && has(c, "GO") && c.some((t) => /^(gaon|gaav|village|गांव|गाँव)$/.test(t.raw))) return span && !has(c, "WEEKDAY") ? [{ k: "leave", days, span, words }] : tell();
  if (has(c, "DAY") && c.some((t) => /^(late|let|लेट)$/.test(t.raw)) && !items.length) return tell();
  if (has(c, "COME") && c.some((t) => t.tag === "DAY" && t.n === 0) && !items.length && !has(c, "TIME", "THING", "LEAVE", "ILL", "GO", "INSTEAD") && unknown.length <= 1) return [{ k: "coming", words }];
  if (has(c, "COME", "LEAVE", "ILL") && !items.length) return tell();

  // Cooking.
  const made = has(c, "BANA", "DONE");
  if (has(c, "BURNT")) return tell();
  if (c.some((t, i) => t.tag === "BANA" && /^(raha|rahi|rahe|rhi|rha|रही|रहा)$/.test(c[i + 1]?.raw ?? "")) && !items.length && !c.slice(1).some((t) => t.tag === "NEG")) return [{ k: "started" }];
  // "Abhi sabzi kaat rahi hoon", "time lagega".
  if (c.some((t, i) => /^(kaat|kat|kaatt|chheel|dho|pakaa)$/.test(romanWord(t.raw)) && /^(raha|rahi|rahe|rhi|rha)$/.test(romanWord(c[i + 1]?.raw ?? ""))) && !has(c, "NEG")) return [{ k: "started" }];
  if (has(c, "TIME") && c.some((t) => /^(lagega|lagegaa)$/.test(romanWord(t.raw))) && !items.length) return [{ k: "not_yet", words }];
  if (has(c, "START") && !items.length && !has(c, "NEG")) return [{ k: "started" }];
  const finishing = c.some((t) => /^(jayega|jaega|jayegi|hoga|जाएगा)$/.test(t.raw)) && !has(c, "OUT", "LOW") && !items.length;
  if (finishing && c.some((t) => t.raw === "late")) return tell();
  if (finishing && !unknown.length && !has(c, "GROUP", "THING")) return has(c, "DAY") ? [] : [{ k: "not_yet", words }];
  if (has(c, "BANA") && has(c, "NEG") && only("NEG", "BANA", "FILL", "KHANA", "DAY", "BE", "MEAL")) return [{ k: "not_yet", words }];
  // After "bana diya": "rajma achha bana hai", "chawal bhi ho gaya" are the same good news.
  if (ready && items.length && !has(c, "NEG", "OUT", "LOW", "BAD", "NEED", "INSTEAD", "ONLY", "SOME") && !unknown.length && (made || c.some((t) => /^(gaya|gayi|gaye|गया|गई|गए)$/.test(t.raw)))) return [];
  if (made && (items.length || has(c, "GROUP", "INSTEAD", "NEG", "ONLY", "DISH") || unknown.length)) return tell();
  // "bhi bhi bana jo gaya": a misheard note, not news that the food is ready.
  if (made && !items.length && (has(c, "WOH") || c[0]!.tag === "BHI")) return tell(false);
  const hogaya = /(^| )ho ?(gaya|gya|gayi|gyi|gaa?yaa?|gay(ee|i)|chuk[aei]+)( |$)/.test(c.map((t) => romanWord(t.raw)).join(" "));
  if ((made || (hogaya && !has(c, "OUT", "LOW", "BAD", "EXTRA", "SOME"))) && !items.length && !unknown.length && !has(c, "THING", "GROUP", "CHEEZ", "NEG")) return [{ k: "cooked", meal: c.find((t) => t.meal)?.meal ?? null }];

  // "The delivery has not come": news for the family, not a thing to buy.
  if (!items.length && has(c, "NEG") && has(c, "GOT", "COME") && c.some((t) => /^(order|orders|delivery|ऑर्डर|आर्डर)$/.test(t.raw))) return tell();

  // "Ab itna kaam nahi hota", "thoda jaldi jaungi": about her, not about stock.
  if (!items.length && ((has(c, "KAAM") && has(c, "NEG")) || (has(c, "GO") && has(c, "TIME")))) return tell();

  // Things that are not food: gas, light, guests, pay.
  if (has(c, "THING")) return tell();

  // Stock.
  const status = statusOf(c);
  // "Namak mat dalna": not a thing to buy, and not a thing that ran out. "Mat lana" is: don't buy it.
  if (items.length && c.some((t) => /^(mat|मत)$/.test(t.raw)) && !has(c, "NEED")) return tell();
  // "Didi ne bola aaj mat aao": what somebody told the cook, not a thing called "aao".
  if (!items.length && unknown.length && c.some((t) => /^(mat|मत)$/.test(t.raw)) && !has(c, "NEED")) return tell();
  // "Paneer ki zaroorat nahi hai": not needed, so not missing.
  if (items.length && has(c, "NEG") && /(^| )(z|j)a+r(oo|u)ra?t/.test(spoken)) return tell();
  // "Chhole wala nahi hai": the one for chhole, not chhole itself.
  if (items.length === 1 && isGone(status) && c[c.indexOf(items[0]!) + 1]?.tag === "WALA") return [{ k: "thing", hint: c.find((t) => t.tag === "GROUP")?.hint ?? null, status: status === "low" ? "low" : "out", words: `${items[0]!.raw} ${c[c.indexOf(items[0]!) + 1]!.raw}${has(c, "GROUP") ? ` ${c.find((t) => t.tag === "GROUP")!.raw}` : ""}` }];
  if (items.length) {
    if (has(c, "EXCEPT") && has(c, "SAB")) return items.map((t) => ({ k: "item", item_id: t.item!, status: "out", amount: null, words: t.raw }));
    if (status === "used_extra") return tell();
    // "Kal ka rajma pada hai" is leftovers; an unknown verb ("phat gaya", "smell aa rahi hai") is news, not stock.
    const leftovers = status === "have" && /(^| )kal (ka|ki|ke) /.test(`${words} `) && !has(c, "FOR");
    if (leftovers || (unknown.length && !isGone(status) )) {
      if (items.every((t) => t.guessed)) return tell(false);
      return tell();
    }
    if (items.every((t) => t.guessed) && status === "bare" && c.length > items.length + 1) return tell(false);
    const parts: Part[] = items.map((t) => {
      const i = c.indexOf(t);
      const unit = c[i - 1]?.tag === "UNIT" ? 1 : 0;
      const n = c[i - 1 - unit];
      return { k: "item", item_id: t.item!, status, amount: n?.tag === "NUM" ? n.n! * (unit && /^(dozen|darjan|दर्जन)$/.test(c[i - 1]!.raw) ? 12 : 1) : null, words: t.raw };
    });
    for (const g of c) if (g.tag === "GROUP" && g.hint !== "all" && isGone(status)) parts.push({ k: "thing", hint: g.hint!, status: status === "low" ? "low" : "out", words: g.raw });
    return parts;
  }
  if (has(c, "SAB", "BE") && has(c, "SAB") && c.findIndex((t) => t.tag === "NEG") === 0 && c.at(-1)!.tag === "BE" && !unknown.length && c.filter((t) => t.tag === "NEG").length === 1 && c[1]?.tag === "SAB") return [{ k: "all_there" }];
  if (has(c, "SAB", "KUCH") && !has(c, "GROUP", "DESC", "WALA")) {
    const none = has(c, "KUCH") && !has(c, "SAB");
    if (!none && (status === "have" || status === "plenty" || status === "bought" || has(c, "YES")) && !unknown.length) return [{ k: "all_there" }];
    if (none && has(c, "NEG") && has(c, "NEED", "LOW")) return [{ k: "all_there" }];
    if (isGone(status)) return [{ k: "thing", hint: "all", status: status === "low" ? "low" : "out", words }];
  }
  // "…aur woh hari wali cheez bhi": also gone, like the thing before it.
  if (status === "bare" && has(c, "BHI") && has(c, "GROUP", "DESC", "CHEEZ", "WALA")) {
    const prev = [...before].reverse().find((p): p is Extract<Part, { k: "item" | "thing" }> => p.k === "item" || p.k === "thing");
    if (prev && (prev.status === "out" || prev.status === "low")) return [{ k: "thing", hint: c.find((t) => t.tag === "DESC")?.hint ?? (unknown.length ? null : c.find((t) => t.tag === "GROUP")?.hint ?? null), status: prev.status, words: nameOfThing(c) }];
  }
  if (isGone(status) && !(only("NEG", "FILL", "BE") && !has(c, "BE"))) {
    // "Hari wali cheez", "masala", an unknown name: something is missing, and it isn't clear what.
    const group = c.find((t) => t.tag === "GROUP");
    const desc = c.find((t) => t.tag === "DESC");
    const noun = unknown.length > 0 && unknown.length <= 2;
    if (group?.hint === "masala" && has(c, "SAB")) return tell();
    if (group && !(unknown.length && has(c, "WALA"))) return [{ k: "thing", hint: group.hint!, status: status === "low" ? "low" : "out", words: nameOfThing(c) }];
    if (desc || has(c, "CHEEZ") || noun || c.some((t, i) => t.tag === "WALA" && c[i - 1]?.tag !== "SOON")) {
      const hint: ThingHint = desc?.hint ?? group?.hint ?? (c.some((t) => /^(saman|saaman|samaan|सामान)$/.test(t.raw)) ? "all" : null);
      return [{ k: "thing", hint, status: status === "low" ? "low" : "out", words: nameOfThing(c), ...(hint === null && noun && !has(c, "CHEEZ") && !c.some((t, i) => t.tag === "WALA" && c[i - 1]?.tag !== "SOON") ? { unknown: true } : {}) }];
    }
    if (has(c, "WOH") && c.length >= 4 && !before.length) return [{ k: "thing", hint: null, status: "out", words: nameOfThing(c) }];
  }
  // "…, thoda hai" / "…, mil gaya": still about the thing before.
  const prior = before.filter((p): p is Extract<Part, { k: "item" }> => p.k === "item");
  if (prior.length && status !== "bare" && !unknown.length && !has(c, "SAB", "KUCH", "CHEEZ")) return prior.map((p) => ({ ...p, status: p.status === "low" && status === "out" && has(c, "NEED") ? "low" : status }));

  // Short answers.
  if (unknown.length) return tell(false);
  if (has(c, "HELLO") && !has(c, "NEG", "WAIT")) return [{ k: "menu" }];
  if (has(c, "TIME") || (has(c, "KAAM") && !has(c, "YES"))) return tell();
  if (c.some((t) => t.raw === "know") && !has(c, "NEG")) return [{ k: "yes" }];
  if (has(c, "WAIT") || (has(c, "SEE") && has(c, "NEG"))) return [{ k: "wait" }];
  // "Haan pahunch gayi", "haan aa rahi hoon", "haan mil gaya": about arriving or finding, not a yes to what was asked.
  if (has(c, "YES") && !has(c, "NEG") && (saysHere(words) || saysComing(words) || saysFound(words))) return [{ k: "chat" }];
  if (has(c, "YES") && !has(c, "NEG")) return [{ k: "yes" }];
  if (only("BE", "FILL") && has(c, "BE") && c.length <= 2) return [{ k: "yes" }];
  if (has(c, "NEG")) return only("NEG", "FILL", "BE", "WAS", "WOH", "BHI", "TO", "YES", "DAY") ? [{ k: "no" }] : tell(false);
  if (has(c, "HELLO")) return [{ k: "menu" }];
  if (has(c, "PEOPLE", "MAKE", "KHANA", "GO") && !has(c, "HERE")) return has(c, "GO") && c.length <= 5 ? [] : tell();
  // Nothing it can name, but something was said: never dropped.
  return c.some((t) => ["FILL", "HELLO", "THANKS", "HERE", "SORRY", "BE", "GO", "DAY", "TO", "BHI", "AND"].includes(t.tag) === false) || (c.length > 2 && c.every((t) => t.tag === "FILL")) ? tell(false) : [];
}

/** The part of the clause that names the thing: "woh hari wali cheez", without "nahi hai". */
function nameOfThing(c: Tok[]): string {
  // "Khatam hone wala hai": that "wala" belongs to the ending, not to the thing.
  const named = c.filter((t, i) => ["GROUP", "DESC", "WALA", "CHEEZ", "X"].includes(t.tag) && !(t.tag === "WALA" && c[i - 1]?.tag === "SOON"));
  const out = (named.length ? named : c.filter((t) => t.tag !== "NEG" && t.tag !== "BE")).map((t) => t.raw).join(" ");
  return out || wordsOf(c);
}

/** Everything the note says, part by part, in the order it was said. */
export function understand(text: string, items: NamedItem[], homeNameWords: string[] = []): Part[] {
  const names = nameList(items);
  const home = new Set(homeNameWords.flatMap((w) => [w.toLowerCase(), fold(w)]).filter((w) => w.length >= 3));
  // "Aloo gobi ke liye maida": what comes before "ke liye" says what it is for, so only what comes after is read.
  let all = tokens(text, names, home);
  const at = all.findIndex((t, i) => t.tag === "FOR" && i > 0 && /^(ke|k|के)$/.test(all[i - 1]!.raw));
  const dishFor = at > 1 && all.slice(0, at - 1).some((t) => t.tag === "ITEM") && all.slice(at + 1).some((t) => t.tag === "ITEM");
  if (dishFor) all = all.slice(at + 1);

  // "Don't know, understand": one thing said in two breaths.
  all.forEach((t, i) => { if (t.raw === "know" && t.stop && /^understand/.test(all[i + 1]?.raw ?? "")) t.stop = false; });

  // "Paneer nahi tha to aloo matar bana diya": why something else was made, not a thing to buy.
  if (all.some((t) => t.tag === "WAS") && all.some((t) => t.tag === "BANA" || t.tag === "PUT" || t.raw === "daal") && all.some((t) => t.tag === "NEG" || t.tag === "OUT") && new Set(all.flatMap((t) => t.item ?? [])).size > 1) return [{ k: "tell", words: text.trim().replace(/\s+/g, " "), sure: true }];

  const talk = withoutChat(all);
  all = talk.rest;
  if (talk.chatted && !all.length) return [{ k: "chat" }];

  const parts: Part[] = talk.chatted ? [{ k: "chat" }] : [];
  let before: Part[] = [];
  let waiting: Extract<Part, { k: "item" }>[] = []; // bare items: "aloo, pyaz aur tamatar khatam"
  let last: ItemStatus | null = null;
  const where: { part: Part; about: string[] }[] = [];
  const cs = clauses(all);
  cs.forEach((c, i) => {
    const said = read(c, before, parts.some((p) => p.k === "cooked"));
    // "Rajma bhigoya nahi, to kaise banega": a question for the family, not how the dish is made.
    if (said[0]?.k === "explain" && c.some((t) => /^baneg/.test(romanWord(t.raw))) && parts.at(-1)?.k === "tell") said[0] = { k: "question", words: wordsOf(c) };
    const list = said.filter((p): p is Extract<Part, { k: "item" }> => p.k === "item");
    if (list.length && list.length === said.length && list.every((p) => p.status === "bare")) {
      const more = cs.slice(i + 1).some((n) => has(n, "ITEM"));
      if (last && isGone(last) && (has(c, "BHI") || !more) && !parts.some((p) => p.k === "no")) list.forEach((p) => parts.push({ ...p, status: last! }));
      else waiting.push(...list);
      before = list;
      return;
    }
    if (list.length) {
      // A bare list takes the word that follows it.
      parts.push(...waiting.map((p) => ({ ...p, status: list[0]!.status })), ...said.filter((p) => p.k !== "item"));
      waiting = [];
      for (const p of list) {
        const same = parts.findIndex((x) => x.k === "item" && x.item_id === p.item_id);
        if (same >= 0) parts.splice(same, 1);
        parts.push(p);
      }
      last = list[0]!.status;
      before = list;
      return;
    }
    const gone = said.find((p): p is Extract<Part, { k: "thing" }> => p.k === "thing");
    if (gone && waiting.length) {
      parts.push(...waiting.map((p) => ({ ...p, status: gone.status })));
      waiting = [];
    }
    parts.push(...said);
    if (said.length) before = gone ? said : [];
    // "Paneer to mehnga hai par hai nahi": the talk named it, the next words say it is gone.
    if (said[0]?.k === "chat") before = c.flatMap((t) => (t.item ? [{ k: "item" as const, item_id: t.item, status: "bare" as const, amount: null, words: t.raw }] : []));
    // "Where is paneer? Not in the fridge": the answer is about what was asked for.
    if (said[0]?.k === "question" && c.some((t) => WHERE.test(t.raw))) {
      const about = [...new Set(c.flatMap((t) => t.item ?? []))];
      before = about.map((id) => ({ k: "item", item_id: id, status: "bare", amount: null, words: id }));
      if (about.length) where.push({ part: said[0], about });
    }
  });
  // Asking where a thing is, and saying it is not there: the second says it all.
  for (const w of where) if (w.about.every((id) => parts.some((p) => p.k === "item" && p.item_id === id && p.status === "out"))) parts.splice(parts.indexOf(w.part), 1);
  // "Khatam: tamatar, pyaaz", "aloo gobi ke liye maida": the word came first, or being named for a dish is asking.
  // Small talk is kept once, only so a note of nothing else is known for what it is.
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.k === "chat" && (parts.length > 1 || waiting.length) && parts.some((p, j) => j !== i && p.k === "chat" || p.k !== "chat" && p.k !== "yes") ) parts.splice(i, 1);
  const lead = dishFor || (parts.length === 1 && parts[0]!.k === "tell");
  parts.push(...waiting.map((p) => ({ ...p, status: dishFor && lead ? ("out" as const) : p.status })));
  return parts;
}

/** The items a misheard name sounds nearest to, best first: "khel" is near "tel", "ilaaj" near "pyaaz". Only good enough to offer as a choice. */
export function soundsNearest(words: string, candidates: NamedItem[], limit = 2): string[] {
  const said = fold(words.replace(/\s+/g, ""));
  if (said.length < 2) return [];
  return candidates
    .map((c) => ({ id: c.id, off: Math.min(...[c.name.replace(/\s*\([^)]*\)/g, ""), ...c.names].map((n) => fold(n.replace(/[\s-]+/g, ""))).filter(Boolean).map((n) => nearness(said, n))) }))
    .filter((c) => c.off <= 0.5)
    .sort((a, b) => a.off - b.off)
    .slice(0, limit)
    .map((c) => c.id);
}

/** 0 is the same sound. English names in Hindi letters keep their consonants and lose their vowels ("एन्अनियन" for onion), so those count on their own too. */
function nearness(a: string, b: string): number {
  const whole = distance(a, b) / Math.max(a.length, b.length);
  const [x, y] = [a, b].map((w) => w.replace(/[aeiouy]/g, "")) as [string, string];
  return x.length < 2 || y.length < 2 ? whole : Math.min(whole, 0.1 + distance(x, y) / Math.max(x.length, y.length));
}

/** Do two words sound the same, a letter apart at most in a longer word? "pratha" and "paratha". */
export function soundsSame(a: string, b: string): boolean {
  const [x, y] = [fold(a), fold(b)];
  return x === y || (Math.min(x.length, y.length) >= 5 && distance(x, y) <= 1);
}
