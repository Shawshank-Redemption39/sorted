// The daily conversation with Rekha, as stories: the Sharma home from the build spec.
import { describe, expect, it } from "vitest";
import { LOGIN_LINK_SLOT, decideCook, parseCook, spokenName, sweepHome, type CookInput, type OpenQuestion } from "./cook.ts";
import { readNote } from "../voice/ruleReader.ts";
import { at, D, DISHES, meal, row, sharma } from "../meals/fixtures.ts";
import type { HomeFacts } from "../../../shared/src/index.ts";

const ITEMS = Object.values(DISHES).flatMap((d) => d.ingredients.map((i) => ({ id: i.item_id!, name: i.name, names: i.names })));

function say(text: string, f: HomeFacts | HomeFacts[], now: Date, open: OpenQuestion | null = null, extra: Partial<CookInput> = {}) {
  const homes = Array.isArray(f) ? f : [f];
  return decideCook({
    cook: { id: "C1" },
    homes,
    open,
    last_home: null,
    text,
    now,
    reading: readNote(text, ITEMS, ["sharma", "ghar"]),
    ai_reading: null,
    ai_available: false,
    ...extra,
  });
}

/** Her "Haan ji" to the read-back of what she said is missing. */
function haan(d: { question: unknown }, f: HomeFacts, now: Date) {
  expect(d.question).toMatchObject({ type: "confirm_missing" });
  return say("Haan ji", f, now, d.question as OpenQuestion);
}

// Wednesday 16 Dec: today lunch aloo gobi, dinner rajma. Thursday: matar paneer + roti, dinner rajma + jeera rice.
const week = () => [
  meal(D(16), "lunch", ["aloo_gobi"]),
  meal(D(16), "dinner", ["rajma"]),
  meal(D(17), "lunch", ["matar_paneer", "roti"]),
  meal(D(17), "dinner", ["rajma", "jeera_rice"]),
];

describe("her words", () => {
  it("knows the buttons and short replies", () => {
    expect(parseCook("Sab hai").kind).toBe("all_there");
    expect(parseCook("Kuch kam hai").kind).toBe("something_missing");
    expect(parseCook("Shuru").kind).toBe("started");
    expect(parseCook("ho gaya").kind).toBe("cooked");
    expect(parseCook("Kal chhutti")).toEqual({ kind: "leave", when: "tomorrow" });
    expect(parseCook("aaj chutti hai")).toEqual({ kind: "leave", when: "today" });
  });

  it("uses the cook's word for each item", () => {
    expect(DISHES.matar_paneer!.ingredients.map(spokenName)).toEqual(["paneer", "matar", "tamatar"]);
    expect(spokenName(DISHES.roti!.ingredients[0]!)).toBe("atta");
  });
});

describe("a visit", () => {
  it("she sends the home's name: one message with today's and tomorrow's food, every ingredient, and one check for both", () => {
    const d = say("Sharma", sharma(week()), at(16, "10:32"));
    expect(d.replies.map((r) => r.body)).toEqual([
      [
        "Namaste ji! *Sharma ghar*",
        "",
        "*Aaj lunch* (4 log):",
        "Aloo gobi: 3 aloo, 1 gobi",
        "",
        "*Aaj dinner* (4 log):",
        "Rajma: 1 cup rajma, 2 pyaz, 2 tamatar",
        "",
        "*Kal lunch ke liye* (Guruvaar, 4 log):",
        "Matar paneer: 250 g paneer, 250 g matar, 2 tamatar",
        "Roti: 12",
        "",
        "*Kal dinner ke liye* (Guruvaar, 4 log):",
        "Rajma: 1 cup rajma, 2 pyaz, 2 tamatar",
        "Jeera rice: 1½ cup chawal",
        "",
        "Aaj aur kal ka sab saamaan ghar mein hai?",
      ].join("\n"),
    ]);
    expect(d.replies[0]!.buttons).toEqual(["Haan ji", "Kuch kam hai"]);
    expect(d.actions.map((a) => a.type)).toEqual(["last_home", "menu_given", "event", "check_sent"]);
    expect(d.question).toMatchObject({ type: "check", date: D(17), today: { date: D(16) } });
  });

  it("tomorrow's food the family already checked is still named, without asking her to check it", () => {
    const kal = { ...meal(D(17), "dinner", ["rajma"]), picked_at: "2026-12-16T04:00:00Z", checked_at: "2026-12-16T05:00:00Z", checked_by: "family" as const };
    const f = sharma([kal], [], { schedule: { arrives_at: "10:30", days_off: ["sun"], leave_dates: [], meals: ["dinner"] } } as Partial<HomeFacts>);
    const d = say("Sharma", f, at(16, "11:25"));
    expect(d.replies[0]!.body).toContain("*Aaj dinner* abhi tay nahi hua");
    expect(d.replies[0]!.body).toContain("*Kal dinner* (Guruvaar): Rajma. Ghar walon ne saamaan dekh liya hai.");
    expect(d.replies[0]!.buttons).toBeUndefined();
    expect(d.question).toBeNull();
  });

  it("amounts follow the people eating, guests included", () => {
    const f = sharma([meal(D(16), "lunch", ["rajma", "roti"], { people: 6 })]);
    expect(say("Sharma", f, at(16, "10:32")).replies[0]!.body).toContain("*Aaj lunch* (6 log):\nRajma: 1½ cup rajma, 3 pyaz, 3 tamatar\nRoti: 18");
  });

  it("a cook who comes twice gets lunch in the morning and dinner in the evening", () => {
    const f = sharma(week(), [], { schedule: { arrives_at: "10:30", second_arrives_at: "18:30", days_off: ["sun"], leave_dates: [], meals: ["lunch", "dinner"] } });
    const morning = say("Sharma", f, at(16, "10:32")).replies[0]!.body;
    expect(morning).toContain("*Aaj lunch*");
    expect(morning).toContain("*Kal lunch ke liye*");
    expect(morning).not.toContain("dinner");
    const evening = say("Sharma", f, at(16, "18:35"));
    expect(evening.replies[0]!.body).toContain("*Aaj dinner* (4 log):\nRajma: 1 cup rajma, 2 pyaz, 2 tamatar");
    expect(evening.replies[0]!.body).toContain("*Kal dinner ke liye* (Guruvaar, 4 log):");
    expect(evening.replies[0]!.body).not.toContain("lunch");
    // Dinner's things are needed by the evening visit, not the morning one.
    const done = haan(say("Paneer nahi hai, rajma thoda hai", f, at(16, "18:36"), evening.question as OpenQuestion), f, at(16, "18:37"));
    expect(done.actions.find((a) => a.type === "check_answer")).toMatchObject({ needed_by: at(17, "18:30").toISOString() });
  });

  it("'Haan ji' checks today and tomorrow with nothing missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const d = say("Haan ji", f, at(16, "10:34"), q);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: bahut accha, shukriya ji!");
    expect(say("Sab hai", f, at(16, "10:34"), q).actions[0]).toMatchObject({ type: "check_answer", missing: [] });
    expect(d.actions[0]).toMatchObject({ type: "check_answer", date: D(17), missing: [] });
    expect(d.actions[1]).toMatchObject({ type: "event", title: "Rekha checked today's and Thursday's food", body: "Everything is at home." });
    expect(d.question).toBeNull();
  });

  it("what she says is missing is read back once; her Haan sends each thing for the day that needs it first", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    // Paneer is for Thursday's lunch; rajma is in today's dinner and Thursday's.
    const ask = say("Paneer nahi hai, rajma thoda hai", f, at(16, "10:35"), q);
    expect(ask.replies[0]!.body).toBe("*Sharma ghar*: Aaj: rajma kam. Kal ke liye: paneer nahi. Sahi hai ji?");
    expect(ask.replies[0]!.buttons).toEqual(["Haan ji", "Nahi"]);
    expect(ask.actions).toEqual([]);
    const done = haan(ask, f, at(16, "10:36"));
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: paneer aur rajma (kam) ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!");
    expect(done.replies[0]!.buttons).toBeUndefined();
    expect(done.question).toBeNull();
    expect(done.actions[0]).toEqual({ type: "report_missing", household_id: "H1", date: D(16), missing: [{ item_id: "rajma", name: "Rajma", status: "low", for_meals: ["dinner"] }] });
    expect(done.actions[1]).toMatchObject({ type: "check_answer", date: D(17), needed_by: at(17, "10:30").toISOString(), missing: [{ item_id: "paneer", name: "Paneer", status: "out", for_meals: ["lunch"] }] });
    expect(done.actions[2]).toMatchObject({ title: "Rekha checked today's and Thursday's food", body: "Needed today: Rajma (running low). Needed for Thursday: Paneer. Buy by Thu 10:30 AM. Approve it on Home and it goes into the Zepto cart." });
  });

  it("'Kuch kam hai' asks what, and a bare list means those are missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    expect(ask.replies[0]!.body).toBe("*Sharma ghar*: koi baat nahi. Kya kam hai? *Saamaan chuniye* dabakar ek-ek karke chuniye, ya sab ek saath likh / bol dijiye (jaise: paneer, tamatar, pyaz).");
    const read = say("paneer aur matar", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: paneer nahi, matar nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "10:35"));
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: paneer aur matar ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "check_answer", date: D(17) });
  });

  it("'Nahi' to the read-back asks again, and more things while it waits are read back together", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("paneer nahi hai", f, at(16, "10:33"), q);
    const no = say("Nahi", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("*Sharma ghar*: koi baat nahi, phir se bata dijiye kya kam hai.");
    expect(no.actions).toEqual([]);
    expect(no.question).toMatchObject({ type: "what_missing" });
    const more = say("atta bhi nahi hai", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(more.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: paneer nahi, atta nahi. Sahi hai ji?");
    expect(more.actions).toEqual([]);
  });

  it("a voice note the bot can't match is read back first; Haan sends her words to the family, Nahi asks again", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    const heard = say("Eben, khaay, nu. Eben, nu.", f, at(16, "10:34"), ask.question as OpenQuestion, { voice: true });
    expect(heard.replies[0]!.body).toBe('*Sharma ghar*: maine yeh suna: "Eben, khaay, nu. Eben, nu.". Yeh ghar walon ko bhej doon?');
    expect(heard.replies[0]!.buttons).toEqual(["Haan ji", "Nahi"]);
    expect(heard.actions).toEqual([]);
    const no = say("Nahi", f, at(16, "10:35"), heard.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("*Sharma ghar*: koi baat nahi. Phir se bol dijiye, ya likh kar bata dijiye.");
    expect(no.actions).toEqual([]);
    expect(no.question).toMatchObject({ type: "what_missing" });
    const yes = say("Haan ji", f, at(16, "10:35"), heard.question as OpenQuestion);
    expect(yes.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya hai.");
    expect(yes.actions[0]).toMatchObject({ type: "event", kind: "cook_note", body: "“Eben, khaay, nu. Eben, nu.”" });
  });

  it("an answer to a read-back still works", () => {
    const f = sharma(week());
    const old: OpenQuestion = { type: "confirm_missing", household_id: "H1", date: D(17), meal_ids: [], missing: [{ item_id: "paneer", name: "Paneer", status: "out" }], expires_at: at(16, "13:00").toISOString() };
    expect(say("Haan ji", f, at(16, "10:36"), old).actions[0]).toMatchObject({ type: "check_answer", date: D(17) });
    expect(say("Nahi", f, at(16, "10:36"), old).question).toMatchObject({ type: "what_missing" });
  });

  it("with nothing picked for tomorrow, today's things are still checked", () => {
    const f = sharma(week().slice(0, 2));
    const d = say("Sharma", f, at(16, "10:32"));
    expect(d.replies[0]!.body).toContain("*Kal lunch* abhi tay nahi hua. Ghar wale tay karenge to yahin bata denge.");
    expect(d.replies[0]!.body.endsWith("Aaj ka sab saamaan ghar mein hai?")).toBe(true);
    const done = haan(say("aloo nahi hai", f, at(16, "10:33"), d.question as OpenQuestion), f, at(16, "10:34"));
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
    expect(done.actions.some((a) => a.type === "check_answer")).toBe(false);
  });

  it("tells her what came for today, and what has not", () => {
    const f = sharma(week(), [row("Potato", "potato", D(16), ["lunch"], { bought_at: at(15, "18:00").toISOString() }), row("Rajma", "rajma", D(16), ["dinner"])]);
    expect(say("Sharma", f, at(16, "10:32")).replies[0]!.body).toContain("Rajma: 1 cup rajma, 2 pyaz, 2 tamatar\nPotato aa gaya hai.\nRajma abhi nahi aaya.");
  });

  it("nothing picked for tomorrow: she is told, and the family gets 30 minutes", () => {
    const d = say("Sharma", sharma(week().slice(0, 2)), at(16, "10:32"));
    expect(d.replies[0]!.body).toContain("*Kal lunch* abhi tay nahi hua. Ghar wale tay karenge to yahin bata denge.");
    expect(d.actions.at(-1)).toMatchObject({ type: "event", title: "Rekha is here now", body: "Pick Thursday's food in the next 30 minutes and they can check it before leaving." });
  });

  it("nothing picked for today or tomorrow: no question", () => {
    const d = say("Sharma", sharma([]), at(16, "10:32"));
    expect(d.replies[0]!.buttons).toBeUndefined();
    expect(d.question).toBeNull();
  });

  it("on Saturday she checks Monday, because Sunday is her day off", () => {
    const f = sharma([meal(D(21), "lunch", ["rajma"])]);
    const d = say("Sharma", f, at(19, "10:31"));
    expect(d.replies[0]!.body).toContain("*Somvaar lunch ke liye* (4 log):\nRajma: 1 cup rajma");
  });

  it("a family dish with no ingredient list gets one line", () => {
    const f = sharma([meal(D(17), "lunch", ["kadhi"])]);
    expect(say("Sharma", f, at(16, "10:31")).replies[0]!.body).toContain("*Kal lunch ke liye* (Guruvaar, 4 log):\nNani's kadhi\n");
  });
});

describe("cooking", () => {
  it("Shuru locks today's meals, Ho gaya closes them", () => {
    const f = sharma(week(), [], { last_cook_message_at: at(16, "10:32").toISOString() });
    const s = say("Shuru", f, at(16, "11:50"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(s.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji.");
    expect(s.actions[0]).toMatchObject({ type: "started" });
    expect(s.question).toBe("keep");
    const h = say("Ho gaya", f, at(16, "13:00"));
    expect(h.replies[0]!.body).toBe("*Sharma ghar*: bahut shukriya ji!");
    expect(h.actions[0]).toMatchObject({ type: "cooked" });
  });

  it("'Kuch khatam' during the day is read back, then goes on today's list", () => {
    const f = sharma(week());
    const ask = say("Kuch khatam", f, at(16, "11:00"));
    const read = say("tamatar khatam", f, at(16, "11:01"), ask.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "11:02"));
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: tamatar ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
  });

  it("something only the next day needs goes on the list for that day", () => {
    const f = sharma(week());
    const read = say("atta khatam ho gaya", f, at(16, "11:01"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: atta nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "11:02"));
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(17), missing: [{ item_id: "atta", for_meals: ["lunch"] }] });
    expect(done.actions[1]).toMatchObject({ body: "Needed for Thursday: Wheat flour (atta). Approve it on Home and it goes into the Zepto cart." });
  });
});

describe("leave", () => {
  it("'Kal chhutti' is confirmed, then every home is told", () => {
    const f = sharma(week());
    const q = say("Kal chhutti", f, at(16, "12:00"));
    expect(q.replies[0]!.body).toBe("Kal chhutti? Sharma ghar ko bata dein?");
    const d = say("Haan", f, at(16, "12:01"), q.question as OpenQuestion);
    expect(d.actions[0]).toEqual({ type: "leave", household_ids: ["H1"], date: D(17) });
    expect(d.actions[1]).toMatchObject({ title: "Rekha won't come on Thursday" });
  });
});

describe("first time and strangers", () => {
  it("a number no family added is told how to join", () => {
    const d = decideCook({ cook: null, homes: [], open: null, last_home: null, text: "hi", now: at(16, "10:00"), reading: readNote("hi", []), ai_reading: null, ai_available: false });
    expect(d.replies[0]!.body).toContain("abhi kisi ghar se juda nahi hai");
  });

  const noHaan = (f: HomeFacts): HomeFacts => ({ ...f, cook: { ...f.cook!, consent_at: null } });

  it("her first message gets the consent text in her words; Haan then gives the menu", () => {
    const f = noHaan(sharma(week()));
    const first = say("Sharma", f, at(16, "10:31"));
    expect(first.replies[0]!.body).toContain("sirf khane ke kaam ke liye");
    expect(first.replies[0]!.body).toMatch(/^Namaste ji! Main Sorted hoon\./); // no name: each home calls her its own way
    expect(first.question).toMatchObject({ type: "consent" });
    const yes = say("Haan", f, at(16, "10:32"), first.question as OpenQuestion);
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H1"] });
    expect(yes.replies).toHaveLength(2); // thank you, then the visit in one message
  });

  it("her first message is Login (from the app): Haan then sends the link she asked for", () => {
    const f = noHaan(sharma(week()));
    const first = say("Login", f, at(16, "10:31"));
    expect(first.replies[0]!.body).toContain("sirf khane ke kaam ke liye");
    expect(first.actions).toEqual([]); // no link before her Haan
    expect(first.question).toMatchObject({ type: "consent", then_login: true });
    const yes = say("Haan", f, at(16, "10:32"), first.question as OpenQuestion);
    expect(yes.actions).toEqual([{ type: "consent", household_ids: ["H1"] }, { type: "login_link" }]);
    expect(yes.replies.map((r) => r.body).join("\n")).toContain(LOGIN_LINK_SLOT);
    expect(yes.replies.every((r) => r.household_id === null)).toBe(true);
  });

  it("a home that adds her later gets nothing until she says Haan for it", () => {
    const mehta: HomeFacts = noHaan({ ...sharma([meal(D(16), "dinner", ["rajma"])]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] } });
    const homes = [sharma(week()), mehta];
    // Her usual home works as before, and Mehta isn't mentioned.
    const usual = say("Sharma", homes, at(16, "10:31"));
    expect(usual.household_id).toBe("H1");
    expect(usual.replies.map((r) => r.body).join(" ")).not.toContain("Mehta");
    // Leave goes only to homes she said Haan for.
    const leave = say("kal chhutti", homes, at(16, "12:00"));
    expect(leave.question).toMatchObject({ type: "confirm_leave", household_ids: ["H1"] });
    // She names Mehta: asked first, about Mehta only.
    const ask = say("Mehta", homes, at(16, "16:01"));
    expect(ask.replies[0]!.body).toContain("*Mehta ghar* ne bhi aapko Sorted par joda hai");
    expect(ask.actions).toEqual([]);
    expect(ask.question).toMatchObject({ type: "consent", household_ids: ["H2"] });
    // She was talking about Sharma a minute ago: her Haan for Mehta still gets Mehta's visit, not Sharma's.
    const yes = say("Haan", homes, at(16, "16:02"), ask.question as OpenQuestion, { last_home: { household_id: "H1", at: at(16, "16:00").toISOString() } });
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H2"] });
    expect(yes.household_id).toBe("H2");
    expect(yes.replies.slice(1).map((r) => r.body).join(" ")).toContain("*Mehta ghar*");
    expect(yes.replies.slice(1).map((r) => r.body).join(" ")).not.toContain("Sharma");
    const no = say("Nahi", homes, at(16, "16:02"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("Theek hai ji. Mehta ghar ko kuch nahi bataya jayega.");
    expect(no.actions).toEqual([]);
  });

  it("two homes: the name decides, otherwise she picks by number", () => {
    const mehta: HomeFacts = { ...sharma([]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] } };
    const d = say("Mehta", [sharma(week()), mehta], at(16, "10:30"));
    expect(d.household_id).toBe("H2");
    const ask = say("menu", [sharma(week()), mehta], at(16, "14:00"));
    expect(ask.replies[0]!.body).toBe("Namaste ji! Kaun sa ghar? Ghar ka naam likh dijiye (ya number):\n1. Sharma ghar\n2. Mehta ghar");
    const pick = say("1", [sharma(week()), mehta], at(16, "14:01"), ask.question as OpenQuestion);
    expect(pick.household_id).toBe("H1");
    // At Mehta's usual time, "hi" still asks: a home is never guessed from the clock.
    expect(say("hi", [sharma(week()), mehta], at(16, "16:02")).question).toMatchObject({ type: "which_home" });
  });

  it("one home at a time: naming the other home closes the first, and the other home waits meanwhile", () => {
    const mehta: HomeFacts = { ...sharma([meal(D(17), "dinner", ["rajma"], { picked_at: at(16, "16:05").toISOString() })]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] }, last_cook_message_at: at(16, "16:00").toISOString() };
    const homes = [sharma(week()), mehta];
    const d = say("Mehta", homes, at(16, "16:01"), null, { last_home: { household_id: "H1", at: at(16, "15:58").toISOString() } });
    expect(d.replies[0]!.body).toBe("*Sharma* ki baat band. Ab sirf *Mehta* ki baat:");
    expect(d.household_id).toBe("H2");
    // While she is talking about Sharma, a new pick in Mehta is not sent to her.
    const quiet = sweepHome(mehta, null, at(16, "16:06"), { household_id: "H1", at: at(16, "16:04").toISOString() });
    expect(quiet.replies).toEqual([]);
    expect(sweepHome(mehta, null, at(16, "16:06"), { household_id: "H2", at: at(16, "16:04").toISOString() }).replies.length).toBeGreaterThan(0);
  });
});

describe("a new home named almost like an older one", () => {
  const home = (id: string, name: string, agreed: boolean) => {
    const f = sharma(week());
    return { ...f, household: { ...f.household, id, name }, cook: { ...f.cook!, consent_at: agreed ? "2026-12-01T05:00:00Z" : null } } as HomeFacts;
  };
  const old = home("OLD", "Test 3397", true);
  const now = at(16, "10:32");
  const extra = { last_home: { household_id: "OLD", at: at(16, "10:20").toISOString() } };

  it("asks for her Haan for the new one, and says nothing of the older one's food", () => {
    const d = say("test-3397", [old, home("NEW", "test-3397", false)], now, null, extra);
    expect(d.replies).toHaveLength(1);
    expect(d.replies[0]!.body).toContain("*test-3397*");
    expect(d.replies[0]!.body).not.toContain("Aloo gobi");
    expect(d.question).toMatchObject({ type: "consent", household_ids: ["NEW"] });
  });

  it("the screenshot of 22 December: 'Test-3397' isn't linked to her number, so it says so and never opens Test home", () => {
    const homes = [home("TEST", "Test home", true), home("EDEN", "Eden", true)];
    const d = say("Test-3397", homes, now, null, { last_home: { household_id: "TEST", at: at(16, "10:20").toISOString() } });
    expect(d.replies.map((r) => r.body)).toEqual([
      "*Test-3397* aapke number se juda nahi hai. Ghar walon se kahiye ki app mein aapka yeh number jod dein.\n\nKaun sa ghar? Ghar ka naam likh dijiye (ya number):\n1. Test home\n2. Eden",
    ]);
    expect(d.actions).toEqual([]);
    expect(d.household_id).toBeNull();
  });

  it("two new homes with that name, neither agreed yet: asks which, never Test home's food", () => {
    const homes = [home("TEST", "Test home", true), home("A", "Test 3397", false), home("B", "test-3397", false)];
    expect(say("Test 3397 ghar", homes, now).question).toMatchObject({ type: "which_home", options: [{ household_id: "A" }, { household_id: "B" }] });
  });

  it("asks which one when the name fits both, and her number opens that one", () => {
    const homes = [old, home("NEW", "test-3397", false)];
    const d = say("test 3397 ka menu", homes, now, null, extra);
    expect(d.actions).toEqual([]);
    expect(d.replies[0]!.body).toContain("1. Test 3397\n2. test-3397");
    expect(d.replies[0]!.body).not.toContain("Aloo gobi");
    expect(say("2", homes, now, d.question as OpenQuestion, extra).question).toMatchObject({ type: "consent", household_ids: ["NEW"] });
    expect(say("1", homes, now, d.question as OpenQuestion, extra).household_id).toBe("OLD");
  });

  it("the same once she has said Haan for both", () => {
    const homes = [old, home("NEW", "test-3397", true)];
    expect(say("test-3397", homes, now, null, extra).household_id).toBe("NEW");
    const d = say("test 3397 ka menu", homes, now, null, extra);
    expect(d.question).toMatchObject({ type: "which_home" });
    expect(say("2", homes, now, d.question as OpenQuestion, extra).household_id).toBe("NEW");
  });
});

describe("between her messages", () => {
  it("a pick made while she is still here is sent to her to check", () => {
    const f = sharma([...week().slice(0, 2), meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "10:45").toISOString() })], [], { last_cook_message_at: at(16, "10:32").toISOString() });
    const s = sweepHome(f, null, at(16, "10:46"), { household_id: "H1", at: at(16, "10:32").toISOString() });
    expect(s.replies[0]!.body).toContain("*Kal lunch ke liye* (Guruvaar, 4 log):\nMatar paneer: 250 g paneer, 250 g matar");
    expect(s.question).toMatchObject({ type: "check" });
  });

  it("a home she hasn't opened by name says nothing, even with a new pick", () => {
    const f = sharma([...week().slice(0, 2), meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "10:45").toISOString() })], [], { last_cook_message_at: at(16, "10:32").toISOString() });
    expect(sweepHome(f, null, at(16, "10:46")).replies).toEqual([]);
  });

  it("nothing is sent once she has left", () => {
    const f = sharma([meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "15:00").toISOString() })], [], { last_cook_message_at: at(16, "10:32").toISOString() });
    expect(sweepHome(f, null, at(16, "15:01")).replies).toEqual([]);
  });

  it("a change to today's menu reaches her once, after two quiet minutes", () => {
    const m = meal(D(16), "lunch", ["rajma"], { with_cook_at: at(16, "10:31").toISOString(), menu_sent_at: at(16, "10:31").toISOString(), picked_at: at(16, "10:40").toISOString() });
    const f = sharma([m]);
    expect(sweepHome(f, null, at(16, "10:41"), { household_id: "H1", at: at(16, "10:31").toISOString() }).replies).toEqual([]);
    expect(sweepHome(f, null, at(16, "10:42"), { household_id: "H1", at: at(16, "10:31").toISOString() }).replies[0]!.body).toBe("*Sharma ghar*: maaf kijiye, aaj ka menu badla hai.\n\n*Aaj lunch* (4 log):\nRajma: 1 cup rajma, 2 pyaz, 2 tamatar");
  });
});

describe("small replies, and words Sorted can't read", () => {
  const visit = () => say("Sharma", sharma(week()), at(16, "10:32"));

  it("'thank you', 'ok' or 👍 with nothing waiting gets a short thanks, not the menu again", () => {
    const f = sharma(week());
    for (const t of ["thank you", "ok", "👍", "haan", "shukriya"]) {
      const d = say(t, f, at(16, "14:00"));
      expect(d.replies.map((r) => r.body)).toEqual(["*Sharma ghar*: shukriya ji 🙏"]);
      expect(d.actions).toEqual([]);
    }
  });

  it("a thank-you while the check waits asks the check again; it never answers it", () => {
    const q = visit().question as OpenQuestion;
    const d = say("thank you", sharma(week()), at(16, "10:33"), q);
    expect(d.replies[0]).toEqual({ household_id: "H1", body: "*Sharma ghar*: aaj aur kal ka sab saamaan ghar mein hai?", buttons: ["Haan ji", "Kuch kam hai"] });
    expect(d.actions).toEqual([]);
    expect(d.question).toBe("keep");
  });

  it("a sentence Sorted can't read goes to the family as she wrote it, and the check is asked again", () => {
    const q = visit().question as OpenQuestion;
    const d = say("didi aaj thoda late aaungi", sharma(week()), at(16, "10:33"), q);
    expect(d.replies[0]).toEqual({ household_id: "H1", body: "*Sharma ghar*: ghar walon ko bata diya hai.\n\nAaj aur kal ka sab saamaan ghar mein hai?", buttons: ["Haan ji", "Kuch kam hai"] });
    expect(d.actions).toContainEqual({ type: "event", household_id: "H1", kind: "cook_note", title: "Rekha wrote on WhatsApp", body: "“didi aaj thoda late aaungi”", dedupe: null });
    expect(d.question).toBe("keep");
  });

  it("a voice note Sorted can't read is read back, then passed on as a voice note", () => {
    const f = sharma(week());
    const heard = say("kal main do baje aaungi", f, at(16, "12:00"), null, { voice: true, last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(heard.replies[0]!.body).toBe('*Sharma ghar*: maine yeh suna: "kal main do baje aaungi". Yeh ghar walon ko bhej doon?');
    expect(heard.actions).toEqual([]);
    const d = say("Haan ji", f, at(16, "12:01"), heard.question as OpenQuestion);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya hai.");
    expect(d.actions[0]).toMatchObject({ kind: "cook_note", title: "Rekha sent a voice note", body: "“kal main do baje aaungi”" });
  });

  it("asked what's missing, a sentence Sorted can't read reaches the family as her words", () => {
    const q: OpenQuestion = { type: "what_missing", household_id: "H1", date: D(17), meal_ids: [], tries: 0, expires_at: at(16, "13:00").toISOString() };
    const d = say("woh laal wala masala", sharma(week()), at(16, "10:34"), q);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya hai.");
    expect(d.actions[0]).toMatchObject({ kind: "cook_note", title: "Rekha says something is missing for Thursday", body: "“woh laal wala masala”" });
    expect(d.question).toBeNull();
  });

  it("one word Sorted doesn't know is not passed on, and the reply names the home", () => {
    const d = say("xyz", sharma(week()), at(16, "12:00"));
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: maaf kijiye, samajh nahi aaya. Ghar pahunch kar bas *Sharma* likh dijiye, menu mil jayega. Kuch kam ho to aise likh dijiye: *paneer nahi hai, tamatar kam hai*.");
    expect(d.actions).toEqual([]);
  });

  it("the home's name in Hindi letters starts the visit", () => {
    const d = say("शर्मा", sharma(week()), at(16, "10:32"));
    expect(d.replies[0]!.body.startsWith("Namaste ji! *Sharma ghar*")).toBe(true);
  });

  it("'Nahi' to a day off names the homes that were not told", () => {
    const ask = say("kal chhutti", sharma(week()), at(16, "12:00"));
    const no = say("Nahi", sharma(week()), at(16, "12:01"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("Theek hai ji, Sharma ghar ko kuch nahi bataya.");
  });
});

describe("picking what's missing from a list", () => {
  it("'Kuch kam hai' sends each dish's ingredients as a list; each tap is noted, and 'Bas, itna hi' reads them back once", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    const list = ask.replies[0]!.list!;
    expect(list.button).toBe("Saamaan chuniye");
    expect(list.sections.map((x) => `${x.title}: ${x.rows.map((r) => r.title).join(", ")}`)).toEqual([
      "Aaj: Aloo gobi: Aloo, Gobi",
      "Aaj: Rajma: Rajma, Pyaz, Tamatar",
      "Kal: Matar paneer: Paneer, Matar",
      "Kal: Roti: Atta",
      "Kal: Jeera rice: Chawal",
    ]);
    const one = say("sorted:miss:paneer", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(one.replies[0]!.body).toBe("*Sharma ghar*: paneer likh liya. Aur kuch kam hai? Phir se chuniye, ya sabse upar *Bas, itna hi* dabaiye.");
    expect(one.actions).toEqual([]);
    const again = one.replies[0]!.list!;
    expect(again.sections.flatMap((x) => x.rows.map((r) => r.title))).not.toContain("Paneer");
    expect(again.sections[0]).toEqual({ title: "Ho gaya", rows: [{ id: "sorted:done", title: "Bas, itna hi" }] });
    const two = say("sorted:miss:tomato", f, at(16, "10:35"), one.question as OpenQuestion);
    expect(two.actions).toEqual([]);
    const read = say("sorted:done", f, at(16, "10:36"), two.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi. Kal ke liye: paneer nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "10:37"));
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: paneer aur tamatar ghar walon ko bhej diya. Woh dekh kar mangwa lenge, shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
    expect(done.actions.find((a) => a.type === "check_answer")).toMatchObject({ date: D(17), missing: [{ item_id: "paneer", for_meals: ["lunch"] }] });
    expect(done.question).toBeNull();
  });

  it("several things typed at once after 'Kuch kam hai' are read back together", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    const read = say("paneer, tamatar, pyaz", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi, pyaz nahi. Kal ke liye: paneer nahi. Sahi hai ji?");
  });

  it("typing or a voice note still works after 'Kuch kam hai'", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    expect(haan(say("paneer nahi hai", f, at(16, "10:34"), ask.question as OpenQuestion), f, at(16, "10:35")).actions[0]).toMatchObject({ type: "check_answer" });
  });

  it("a row tapped in an old list still goes on the list", () => {
    const f = sharma(week());
    const d = haan(say("sorted:miss:paneer", f, at(16, "15:00"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } }), f, at(16, "15:01"));
    expect(d.actions[0]).toMatchObject({ type: "report_missing", date: D(17) });
  });
});

describe("a dinner-only home", () => {
  it("never puts lunch in the cook's visit message", async () => {
    const { visitReply } = await import("./cook.ts");
    const base = sharma();
    const f = sharma([meal(D(15), "lunch", ["matar_paneer"]), meal(D(15), "dinner", ["roti"]), meal(D(16), "lunch", ["matar_paneer"]), meal(D(16), "dinner", ["roti"])], [], {
      schedule: { ...base.schedule!, meals: ["dinner"], arrives_at: "18:30" },
    });
    const text = JSON.stringify(visitReply(f, at(15, "18:35")).replies);
    expect(text).toContain("dinner");
    expect(text.toLowerCase()).not.toContain("lunch");
  });
});

describe("English on WhatsApp", () => {
  const english = () => {
    const f = sharma(week());
    f.cook = { ...f.cook!, language: "en" };
    return f;
  };

  it("a cook whose language is English gets the visit, the buttons and the list in English", () => {
    const f = english();
    const d = say("Sharma", f, at(16, "10:32"));
    const body = d.replies[0]!.body;
    expect(body).toMatch(/^Namaste! \*Sharma ghar\*/);
    expect(body).toContain("*Today's lunch* (4 people):");
    expect(body).toContain("*For tomorrow's lunch* (Thursday, 4 people):");
    expect(body).toContain("Is everything for today and tomorrow at home?");
    expect(body).not.toMatch(/\b(log|aaj|kal|tamatar|pyaz|hai)\b/i);
    expect(d.replies[0]!.buttons).toEqual(["Yes, all there", "Something's missing"]);
    const ask = say("Something's missing", f, at(16, "10:33"), d.question as OpenQuestion);
    expect(ask.replies[0]!.list!.button).toBe("Choose items");
    expect(ask.replies[0]!.list!.sections[0]!.title).toBe("Today: Aloo gobi");
  });

  it("understands English answers: no paneer, tomatoes low", () => {
    const f = english();
    const v = say("Sharma", f, at(16, "10:32"));
    const read = say("no paneer, tomatoes low", f, at(16, "10:34"), v.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Today: tomato low. For tomorrow: paneer missing. Is that right?");
    expect(read.replies[0]!.buttons).toEqual(["Yes", "No"]);
    const d = say("Yes", f, at(16, "10:35"), read.question as OpenQuestion);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: I've sent paneer and tomato (low) to the family. They'll check and order it, thank you!");
  });

  it("\"English\" or \"Hinglish\" changes her language, answers in the new one and asks the waiting question again", () => {
    const h = sharma(week());
    const v = say("Sharma", h, at(16, "10:32"));
    const d = say("I want english", h, at(16, "10:33"), v.question as OpenQuestion);
    expect(d.actions).toContainEqual({ type: "language", language: "en" });
    expect(d.replies[0]!.body).toContain("okay, I'll write in English from now on.");
    expect(d.replies[0]!.body).toContain("Is everything for today and tomorrow at home?");
    expect(d.replies[0]!.buttons).toEqual(["Yes, all there", "Something's missing"]);
    const back = say("hinglish", english(), at(16, "10:34"));
    expect(back.actions).toContainEqual({ type: "language", language: "hinglish" });
    expect(back.replies[0]!.body).toContain("theek hai ji, ab se Hinglish mein likhenge.");
  });

  it("an English day off is understood", () => {
    const d = say("day off tomorrow", english(), at(16, "12:00"));
    expect(d.replies[0]!.body).toBe("Day off tomorrow? Shall I tell Sharma ghar?");
  });
});
