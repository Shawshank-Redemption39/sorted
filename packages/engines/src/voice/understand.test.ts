// What cooks say, and what the engine must take from it. Each line: the note => its parts.
// Read against the real catalog, so a new item name that clashes with an everyday word fails here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { romanWord, understand, type Part } from "./understand.ts";

const items = (parse(readFileSync(new URL("../../../../catalog/items.yaml", import.meta.url), "utf8")) as { id: string; name: string; names: string[] }[]).map(({ id, name, names }) => ({ id, name, names }));

const brief = (p: Part): string =>
  p.k === "item" ? `${p.item_id} ${p.status}`
  : p.k === "thing" ? `? ${p.hint ?? p.words}`
  : p.k === "leave" ? `leave ${[...p.days.map((d) => ("add" in d ? `+${d.add}` : "weekday" in d ? `day${d.weekday}` : "date" in d ? `date${d.date}` : "range")), ...(p.span ? [`x${p.span}`] : [])].join(" ")}`
  : p.k === "cooked" ? `cooked${p.meal ? ` ${p.meal}` : ""}`
  : p.k;

const read = (t: string) => understand(t, items, ["sharma", "ghar"]).map(brief).join(", ");

const NOTES = `
paneer nahi hai => paneer out
bhaiya pyaz khatam ho gya => onion out
tamatar nhi h => tomato out
tmtr nhi h => tomato out
panner not der => paneer out
paneer kahin nahi mil raha fridge mein => paneer out
dabba khali hai chawal ka => rice out
bhindi aayi nahi abhi tak => okra out
tel khatam hone wala hai => cooking_oil low
bas do tamatar hai => tomato low
ek pyaz bacha hai => onion low
paneer itna nahi hai ki 4 log kha le => paneer low
tamatar khatam nahi hua, thoda hai => tomato low
pyaz sirf do bache hain, le aana => onion low
pyaaz le aana => onion out
2 kilo aloo aur 1 kilo pyaz mangwa do => potato out, onion out
bhindi nahi chahiye, bahut hai => okra plenty
doodh wala paneer nahi hai => paneer out
aloo hai par paneer nahi => potato have, paneer out
paneer hai, matar nahi hai => paneer have, green_peas out
tamatar aa gaya paneer nahi aaya => tomato bought, paneer out
paneer ke alawa sab hai => paneer out
sab hai bas paneer nahi hai => all_there, paneer out
have potato no onion => potato have, onion out
nahi tamatar hai paneer nahi hai => tomato have, paneer out
nahi nahi paneer hai => paneer have
gobi nahi hai aur matar bhi nahi => cauliflower out, green_peas out
paneer nahi hai aur woh hari wali cheez bhi => paneer out, ? green
garam masala aur ek aur cheez nahi hai => garam_masala out, ? cheez
mirchi nahi hai => ? chilli
dal khatam hai => ? dal
kaddu nahi hai => ? kaddu
ghar mein kuch nahi hai => ? all
pyaj oraa gail => onion out
peyaj sesh hoye geche => onion out
tel sampla => cooking_oil out
haan ji sab hai => all_there
kuch kam nahi hai => all_there
nahi sab hai => all_there
sab saman aa gaya => all_there
everything there madam => all_there
ruko dekh ke batati hoon => wait
pata nahi => wait
khana bana diya => cooked
khana pak gaya => cooked
lunch ban gaya dinner shaam ko => cooked lunch
abhi bana rahi hu => started
10 min mein ho jayega => not_yet
roti nahi banayi => tell
maine rajma ki jagah chole bana diya => tell
paneer nahi tha to aloo matar bana diya => tell
tamatar nahi the to maine dahi daal diya => tell
main aaj nahi aayi thi => tell
kal nahi aaungi => leave +1
kal nahi aunga => leave +1
kal aur parso nahi aaungi => leave +1 +2
3 din ki chhutti chahiye => leave x3
shukravaar ko nahi aaungi => leave day5
25 tarikh ko chhutti => leave date25
chhutti nahi hai kal aaungi => tell
chhutti cancel => tell
aaj late aaungi => tell
आज लेट आए हैं => tell
aaj aaungi => coming
aaj kya banau => menu
kitne log hai => amounts
rajma kaise banate hai => explain
bhindi bana doon kya => question
paneer kahan rakha hai => question
gas khatam ho gaya => tell
doodh phat gaya => tell
paneer se smell aa rahi hai => tell
padhna nahi aata mujhe => prefers
likhna nahi aata => prefers
bol ke batao => prefers
likh ke bhejo => prefers
bhi bhi bana jo gaya => tell
paneer nahi hai aur kal main nahi aaungi => paneer out, leave +1
khana ban gaya aur atta khatam ho gaya => cooked, atta out
paneer nahi hai, gas bhi khatam ho gaya => paneer out, tell
sharma atta khatam => atta out
पनीर नहीं है। => paneer out
टमाटर ख़त्म है और आटा कम है। => tomato out, atta low
आलू है पर पनीर नहीं है। => potato have, paneer out
हाँ जी। => yes
खाना बन गया। => cooked
कल नहीं आऊंगी। => leave +1
गैस खत्म हो गई है। => tell
वो हरी वाली चीज़ नहीं है। => ? green
समझ नहीं आया। => explain
only buy paneer => paneer out
want aloo => potato out
please buy milk and bread => milk out, bread out
i don't want paneer => paneer plenty
milk is not come => milk out
where is the atta => question
where is paneer? not in the fridge => paneer out
delivery has not come yet => tell
don't know, understand => explain
i didn't understand => explain
i understand => yes
sorry not understand, but pyaz i want => explain, onion out
today i will make rajma => makes
kal dosa banaungi => makes
today i will not make rajma => tell
chicken is less, bring more => chicken low
`.trim().split("\n").map((l) => l.split(" => ") as [string, string]);

describe("a cook's note, part by part", () => {
  it.each(NOTES)("%s", (note, parts) => expect(read(note)).toBe(parts));

  it("writes Hindi letters the way people type them", () => {
    expect(["पनीर", "टमाटर", "खत्म", "नहीं"].map(romanWord)).toEqual(["paneer", "tamaatar", "khatm", "naheen"]);
  });

  it("never drops a note silently: words it doesn't know go to the family", () => {
    for (const t of ["nal se pani tapak raha hai", "main kaam chhod rahi hoon", "zzz qqq"]) expect(read(t)).toBe("tell");
  });
});

const CHATTY = `
arre didi kya bataun aaj bus late mili, itni garmi hai, aur dekha to paneer hai hi nahi fridge mein => paneer out
arre didi kya bataun aaj bus late mili itni garmi hai bahar aur dekha to paneer hai hi nahi fridge mein => paneer out
अरे दीदी क्या बताऊं आज बस बहुत लेट मिली और देखा तो पनीर है ही नहीं फ्रिज में => paneer out
haan didi kaisi hain aap, main theek hoon, woh atta khatam ho gaya hai kal hi maine bola tha bhaiya ko => yes, atta out
nahi nahi didi paneer to hai maine galat dekha tha matar nahi hai => paneer have, green_peas out
didi beti ki tabiyat kharab hai to kal main nahi aa paungi parso pakka aa jaungi => leave +1
sab rakha hai aloo bhi hai gobhi bhi hai kuch chahiye nahi => all_there, potato have, cauliflower plenty
haan sab hai tension mat lo main bana dungi => all_there
सब सामान है, कोई दिक्कत नहीं है => all_there
pyaz mehnge ho gaye hain bazaar mein par ghar mein do hi pyaz bache hain => onion low
paneer to mehnga hai par hai nahi ghar mein => paneer out
kal behen aayi thi gaon se to main late ho gayi khana bana diya hai maine dekh lijiyega => cooked
bana diya sab, rajma achha bana hai, chawal bhi ho gaya, main nikal rahi hoon => cooked
abhi to sabzi kaat rahi hoon, thoda time lagega => started, not_yet
तेल का पैकेट तो खुला हुआ है पर उसमें ज़्यादा नहीं बचा, दो दिन चलेगा बस => cooking_oil low
राजमा तो भिगोया नहीं था मैंने, तो रात को कैसे बनेगा? => tell, question
kal wali dal bachi hai, uska kya karna hai => tell, question
namaste didi, kaisi hain aap, main abhi pahunchi hoon, dekh ke batati hoon => menu, wait
tension mat lo => chat
aap log kal bahar ja rahe ho => tell
baarish mein bheeg gayi aaj late ho jayega khana => tell
bahar barish ho rahi hai main late aaungi => tell
achha tamatar aur adrak dono khatam hain => tomato out, ginger out
chawal dekh lijiye kam hai shayad => rice low
raat ko neend nahi aayi didi, sab hai => all_there
abhi khana nahi bana, thoda ruk jao => not_yet, wait
beta kaisa hai aapka, aur didi hari mirch nahi hai => green_chilli out
main keh rahi hoon na sab hai, aap befikar raho => all_there
haan samajh gayi => yes
samajh nahi aaya => explain
paneer bahut hai mat lana => paneer plenty
aloo mat lana => potato plenty
tamatar khatam hai kya aap mangwa doge => tomato out, question
paneer khatam ho gaya kab aayega => paneer out, question
paneer nahi hai kya => question
paneer ki zaroorat nahi hai => tell
aaj nahi kal aaungi => leave +0
kuch kami nahi hai => all_there
everything is there but no coriander => all_there, coriander_leaves out
mosaru khali => curd out
namak mat dalna => tell
aaj chhutti nahi hai => tell
nahi aaj chutti hai => leave +0
not on leave today => tell
paneer nahi hai kya karu didi => paneer out, question
Monday se Wednesday tak chhutti => leave range
25 se 28 tak nahi aaungi => leave range
udya yenar nahi => leave +1
tamatar illa => tomato out
पनीर संपला => paneer out
garmi hai AC chala do => tell
bachche ka exam hai kal isliye thoda jaldi jaungi => tell, tell
mere paise abhi tak nahi mile aur jeera bhi khatam hai => tell, jeera out
`.trim().split("\n").map((l) => l.split(" => ") as [string, string]);

describe("a cook who is chatting: the useful part is found, the talk is left out", () => {
  it.each(CHATTY)("%s", (note, parts) => expect(read(note)).toBe(parts));
});

const ONCE_WRONG = `
moong dal nahi hai => moong_dal out
peeli moong dal khatam => moong_dal out
hari moong dal nahi hai => chilka_moong out
urad dal khatam => urad_dal out
padh nahi sakti => prefers
i can't read => prefers
mujhe english nahi aati => prefers
hindi nahi aati => tell
i can't see it => tell
kal nahi aa sakti => leave +1
can't come today => leave +0
kitne paise milenge => question
mandir ja rahi hoon => tell
link nahi khul raha => tell
bhabhi nahi hai => tell
paneer nahi milega => paneer out
not coming friday and saturday => leave day5 day6
friday aur saturday nahi aaungi => leave day5 day6
`.trim().split("\n").map((l) => l.split(" => ") as [string, string]);

describe("notes a tester found read wrongly", () => {
  it.each(ONCE_WRONG)("%s", (note, parts) => expect(read(note)).toBe(parts));
  it("whatever order the items come in", () => {
    expect(understand("moong dal nahi hai", [...items].reverse())).toMatchObject([{ k: "item", item_id: "moong_dal" }]);
  });
});
