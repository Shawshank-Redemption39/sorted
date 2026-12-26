// Every word the cook's side of the app shows, in seven languages.
// Hinglish (Roman script) is the default and matches the WhatsApp bot's words.
// WhatsApp itself stays Hinglish only.
//
// Each line is one phrase: [Hinglish, Hindi, Kannada, Telugu, Nepali, Bhojpuri, English].
// {n}, {home} and the like are filled in by say(). Keep phrases short: they sit on buttons.
// The translations are a first pass and need a check by a native speaker before wider use.

import type { CookLanguage } from "../../../shared/src/index.ts";

export const COOK_LANGUAGES: readonly CookLanguage[] = ["hinglish", "hi", "kn", "te", "ne", "bho", "en"];

/** Each language's own name for itself, for the language chooser. */
export const LANGUAGE_NAMES: Record<CookLanguage, string> = {
  hinglish: "Hinglish",
  hi: "हिन्दी",
  kn: "ಕನ್ನಡ",
  te: "తెలుగు",
  ne: "नेपाली",
  bho: "भोजपुरी",
  en: "English",
};

/** For dates and read-aloud. Bhojpuri borrows Hindi's, Hinglish reads best in a Hindi voice. */
export const LOCALES: Record<CookLanguage, string> = { hinglish: "hi-IN", hi: "hi-IN", kn: "kn-IN", te: "te-IN", ne: "ne-NP", bho: "hi-IN", en: "en-IN" };

type Phrase = readonly [hinglish: string, hi: string, kn: string, te: string, ne: string, bho: string, en: string];

const WORDS = {
  // ---------- Tabs ----------
  tab_today: ["Aaj", "आज", "ಇಂದು", "ఈరోజు", "आज", "आज", "Today"],
  tab_tomorrow: ["Kal", "कल", "ನಾಳೆ", "రేపు", "भोलि", "काल्ह", "Tomorrow"],
  tab_homes: ["Mere ghar", "मेरे घर", "ನನ್ನ ಮನೆಗಳು", "నా ఇళ్లు", "मेरा घरहरू", "हमार घर", "My homes"],
  tab_pay: ["Hisaab", "हिसाब", "ಲೆಕ್ಕ", "లెక్క", "हिसाब", "हिसाब", "Pay"],

  // ---------- Signing in ----------
  hello: ["Namaste ji", "नमस्ते जी", "ನಮಸ್ಕಾರ", "నమస్కారం", "नमस्ते", "प्रणाम", "Namaste"],
  cook_app: ["Sorted · cook app", "Sorted · कुक ऐप", "Sorted · ಅಡುಗೆಯವರ ಆ್ಯಪ್", "Sorted · వంట యాప్", "Sorted · कुक एप", "Sorted · कुक ऐप", "Sorted · cook app"],
  login_title: ["WhatsApp se login", "WhatsApp से लॉगिन", "WhatsApp ಮೂಲಕ ಲಾಗಿನ್", "WhatsApp తో లాగిన్", "WhatsApp बाट लगइन", "WhatsApp से लॉगिन", "Log in with WhatsApp"],
  login_how: [
    "WhatsApp par Sorted ko Login bhejiye. Wahan ek link aayega. Us link ko dabaiye.",
    "WhatsApp पर Sorted को Login भेजिए। वहाँ एक लिंक आएगा। उस लिंक को दबाइए।",
    "WhatsApp ನಲ್ಲಿ Sorted ಗೆ Login ಎಂದು ಕಳುಹಿಸಿ. ಅಲ್ಲಿ ಒಂದು ಲಿಂಕ್ ಬರುತ್ತದೆ. ಆ ಲಿಂಕ್ ಒತ್ತಿ.",
    "WhatsApp లో Sorted కి Login అని పంపండి. అక్కడ ఒక లింక్ వస్తుంది. ఆ లింక్ నొక్కండి.",
    "WhatsApp मा Sorted लाई Login पठाउनुहोस्। त्यहाँ एउटा लिंक आउँछ। त्यो लिंक थिच्नुहोस्।",
    "WhatsApp पर Sorted के Login भेजीं। उहाँ एगो लिंक आई। ओह लिंक के दबाईं।",
    "Send Login to Sorted on WhatsApp. A link will come back. Tap that link.",
  ],
  login_button: ["WhatsApp kholo", "WhatsApp खोलो", "WhatsApp ತೆರೆಯಿರಿ", "WhatsApp తెరవండి", "WhatsApp खोल्नुहोस्", "WhatsApp खोलीं", "Open WhatsApp"],
  login_no_number: [
    "Jis number par Sorted se aapka menu aata hai, usi par Login bhejiye.",
    "जिस नंबर पर Sorted से आपका मेनू आता है, उसी पर Login भेजिए।",
    "ನೀವು ಮೆನುಗಾಗಿ Sorted ಗೆ ಬರೆಯುವ ನಂಬರ್‌ಗೇ Login ಕಳುಹಿಸಿ.",
    "మీరు మెనూ కోసం Sorted కి రాసే నంబర్‌కే Login పంపండి.",
    "जुन नम्बरमा तपाईं Sorted लाई मेनुको लागि लेख्नुहुन्छ, त्यहीँ Login पठाउनुहोस्।",
    "जवना नंबर पर रउआ Sorted के मेनू खातिर लिखेनी, ओही पर Login भेजीं।",
    "Send Login to the same number you message Sorted on for the menu.",
  ],
  never_first: [
    "Sorted aapko pehle message nahi karta.",
    "Sorted आपको पहले मैसेज नहीं करता।",
    "Sorted ನಿಮಗೆ ಮೊದಲು ಮೆಸೇಜ್ ಮಾಡುವುದಿಲ್ಲ.",
    "Sorted మీకు ముందుగా మెసేజ్ చేయదు.",
    "Sorted ले तपाईंलाई पहिले मेसेज गर्दैन।",
    "Sorted रउआ के पहिले मैसेज ना करेला।",
    "Sorted never messages you first.",
  ],
  login_working: ["Login ho raha hai…", "लॉगिन हो रहा है…", "ಲಾಗಿನ್ ಆಗುತ್ತಿದೆ…", "లాగిన్ అవుతోంది…", "लगइन हुँदैछ…", "लॉगिन हो रहल बा…", "Logging in…"],
  login_old: [
    "Yeh link purana ho gaya. WhatsApp par dobara Login bhejiye.",
    "यह लिंक पुराना हो गया। WhatsApp पर दोबारा Login भेजिए।",
    "ಈ ಲಿಂಕ್ ಹಳೆಯದಾಗಿದೆ. WhatsApp ನಲ್ಲಿ ಮತ್ತೆ Login ಕಳುಹಿಸಿ.",
    "ఈ లింక్ పాతదైపోయింది. WhatsApp లో మళ్లీ Login పంపండి.",
    "यो लिंक पुरानो भयो। WhatsApp मा फेरि Login पठाउनुहोस्।",
    "ई लिंक पुरान हो गइल। WhatsApp पर फेर से Login भेजीं।",
    "This link is too old. Send Login on WhatsApp again.",
  ],
  login_locked: [
    "Bahut baar galat link. Ek ghante baad dobara kijiye.",
    "बहुत बार गलत लिंक। एक घंटे बाद दोबारा कीजिए।",
    "ತುಂಬಾ ಸಲ ತಪ್ಪು ಲಿಂಕ್. ಒಂದು ಗಂಟೆ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    "చాలాసార్లు తప్పు లింక్. ఒక గంట తర్వాత మళ్లీ ప్రయత్నించండి.",
    "धेरै पटक गलत लिंक। एक घण्टापछि फेरि गर्नुहोस्।",
    "बहुत बेर गलत लिंक। एक घंटा बाद फेर से करीं।",
    "Too many wrong links. Try again in an hour.",
  ],
  im_family: ["Main ghar se hoon", "मैं घर से हूँ", "ನಾನು ಮನೆಯವರು", "నేను ఇంటి వాళ్లను", "म घरको हुँ", "हम घर से बानी", "I'm from the family"],
  language: ["Bhasha", "भाषा", "ಭಾಷೆ", "భాష", "भाषा", "भाषा", "Language"],

  // ---------- Aaj ----------
  jobs: ["{n} kaam", "{n} काम", "{n} ಕೆಲಸ", "{n} పనులు", "{n} काम", "{n} काम", "{n} to cook"],
  no_homes: [
    "Abhi koi ghar juda nahi hai. Ghar walon se kahiye ki Sorted app mein aapka number jodein.",
    "अभी कोई घर जुड़ा नहीं है। घर वालों से कहिए कि Sorted ऐप में आपका नंबर जोड़ें।",
    "ಇನ್ನೂ ಯಾವ ಮನೆಯೂ ಸೇರಿಲ್ಲ. ಮನೆಯವರಿಗೆ Sorted ಆ್ಯಪ್‌ನಲ್ಲಿ ನಿಮ್ಮ ನಂಬರ್ ಸೇರಿಸಲು ಹೇಳಿ.",
    "ఇంకా ఏ ఇల్లూ కలవలేదు. Sorted యాప్‌లో మీ నంబర్ చేర్చమని ఇంటి వాళ్లకు చెప్పండి.",
    "अहिले कुनै घर जोडिएको छैन। घरकालाई Sorted एपमा तपाईंको नम्बर जोड्न भन्नुहोस्।",
    "अबहीं कवनो घर जुड़ल नइखे। घर वाला से कहीं कि Sorted ऐप में रउआ नंबर जोड़स।",
    "No home is linked yet. Ask the family to add your number in the Sorted app.",
  ],
  nothing_today: ["Aaj koi kaam nahi.", "आज कोई काम नहीं।", "ಇಂದು ಕೆಲಸ ಇಲ್ಲ.", "ఈరోజు పని లేదు.", "आज कुनै काम छैन।", "आज कवनो काम नइखे।", "Nothing to cook today."],
  people: ["{n} log", "{n} लोग", "{n} ಜನ", "{n} మంది", "{n} जना", "{n} लोग", "{n} people"],
  spice_mild: ["Kam teekha", "कम तीखा", "ಕಡಿಮೆ ಖಾರ", "తక్కువ కారం", "कम पिरो", "कम तीत", "Mild"],
  spice_medium: ["Medium teekha", "मध्यम तीखा", "ಮಧ್ಯಮ ಖಾರ", "మధ్యస్థ కారం", "ठिक्क पिरो", "ठीक-ठाक तीत", "Medium spicy"],
  spice_hot: ["Zyada teekha", "ज़्यादा तीखा", "ಹೆಚ್ಚು ಖಾರ", "ఎక్కువ కారం", "धेरै पिरो", "ढेर तीत", "Hot"],
  not_decided: ["Abhi tay nahi hua", "अभी तय नहीं हुआ", "ಇನ್ನೂ ನಿರ್ಧಾರ ಆಗಿಲ್ಲ", "ఇంకా నిర్ణయం కాలేదు", "अझै तय भएको छैन", "अबहीं तय नइखे भइल", "Not decided yet"],
  shows_when_decided: ["Tay hote hi yahan dikhega", "तय होते ही यहाँ दिखेगा", "ನಿರ್ಧಾರ ಆದ ಕೂಡಲೇ ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ", "నిర్ణయం కాగానే ఇక్కడ కనిపిస్తుంది", "तय हुनेबित्तिकै यहाँ देखिन्छ", "तय होते ही इहाँ देखाई", "It will show here as soon as they decide"],
  no_cooking: ["Khana nahi banana", "खाना नहीं बनाना", "ಅಡುಗೆ ಮಾಡಬೇಕಿಲ್ಲ", "వంట చేయనవసరం లేదు", "खाना बनाउनु पर्दैन", "खाना नइखे बनावे के", "No cooking"],
  day_off: ["Chhutti", "छुट्टी", "ರಜೆ", "సెలవు", "बिदा", "छुट्टी", "Day off"],
  all_supplies: ["Sab saaman ghar pe hai", "सब सामान घर पर है", "ಎಲ್ಲಾ ಸಾಮಾನು ಮನೆಯಲ್ಲಿದೆ", "అన్ని సామాన్లు ఇంట్లో ఉన్నాయి", "सबै सामान घरमा छ", "सब सामान घर पर बा", "Everything is at home"],
  not_arrived: ["{items} abhi nahi aaya", "{items} अभी नहीं आया", "{items} ಇನ್ನೂ ಬಂದಿಲ್ಲ", "{items} ఇంకా రాలేదు", "{items} अझै आएको छैन", "{items} अबहीं नइखे आइल", "{items} not here yet"],
  arrived: ["{items} aa gaya", "{items} आ गया", "{items} ಬಂದಿದೆ", "{items} వచ్చింది", "{items} आइपुग्यो", "{items} आ गइल", "{items} has come"],
  started: ["Shuru ho gaya", "शुरू हो गया", "ಶುರುವಾಗಿದೆ", "మొదలైంది", "सुरु भयो", "शुरू हो गइल", "Started"],
  cooked: ["Ban gaya", "बन गया", "ಆಯಿತು", "అయిపోయింది", "बन्यो", "बन गइल", "Cooked"],
  menu_changed: ["Menu badla hai", "मेनू बदला है", "ಮೆನು ಬದಲಾಗಿದೆ", "మెనూ మారింది", "मेनु फेरिएको छ", "मेनू बदलल बा", "The menu changed"],
  tomorrow_menu: ["Kal ka menu", "कल का मेनू", "ನಾಳೆಯ ಮೆನು", "రేపటి మెనూ", "भोलिको मेनु", "काल्ह के मेनू", "Tomorrow's menu"],
  decided_n: ["{n} ghar ne chun liya", "{n} घर ने चुन लिया", "{n} ಮನೆ ಆಯ್ಕೆ ಮಾಡಿದೆ", "{n} ఇళ్లు ఎంచుకున్నాయి", "{n} घरले छान्यो", "{n} घर चुन लिहलस", "{n} decided"],
  waiting_n: ["{n} ghar abhi baaki", "{n} घर अभी बाकी", "{n} ಮನೆ ಇನ್ನೂ ಬಾಕಿ", "{n} ఇళ్లు ఇంకా మిగిలి ఉన్నాయి", "{n} घर अझै बाँकी", "{n} घर अबहीं बाकी", "{n} still to decide"],
  which_home: ["Kis ghar ke liye?", "किस घर के लिए?", "ಯಾವ ಮನೆಗೆ?", "ఏ ఇంటికి?", "कुन घरको लागि?", "कवना घर खातिर?", "Which home?"],
  see_tomorrow: ["Kal dekho", "कल देखो", "ನಾಳೆ ನೋಡಿ", "రేపు చూడండి", "भोलि हेर्नुहोस्", "काल्ह देखीं", "See tomorrow"],
  meal_breakfast: ["Nashta", "नाश्ता", "ತಿಂಡಿ", "టిఫిన్", "बिहानको खाजा", "नाश्ता", "Breakfast"],
  meal_lunch: ["Lunch", "लंच", "ಮಧ್ಯಾಹ್ನದ ಊಟ", "మధ్యాహ్న భోజనం", "दिउँसोको खाना", "दुपहरिया के खाना", "Lunch"],
  meal_dinner: ["Dinner", "डिनर", "ರಾತ್ರಿ ಊಟ", "రాత్రి భోజనం", "बेलुकाको खाना", "रात के खाना", "Dinner"],
  and: ["aur", "और", "ಮತ್ತು", "మరియు", "र", "आ", "and"],
  today: ["Aaj", "आज", "ಇಂದು", "ఈరోజు", "आज", "आज", "Today"],
  tomorrow: ["Kal", "कल", "ನಾಳೆ", "రేపు", "भोलि", "काल्ह", "Tomorrow"],

  leave_out: ["{items} nahi daalna", "{items} नहीं डालना", "{items} ಹಾಕಬೇಡಿ", "{items} వేయకండి", "{items} नहाल्नुहोस्", "{items} मत डालीं", "Leave out {items}"],
  keep_food: ["{n} log der se aayenge, khana rakhna", "{n} लोग देर से आएँगे, खाना रखना", "{n} ಜನ ತಡವಾಗಿ ಬರುತ್ತಾರೆ, ಊಟ ಇಡಿ", "{n} మంది ఆలస్యంగా వస్తారు, భోజనం ఉంచండి", "{n} जना ढिलो आउँछन्, खाना राख्नुहोस्", "{n} लोग देर से अइहें, खाना रखीं", "{n} coming late: keep their food"],

  // ---------- One meal ----------
  start: ["Shuru karo", "शुरू करो", "ಶುರು ಮಾಡಿ", "మొదలుపెట్టండి", "सुरु गर्नुहोस्", "शुरू करीं", "Start cooking"],
  done: ["Ban gaya", "बन गया", "ಆಯಿತು", "అయిపోయింది", "बन्यो", "बन गइल", "Done cooking"],
  ran_out: ["Kuch khatam", "कुछ ख़त्म", "ಏನೋ ಮುಗಿದಿದೆ", "ఏదో అయిపోయింది", "केही सकियो", "कुछ खतम", "Something ran out"],
  needs: ["Chahiye", "चाहिए", "ಬೇಕಾಗಿರುವುದು", "కావలసినవి", "चाहिने", "चाहीं", "You need"],
  full_recipe: ["Poora saaman dekho", "पूरा सामान देखो", "ಎಲ್ಲಾ ಸಾಮಾನು ನೋಡಿ", "అన్ని సామాన్లు చూడండి", "सबै सामान हेर्नुहोस्", "पूरा सामान देखीं", "See everything it uses"],
  role_main: ["Mukhya saaman", "मुख्य सामान", "ಮುಖ್ಯ ಸಾಮಾನು", "ముఖ్యమైన సామాన్లు", "मुख्य सामान", "मुख्य सामान", "Main things"],
  role_masala: ["Masale", "मसाले", "ಮಸಾಲೆ", "మసాలాలు", "मसला", "मसाला", "Masalas"],
  role_garnish: ["Upar se", "ऊपर से", "ಮೇಲೆ ಹಾಕಲು", "పైన వేయడానికి", "माथिबाट", "ऊपर से", "On top"],
  listen: ["Suno", "सुनो", "ಕೇಳಿ", "వినండి", "सुन्नुहोस्", "सुनीं", "Listen"],
  how_much: ["Kitna bana?", "कितना बना?", "ಎಷ್ಟು ಆಯಿತು?", "ఎంత అయింది?", "कति बन्यो?", "केतना बनल?", "How much did you make?"],
  made_less: ["Kam", "कम", "ಕಡಿಮೆ", "తక్కువ", "कम", "कम", "Less"],
  made_same: ["Theek", "ठीक", "ಸರಿ", "సరిగ్గా", "ठिक्क", "ठीक", "As usual"],
  made_more: ["Zyada", "ज़्यादा", "ಜಾಸ್ತಿ", "ఎక్కువ", "बढी", "जादा", "More"],
  send: ["Bhej do", "भेज दो", "ಕಳುಹಿಸಿ", "పంపండి", "पठाउनुहोस्", "भेज दीं", "Send"],
  family_told: ["Ghar walon ko bata diya", "घर वालों को बता दिया", "ಮನೆಯವರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ", "ఇంటి వాళ్లకు చెప్పాం", "घरकालाई भनियो", "घर वाला के बता दिहल गइल", "The family has been told"],
  // ---------- Each dish, by name ----------
  dish_ok: ["Theek hai", "ठीक है", "ಸರಿ", "సరే", "ठीक छ", "ठीक बा", "Yes, clear"],
  dish_not_clear: ["Samajh nahi aaya", "समझ नहीं आया", "ಅರ್ಥವಾಗಲಿಲ್ಲ", "అర్థం కాలేదు", "बुझिनँ", "समझ में ना आइल", "Not clear"],
  dish_confirmed: ["Pakka", "पक्का", "ಖಚಿತ", "ఖరారు", "पक्का", "पक्का", "Confirmed"],
  dish_made_with: ["Isme {items} lagta hai.", "इसमें {items} लगता है।", "ಇದಕ್ಕೆ {items} ಬೇಕು.", "దీనికి {items} కావాలి.", "यसमा {items} लाग्छ।", "एह में {items} लागेला।", "It is made with {items}."],
  dish_video: ["Video dekho", "वीडियो देखो", "ವೀಡಿಯೊ ನೋಡಿ", "వీడియో చూడండి", "भिडियो हेर्नुहोस्", "वीडियो देखीं", "Watch a video"],
  dish_told: ["Ghar walon ko bata diya", "घर वालों को बता दिया", "ಮನೆಯವರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ", "ఇంటివారికి చెప్పాం", "घरकालाई भनियो", "घर वालन के बता दिहल गइल", "The family has been told"],
  // ---------- She made another day's dish ----------
  made_other: ["Kuch aur banaya", "कुछ और बनाया", "ಬೇರೆ ಏನೋ ಮಾಡಿದೆ", "వేరేది చేశాను", "अरू नै बनाएँ", "कुछ अउर बनवनी", "Made something else"],
  made_other_ask: ["Aaj kya bana? Chuniye.", "आज क्या बना? चुनिए।", "ಇಂದು ಏನು ಮಾಡಿದ್ದು? ಆರಿಸಿ.", "ఈరోజు ఏం చేశారు? ఎంచుకోండి.", "आज के बन्यो? छान्नुहोस्।", "आज का बनल? चुनीं।", "What did you make today? Pick it."],
  made_other_none: ["Inme se nahi", "इनमें से नहीं", "ಇವುಗಳಲ್ಲಿ ಇಲ್ಲ", "వీటిలో లేదు", "यीमध्ये होइन", "एह में से ना", "None of these"],
  thanks: ["Shukriya!", "शुक्रिया!", "ಧನ್ಯವಾದ!", "ధన్యవాదాలు!", "धन्यवाद!", "धन्यवाद!", "Thank you!"],
  need_to_buy: ["Kuch mangwana hai", "कुछ मँगवाना है", "ಏನೋ ತರಿಸಬೇಕು", "ఏదో తెప్పించాలి", "केही मगाउनु छ", "कुछ मँगवावे के बा", "Something to buy"],
  what_to_buy: ["Kya mangwana hai?", "क्या मँगवाना है?", "ಏನು ತರಿಸಬೇಕು?", "ఏమి తెప్పించాలి?", "के मगाउनु छ?", "का मँगवावे के बा?", "What should they buy?"],
  what_ran_out: ["Kya khatam hai?", "क्या ख़त्म है?", "ಏನು ಮುಗಿದಿದೆ?", "ఏది అయిపోయింది?", "के सकियो?", "का खतम बा?", "What ran out?"],
  less_recipe: ["Kam dikhao", "कम दिखाओ", "ಕಡಿಮೆ ತೋರಿಸಿ", "తక్కువ చూపించు", "कम देखाउनुहोस्", "कम देखाईं", "Show less"],
  no_match: ["Yeh nahi mila", "यह नहीं मिला", "ಇದು ಸಿಗಲಿಲ್ಲ", "ఇది దొరకలేదు", "यो भेटिएन", "ई ना मिलल", "Not found"],
  search_item: ["Cheez dhundho", "चीज़ ढूँढो", "ಸಾಮಾನು ಹುಡುಕಿ", "సామాను వెతకండి", "सामान खोज्नुहोस्", "चीज खोजीं", "Search for an item"],
  item_have: ["Hai", "है", "ಇದೆ", "ఉంది", "छ", "बा", "Have it"],
  item_low: ["Kam hai", "कम है", "ಕಡಿಮೆ ಇದೆ", "తక్కువ ఉంది", "कम छ", "कम बा", "Running low"],
  item_out: ["Khatam", "ख़त्म", "ಇಲ್ಲ", "లేదు", "छैन", "नइखे", "None left"],
  tap_to_mark: ["Jo kam ho us par tap kijiye", "जो कम हो उस पर टैप कीजिए", "ಕಡಿಮೆ ಇರುವುದನ್ನು ಒತ್ತಿ", "తక్కువ ఉన్నదాన్ని నొక్కండి", "जे कम छ त्यसमा थिच्नुहोस्", "जवन कम बा ओह पर टैप करीं", "Tap whatever is short"],

  // ---------- Kal and the check ----------
  check_supplies: ["Saaman check karo", "सामान चेक करो", "ಸಾಮಾನು ಚೆಕ್ ಮಾಡಿ", "సామాన్లు చెక్ చేయండి", "सामान जाँच गर्नुहोस्", "सामान चेक करीं", "Check the ingredients"],
  checked: ["Check ho gaya", "चेक हो गया", "ಚೆಕ್ ಆಯಿತು", "చెక్ అయింది", "जाँच भयो", "चेक हो गइल", "Checked"],
  check_title: ["{day} ke liye check kar lijiye", "{day} के लिए चेक कर लीजिए", "{day} ಗಾಗಿ ಚೆಕ್ ಮಾಡಿ", "{day} కోసం చెక్ చేయండి", "{day} को लागि जाँच गर्नुहोस्", "{day} खातिर चेक कर लीं", "Check for {day}"],
  all_there: ["Sab hai", "सब है", "ಎಲ್ಲಾ ಇದೆ", "అన్నీ ఉన్నాయి", "सबै छ", "सब बा", "Everything is there"],
  send_n: ["Bhej do · {n} cheez", "भेज दो · {n} चीज़", "ಕಳುಹಿಸಿ · {n} ಸಾಮಾನು", "పంపండి · {n} సామాన్లు", "पठाउनुहोस् · {n} सामान", "भेज दीं · {n} चीज", "Send · {n} items"],
  // No gendered verb: "aa sakte" is the polite "aap" form for anyone.
  cant_come: ["Nahi aa sakte? Chhutti batao", "नहीं आ सकते? छुट्टी बताओ", "ಬರಲು ಆಗುವುದಿಲ್ಲವೇ? ರಜೆ ತಿಳಿಸಿ", "రాలేరా? సెలవు చెప్పండి", "आउन सक्नुहुन्न? बिदा भन्नुहोस्", "ना आ सकेनी? छुट्टी बताईं", "Can't come? Tell them"],
  leave_seen: [
    "Ghar walon ko abhi dikh gaya. Badalna ho to ghar walon se baat kijiye.",
    "घर वालों को अभी दिख गया। बदलना हो तो घर वालों से बात कीजिए।",
    "ಮನೆಯವರಿಗೆ ಈಗಲೇ ಕಾಣಿಸುತ್ತದೆ. ಬದಲಾಯಿಸಬೇಕಾದರೆ ಮನೆಯವರ ಜೊತೆ ಮಾತಾಡಿ.",
    "ఇంటివాళ్లకు ఇప్పుడే కనిపిస్తుంది. మార్చాలంటే ఇంటివాళ్లతో మాట్లాడండి.",
    "घरका मान्छेले अहिल्यै देख्नुहुन्छ। बदल्नु परे घरका मान्छेसँग कुरा गर्नुहोस्।",
    "घर वालन के अबहीं लउक गइल। बदले के होखे त घर वालन से बात करीं।",
    "The family can see it now. To change it, talk to the family.",
  ],
  menu_changed_retry: ["Menu badal gaya. Dobara dekh lijiye.", "मेनू बदल गया। दोबारा देख लीजिए।", "ಮೆನು ಬದಲಾಗಿದೆ. ಮತ್ತೆ ನೋಡಿ.", "మెనూ మారింది. మళ్లీ చూడండి.", "मेनु फेरियो। फेरि हेर्नुहोस्।", "मेनू बदल गइल। फेर से देख लीं।", "The menu changed. Please look again."],

  // ---------- Chhutti ----------
  leave_title: ["Chhutti batao", "छुट्टी बताओ", "ರಜೆ ತಿಳಿಸಿ", "సెలవు చెప్పండి", "बिदा भन्नुहोस्", "छुट्टी बताईं", "Take a day off"],
  when: ["Kab?", "कब?", "ಯಾವಾಗ?", "ఎప్పుడు?", "कहिले?", "कब?", "When?"],
  where: ["Kahan?", "कहाँ?", "ಎಲ್ಲಿ?", "ఎక్కడ?", "कहाँ?", "कहाँ?", "Where?"],
  family_will_see: ["Ghar walon ko dikhega", "घर वालों को दिखेगा", "ಮನೆಯವರಿಗೆ ಕಾಣುತ್ತದೆ", "ఇంటి వాళ్లకు కనిపిస్తుంది", "घरकालाई देखिन्छ", "घर वाला के देखाई", "The family will see this"],
  send_leave: ["Chhutti bhej do", "छुट्टी भेज दो", "ರಜೆ ಕಳುಹಿಸಿ", "సెలవు పంపండి", "बिदा पठाउनुहोस्", "छुट्टी भेज दीं", "Send"],
  leave_sent: ["Chhutti bata di", "छुट्टी बता दी", "ರಜೆ ತಿಳಿಸಲಾಗಿದೆ", "సెలవు చెప్పాం", "बिदा भनियो", "छुट्टी बता दिहल गइल", "They have been told"],
  on_leave: ["Aap chhutti par hain", "आप छुट्टी पर हैं", "ನೀವು ರಜೆಯಲ್ಲಿದ್ದೀರಿ", "మీరు సెలవులో ఉన్నారు", "तपाईं बिदामा हुनुहुन्छ", "रउआ छुट्टी पर बानी", "You are on leave"],

  // ---------- Mere ghar ----------
  homes_count: ["{n} ghar", "{n} घर", "{n} ಮನೆ", "{n} ఇళ్లు", "{n} घर", "{n} घर", "{n} homes"],
  comes_at: ["{time} baje", "{time} बजे", "{time} ಗಂಟೆಗೆ", "{time} గంటలకు", "{time} बजे", "{time} बजे", "at {time}"],
  off_days: ["Chhutti: {days}", "छुट्टी: {days}", "ರಜೆ: {days}", "సెలవు: {days}", "बिदा: {days}", "छुट्टी: {days}", "Off: {days}"],
  added_you: [
    "{home} ne aapko Sorted par joda hai. Aapka number aur voice note sirf khane ke kaam ke liye rakhe jaate hain. Theek hai?",
    "{home} ने आपको Sorted पर जोड़ा है। आपका नंबर और वॉइस नोट सिर्फ़ खाने के काम के लिए रखे जाते हैं। ठीक है?",
    "{home} ನಿಮ್ಮನ್ನು Sorted ಗೆ ಸೇರಿಸಿದ್ದಾರೆ. ನಿಮ್ಮ ನಂಬರ್ ಮತ್ತು ವಾಯ್ಸ್ ನೋಟ್ ಅಡುಗೆ ಕೆಲಸಕ್ಕೆ ಮಾತ್ರ ಇಡಲಾಗುತ್ತದೆ. ಸರಿಯೇ?",
    "{home} మిమ్మల్ని Sorted లో చేర్చారు. మీ నంబర్, వాయిస్ నోట్ వంట పని కోసం మాత్రమే ఉంచుతాం. సరేనా?",
    "{home} ले तपाईंलाई Sorted मा जोडेको छ। तपाईंको नम्बर र भ्वाइस नोट खानाको कामको लागि मात्र राखिन्छ। ठीक छ?",
    "{home} रउआ के Sorted पर जोड़ले बा। रउआ नंबर आ वॉइस नोट खाली खाना के काम खातिर रखल जाला। ठीक बा?",
    "{home} added you on Sorted. Your number and voice notes are kept only for the cooking work. Is that okay?",
  ],
  yes: ["Haan", "हाँ", "ಹೌದು", "అవును", "हो", "हाँ", "Yes"],
  home_added: ["{home} jud gaya", "{home} जुड़ गया", "{home} ಸೇರಿತು", "{home} చేరింది", "{home} जोडियो", "{home} जुड़ गइल", "{home} added"],
  no: ["Nahi", "नहीं", "ಬೇಡ", "వద్దు", "होइन", "ना", "No"],
  add_home: ["Naya ghar jodna hai?", "नया घर जोड़ना है?", "ಹೊಸ ಮನೆ ಸೇರಿಸಬೇಕೇ?", "కొత్త ఇల్లు చేర్చాలా?", "नयाँ घर जोड्ने?", "नया घर जोड़े के बा?", "Adding another home?"],
  add_home_how: [
    "Ghar walon se kahiye ki Sorted app mein aapka number jodein. Phir woh ghar yahan dikhega.",
    "घर वालों से कहिए कि Sorted ऐप में आपका नंबर जोड़ें। फिर वह घर यहाँ दिखेगा।",
    "ಮನೆಯವರಿಗೆ Sorted ಆ್ಯಪ್‌ನಲ್ಲಿ ನಿಮ್ಮ ನಂಬರ್ ಸೇರಿಸಲು ಹೇಳಿ. ಆಮೇಲೆ ಆ ಮನೆ ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ.",
    "Sorted యాప్‌లో మీ నంబర్ చేర్చమని ఇంటి వాళ్లకు చెప్పండి. తర్వాత ఆ ఇల్లు ఇక్కడ కనిపిస్తుంది.",
    "घरकालाई Sorted एपमा तपाईंको नम्बर जोड्न भन्नुहोस्। त्यसपछि त्यो घर यहाँ देखिन्छ।",
    "घर वाला से कहीं कि Sorted ऐप में रउआ नंबर जोड़स। फेर ऊ घर इहाँ देखाई।",
    "Ask the family to add your number in the Sorted app. The home will then show here.",
  ],
  settings: ["Settings", "सेटिंग्स", "ಸೆಟ್ಟಿಂಗ್ಸ್", "సెట్టింగ్స్", "सेटिङ", "सेटिंग्स", "Settings"],

  // ---------- Hisaab ----------
  this_month: ["is mahine", "इस महीने", "ಈ ತಿಂಗಳು", "ఈ నెల", "यो महिना", "ई महीना", "this month"],
  days_worked: ["{n} din kaam", "{n} दिन काम", "{n} ದಿನ ಕೆಲಸ", "{n} రోజులు పని", "{n} दिन काम", "{n} दिन काम", "{n} days worked"],
  leave_days: ["{n} chhutti", "{n} छुट्टी", "{n} ರಜೆ", "{n} సెలవు", "{n} बिदा", "{n} छुट्टी", "{n} days off"],
  pay_not_set: ["Is ghar ne abhi tankhwah nahi likhi", "इस घर ने अभी तनख़्वाह नहीं लिखी", "ಈ ಮನೆ ಇನ್ನೂ ಸಂಬಳ ಬರೆದಿಲ್ಲ", "ఈ ఇల్లు ఇంకా జీతం రాయలేదు", "यो घरले अझै तलब लेखेको छैन", "ई घर अबहीं तनखाह नइखे लिखले", "This home hasn't entered your pay yet"],
  paid_by_upi: ["Ghar ne UPI se bheja", "घर ने UPI से भेजा", "ಮನೆಯವರು UPI ಮೂಲಕ ಕಳುಹಿಸಿದ್ದಾರೆ", "ఇంటి వాళ్లు UPI ద్వారా పంపారు", "घरले UPI बाट पठायो", "घर UPI से भेजलस", "The family paid by UPI"],
  paid_by_cash: ["Ghar ne cash diya", "घर ने कैश दिया", "ಮನೆಯವರು ನಗದು ಕೊಟ್ಟಿದ್ದಾರೆ", "ఇంటి వాళ్లు నగదు ఇచ్చారు", "घरले नगद दियो", "घर कैश दिहलस", "The family paid in cash"],
  not_paid_yet: ["Abhi nahi mila", "अभी नहीं मिला", "ಇನ್ನೂ ಸಿಕ್ಕಿಲ್ಲ", "ఇంకా అందలేదు", "अझै पाएको छैन", "अबहीं नइखे मिलल", "Not received yet"],
  got_it: ["Mil gaya", "मिल गया", "ಸಿಕ್ಕಿತು", "అందింది", "पाएँ", "मिल गइल", "Received"],
  got_it_q: ["Paisa mil gaya? Tick kijiye", "पैसा मिल गया? टिक कीजिए", "ಹಣ ಸಿಕ್ಕಿತೇ? ಟಿಕ್ ಮಾಡಿ", "డబ్బు అందిందా? టిక్ చేయండి", "पैसा पाउनुभयो? टिक गर्नुहोस्", "पइसा मिल गइल? टिक करीं", "Got the money? Tick it"],
  undo: ["Wapas lo", "वापस लो", "ಹಿಂತೆಗೆಯಿರಿ", "వెనక్కి తీసుకోండి", "फिर्ता लिनुहोस्", "वापस लीं", "Undo"],
  upi_title: ["Aapka UPI ID", "आपका UPI ID", "ನಿಮ್ಮ UPI ID", "మీ UPI ID", "तपाईंको UPI ID", "रउआ UPI ID", "Your UPI ID"],
  upi_why: [
    "Ghar wale isi par paise bhejenge.",
    "घर वाले इसी पर पैसे भेजेंगे।",
    "ಮನೆಯವರು ಇದಕ್ಕೇ ಹಣ ಕಳುಹಿಸುತ್ತಾರೆ.",
    "ఇంటి వాళ్లు దీనికే డబ్బు పంపుతారు.",
    "घरकाले यसैमा पैसा पठाउँछन्।",
    "घर वाला एही पर पइसा भेजिहें।",
    "Families send your pay to this.",
  ],
  upi_bad: ["UPI ID aisa hota hai: naam@bank", "UPI ID ऐसा होता है: naam@bank", "UPI ID ಹೀಗಿರುತ್ತದೆ: naam@bank", "UPI ID ఇలా ఉంటుంది: naam@bank", "UPI ID यस्तो हुन्छ: naam@bank", "UPI ID अइसन होला: naam@bank", "A UPI ID looks like name@bank"],
  save: ["Save karo", "सेव करो", "ಸೇವ್ ಮಾಡಿ", "సేవ్ చేయండి", "सेभ गर्नुहोस्", "सेव करीं", "Save"],
  saved: ["Save ho gaya", "सेव हो गया", "ಸೇವ್ ಆಯಿತು", "సేవ్ అయింది", "सेभ भयो", "सेव हो गइल", "Saved"],
  thanks_n: [
    "{home} se is mahine {n} thank-you aaye",
    "{home} से इस महीने {n} थैंक-यू आए",
    "ಈ ತಿಂಗಳು {home} ಇಂದ {n} ಧನ್ಯವಾದ ಬಂದಿವೆ",
    "ఈ నెల {home} నుంచి {n} ధన్యవాదాలు వచ్చాయి",
    "यो महिना {home} बाट {n} धन्यवाद आयो",
    "{home} से एह महीना {n} थैंक-यू आइल",
    "{n} thank-yous from {home} this month",
  ],
  loved_n: [
    "{dish} ko {n} thumbs up",
    "{dish} को {n} थम्स अप",
    "{dish} ಗೆ {n} ಮೆಚ್ಚುಗೆ",
    "{dish} కి {n} మెచ్చుకోళ్లు",
    "{dish} लाई {n} थम्स अप",
    "{dish} के {n} थम्स अप",
    "{dish}: {n} thumbs up",
  ],
  money_direct: [
    "Paise seedha ghar se aapko aate hain. Sorted paisa nahi rakhta.",
    "पैसे सीधा घर से आपको आते हैं। Sorted पैसा नहीं रखता।",
    "ಹಣ ನೇರವಾಗಿ ಮನೆಯವರಿಂದ ನಿಮಗೆ ಬರುತ್ತದೆ. Sorted ಹಣ ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ.",
    "డబ్బు నేరుగా ఇంటి వాళ్ల నుంచి మీకు వస్తుంది. Sorted డబ్బు ఉంచుకోదు.",
    "पैसा सिधै घरबाट तपाईंलाई आउँछ। Sorted ले पैसा राख्दैन।",
    "पइसा सीधा घर से रउआ लगे आवेला। Sorted पइसा ना रखेला।",
    "The money comes straight from each home to you. Sorted never holds it.",
  ],

  // ---------- Settings ----------
  read_aloud: ["Bol ke sunao", "बोल के सुनाओ", "ಓದಿ ಹೇಳಿ", "చదివి వినిపించు", "पढेर सुनाउनुहोस्", "बोल के सुनाईं", "Read aloud"],
  read_aloud_sub: ["Menu padh ke sunaye", "मेनू पढ़ के सुनाए", "ಮೆನು ಓದಿ ಹೇಳುತ್ತದೆ", "మెనూ చదివి వినిపిస్తుంది", "मेनु पढेर सुनाउँछ", "मेनू पढ़ के सुनाई", "Reads the menu out to you"],
  whatsapp_linked: ["WhatsApp juda hua", "WhatsApp जुड़ा हुआ", "WhatsApp ಸೇರಿದೆ", "WhatsApp కలిసి ఉంది", "WhatsApp जोडिएको छ", "WhatsApp जुड़ल बा", "WhatsApp linked"],
  sign_out: ["Logout", "लॉगआउट", "ಲಾಗೌಟ್", "లాగౌట్", "लगआउट", "लॉगआउट", "Log out"],
  sign_out_q: ["Logout karna hai?", "लॉगआउट करना है?", "ಲಾಗೌಟ್ ಮಾಡಬೇಕೇ?", "లాగౌట్ చేయాలా?", "लगआउट गर्ने?", "लॉगआउट करे के बा?", "Log out?"],
  sign_out_how: [
    "Wapas aane ke liye WhatsApp par Login bhejna hoga.",
    "वापस आने के लिए WhatsApp पर Login भेजना होगा।",
    "ಮತ್ತೆ ಬರಲು WhatsApp ನಲ್ಲಿ Login ಕಳುಹಿಸಬೇಕು.",
    "మళ్లీ రావాలంటే WhatsApp లో Login పంపాలి.",
    "फेरि आउन WhatsApp मा Login पठाउनुपर्छ।",
    "फेर से आवे खातिर WhatsApp पर Login भेजे के पड़ी।",
    "To come back, send Login on WhatsApp.",
  ],
  meal_not_found: ["Yeh khana nahi mila", "यह खाना नहीं मिला", "ಈ ಊಟ ಸಿಗಲಿಲ್ಲ", "ఈ భోజనం దొరకలేదు", "यो खाना भेटिएन", "ई खाना ना मिलल", "This meal wasn't found"],
  meal_not_found_how: [
    "Link purana ho sakta hai. Aaj ka kaam yahan dekhiye.",
    "लिंक पुराना हो सकता है। आज का काम यहाँ देखिए।",
    "ಲಿಂಕ್ ಹಳೆಯದಿರಬಹುದು. ಇಂದಿನ ಕೆಲಸ ಇಲ್ಲಿ ನೋಡಿ.",
    "లింక్ పాతది కావచ్చు. ఈరోజు పని ఇక్కడ చూడండి.",
    "लिंक पुरानो हुन सक्छ। आजको काम यहाँ हेर्नुहोस्।",
    "लिंक पुरान हो सकेला। आज के काम इहाँ देखीं।",
    "The link may be old. See today's cooking here.",
  ],
  hidden_n: ["{n} ghar chhupaye", "{n} घर छुपाए", "{n} ಮನೆ ಮರೆಮಾಡಲಾಗಿದೆ", "{n} ఇళ్లు దాచారు", "{n} घर लुकाइएको", "{n} घर छुपावल", "{n} hidden"],
  show_again: ["Dikhao", "दिखाओ", "ತೋರಿಸಿ", "చూపించు", "देखाउनुहोस्", "देखाईं", "Show"],
  error_generic: ["Kuch gadbad ho gayi. Dobara kijiye.", "कुछ गड़बड़ हो गई। दोबारा कीजिए।", "ಏನೋ ತಪ್ಪಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "ఏదో తప్పు జరిగింది. మళ్లీ ప్రయత్నించండి.", "केही गडबड भयो। फेरि गर्नुहोस्।", "कुछ गड़बड़ हो गइल। फेर से करीं।", "Something went wrong. Please try again."],
  offline: ["Internet nahi hai.", "इंटरनेट नहीं है।", "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ.", "ఇంటర్నెట్ లేదు.", "इन्टरनेट छैन।", "इंटरनेट नइखे।", "No internet right now."],
  // ---------- The big screens (cut-out look, 23 Dec) ----------
  aaj_what: ["Aaj kya banana hai?", "आज क्या बनाना है?", "ಇಂದು ಏನು ಅಡುಗೆ?", "ఈరోజు ఏమి వండాలి?", "आज के पकाउने?", "आज का बनावे के बा?", "What's cooking today?"],
  all_done_today: ["Aaj sab ban gaya", "आज सब बन गया", "ಇಂದು ಎಲ್ಲಾ ಆಯಿತು", "ఈరోజు అన్నీ అయిపోయాయి", "आज सबै बन्यो", "आज सब बन गइल", "All cooked today"],
  see_supplies: ["Saaman dekho", "सामान देखो", "ಸಾಮಾನು ನೋಡಿ", "సామాను చూడండి", "सामान हेर्नुहोस्", "सामान देखीं", "See what it needs"],
  open: ["Kholo", "खोलो", "ತೆರೆಯಿರಿ", "తెరవండి", "खोल्नुहोस्", "खोलीं", "Open"],
  tell_home_n: ["{home} ko batao · {n}", "{home} को बताओ · {n}", "{home} ಗೆ ತಿಳಿಸಿ · {n}", "{home} కి చెప్పండి · {n}", "{home} लाई भन्नुहोस् · {n}", "{home} के बताईं · {n}", "Tell {home} · {n}"],
  told_thanks: ["Bata diya. Shukriya!", "बता दिया। शुक्रिया!", "ತಿಳಿಸಲಾಗಿದೆ. ಧನ್ಯವಾದ!", "చెప్పేశాం. ధన్యవాదాలు!", "भनियो। धन्यवाद!", "बता दिहल गइल। धन्यवाद!", "Told. Thank you!"],
  told_items: ["{home} ko bata diya: {items}", "{home} को बता दिया: {items}", "{home} ಗೆ ತಿಳಿಸಲಾಗಿದೆ: {items}", "{home} కి చెప్పాం: {items}", "{home} लाई भनियो: {items}", "{home} के बता दिहल गइल: {items}", "{home} has been told: {items}"],
  told_all: ["{home} ko bata diya: sab hai", "{home} को बता दिया: सब है", "{home} ಗೆ ತಿಳಿಸಲಾಗಿದೆ: ಎಲ್ಲಾ ಇದೆ", "{home} కి చెప్పాం: అన్నీ ఉన్నాయి", "{home} लाई भनियो: सबै छ", "{home} के बता दिहल गइल: सब बा", "{home} has been told: everything is there"],
  ok: ["Theek hai", "ठीक है", "ಸರಿ", "సరే", "ठिक छ", "ठीक बा", "OK"],
  dish_done_q: ["{dish} ban gaya?", "{dish} बन गया?", "{dish} ಆಯಿತೇ?", "{dish} అయిపోయిందా?", "{dish} बन्यो?", "{dish} बन गइल?", "{dish} done?"],
  home_will_know: ["{home} ko pata chal jayega.", "{home} को पता चल जाएगा।", "{home} ಗೆ ತಿಳಿಯುತ್ತದೆ.", "{home} కి తెలుస్తుంది.", "{home} लाई थाहा हुन्छ।", "{home} के पता चल जाई।", "{home} will know."],
  yes_done: ["Haan, ban gaya", "हाँ, बन गया", "ಹೌದು, ಆಯಿತು", "అవును, అయిపోయింది", "हो, बन्यो", "हाँ, बन गइल", "Yes, it's done"],
  not_now: ["Abhi nahi", "अभी नहीं", "ಈಗ ಬೇಡ", "ఇప్పుడు కాదు", "अहिले होइन", "अबहीं ना", "Not now"],
  your_pay: ["Aapka hisaab.", "आपका हिसाब।", "ನಿಮ್ಮ ಲೆಕ್ಕ.", "మీ లెక్క.", "तपाईंको हिसाब।", "रउआ के हिसाब।", "Your pay."],
  from_home: ["{home} se", "{home} से", "{home} ಇಂದ", "{home} నుండి", "{home} बाट", "{home} से", "From {home}"],
  back: ["Peeche", "पीछे", "ಹಿಂದೆ", "వెనక్కి", "पछाडि", "पीछे", "Back"],
} satisfies Record<string, Phrase>;

export type CookWord = keyof typeof WORDS;
export const COOK_WORDS: Record<CookWord, Phrase> = WORDS;

/** A phrase in her language, with {placeholders} filled in. Falls back to Hinglish. */
export function say(lang: CookLanguage, word: CookWord, vars: Record<string, string | number> = {}): string {
  const i = COOK_LANGUAGES.indexOf(lang);
  const phrase = WORDS[word][i < 0 ? 0 : i] || WORDS[word][0];
  // "1 home", not "1 homes".
  const one = lang === "en" && Number(vars.n) === 1 ? phrase.replace(/\{n\} (people|(?:home|day|item|thank-you)s)\b/, (_, w: string) => `{n} ${w === "people" ? "person" : w.slice(0, -1)}`) : phrase;
  return one.replace(/\{(\w+)\}/g, (whole, k: string) => (k in vars ? String(vars[k]) : whole));
}

/** "aloo, gobi aur tamatar" in her language. */
export function listIn(lang: CookLanguage, names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${say(lang, "and")} ${names[names.length - 1]}`;
}

const SCRIPT: Partial<Record<CookLanguage, RegExp>> = {
  hi: /[\u0900-\u097F]/,
  ne: /[\u0900-\u097F]/,
  bho: /[\u0900-\u097F]/,
  kn: /[\u0C80-\u0CFF]/,
  te: /[\u0C00-\u0C7F]/,
};

/** The first of these names written in her language's script, if any. */
export function inScript(lang: CookLanguage, names: (string | null | undefined)[]): string | null {
  const re = SCRIPT[lang];
  if (!re) return null;
  return names.find((n): n is string => Boolean(n && re.test(n))) ?? null;
}
