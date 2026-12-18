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
  it("she sends the home's name: today's menu, then tomorrow's check", () => {
    const d = say("Sharma", sharma(week()), at(16, "10:32"));
    expect(d.replies.map((r) => r.body)).toEqual([
      "*Sharma ghar*, aaj:\nLunch, 4 log: aloo gobi.\nDinner, 4 log: rajma.",
      "*Sharma ghar*, kal (Guruvaar) ke liye check kar lijiye:\nLunch: matar paneer, roti. Chahiye: paneer, matar, tamatar, atta.\nDinner: rajma, jeera rice. Chahiye: rajma, pyaz, tamatar, chawal.",
    ]);
    expect(d.replies[0]!.buttons).toEqual(["Shuru", "Ho gaya", "Kuch khatam"]);
    expect(d.replies[1]!.buttons).toEqual(["Sab hai", "Kuch kam hai"]);
    expect(d.actions.map((a) => a.type)).toEqual(["last_home", "menu_given", "event", "check_sent"]);
    expect(d.question).toMatchObject({ type: "check", date: D(17) });
  });

  it("'Sab hai' checks the day with nothing missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const d = say("Sab hai", f, at(16, "10:34"), q);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: theek hai, shukriya.");
    expect(d.actions[0]).toMatchObject({ type: "check_answer", date: D(17), missing: [] });
    expect(d.actions[1]).toMatchObject({ type: "event", title: "Rekha checked Thursday's food", body: "Everything is at home." });
    expect(d.question).toBeNull();
  });

  it("'paneer nahi hai, rajma thoda hai' is read back, then the family is told", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const back = say("Paneer nahi hai, rajma thoda hai", f, at(16, "10:35"), q);
    expect(back.replies[0]!.body).toBe("*Sharma ghar*, kal ke liye: paneer nahi, rajma kam. Sahi hai?");
    expect(back.actions).toEqual([]); // nothing saved before she confirms
    const done = say("Haan", f, at(16, "10:36"), back.question as OpenQuestion);
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: theek hai. Ghar walon ko bata diya.");
    const answer = done.actions[0]!;
    expect(answer).toMatchObject({ type: "check_answer", date: D(17), needed_by: at(17, "10:30").toISOString() });
    if (answer.type === "check_answer") {
      expect(answer.missing).toEqual([
        { item_id: "paneer", name: "Paneer", status: "out", for_meals: ["lunch"] },
        { item_id: "rajma", name: "Rajma", status: "low", for_meals: ["dinner"] },
      ]);
    }
    expect(done.actions[1]).toMatchObject({ body: "Needed: Paneer and Rajma (running low). Buy by Thu 10:30 AM. It's on your list." });
  });

  it("'Kuch kam hai' asks what, and a bare list means those are missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    expect(ask.replies[0]!.body).toBe("*Sharma ghar*: kya kam hai? Likh kar ya bol kar bataiye.");
    const back = say("paneer aur matar", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(back.replies[0]!.body).toBe("*Sharma ghar*, kal ke liye: paneer nahi, matar nahi. Sahi hai?");
  });

  it("'Nahi' to the read-back asks again", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const back = say("paneer nahi hai", f, at(16, "10:35"), q);
    const again = say("Nahi", f, at(16, "10:36"), back.question as OpenQuestion);
    expect(again.question).toMatchObject({ type: "what_missing" });
    expect(again.actions).toEqual([]);
  });

  it("tells her what came for today, and what has not", () => {
    const f = sharma(week(), [row("Potato", "potato", D(16), ["lunch"], { bought_at: at(15, "18:00").toISOString() }), row("Rajma", "rajma", D(16), ["dinner"])]);
    expect(say("Sharma", f, at(16, "10:32")).replies[0]!.body).toBe("*Sharma ghar*, aaj:\nLunch, 4 log: aloo gobi.\nDinner, 4 log: rajma.\nPotato aa gaya hai.\nRajma abhi nahi aaya.");
  });

  it("nothing picked for tomorrow: she is told, and the family gets 30 minutes", () => {
    const d = say("Sharma", sharma(week().slice(0, 2)), at(16, "10:32"));
    expect(d.replies[1]!.body).toBe("*Sharma ghar*: Kal (Guruvaar) ka menu abhi tay nahi hua. Ghar wale tay karenge to yahin bata denge.");
    expect(d.actions.at(-1)).toMatchObject({ type: "event", title: "Rekha is here now", body: "Pick Thursday's food in the next 30 minutes and she can check it before she leaves." });
    expect(d.question).toBeNull();
  });

  it("on Saturday she checks Monday, because Sunday is her day off", () => {
    const f = sharma([meal(D(21), "lunch", ["rajma"])]);
    const d = say("Sharma", f, at(19, "10:31"));
    expect(d.replies[1]!.body.startsWith("*Sharma ghar*, Somvaar ke liye check kar lijiye:")).toBe(true);
  });

  it("a family dish with no ingredient list gets one line", () => {
    const f = sharma([meal(D(17), "lunch", ["kadhi"])]);
    expect(say("Sharma", f, at(16, "10:31")).replies[1]!.body).toContain("Lunch: nani's kadhi. Nani's kadhi ke liye sab hai?");
  });
});

describe("cooking", () => {
  it("Shuru locks today's meals, Ho gaya closes them", () => {
    const f = sharma(week(), [], { last_cook_message_at: at(16, "10:32").toISOString() });
    const s = say("Shuru", f, at(16, "11:50"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(s.replies[0]!.body).toBe("*Sharma ghar*: theek hai.");
    expect(s.actions[0]).toMatchObject({ type: "started" });
    expect(s.question).toBe("keep");
    const h = say("Ho gaya", f, at(16, "13:00"));
    expect(h.replies[0]!.body).toBe("*Sharma ghar*: shukriya!");
    expect(h.actions[0]).toMatchObject({ type: "cooked" });
  });

  it("'Kuch khatam' during the day puts it on today's list", () => {
    const f = sharma(week());
    const ask = say("Kuch khatam", f, at(16, "11:00"));
    const back = say("tamatar khatam", f, at(16, "11:01"), ask.question as OpenQuestion);
    expect(back.replies[0]!.body).toBe("*Sharma ghar*, aaj: tamatar nahi. Sahi hai?");
    const done = say("haan", f, at(16, "11:02"), back.question as OpenQuestion);
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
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
    expect(first.replies[0]!.body).toMatch(/^Namaste! Main Sorted hoon\./); // no name: each home calls her its own way
    expect(first.question).toMatchObject({ type: "consent" });
    const yes = say("Haan", f, at(16, "10:32"), first.question as OpenQuestion);
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H1"] });
    expect(yes.replies).toHaveLength(3);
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
    const yes = say("Haan", homes, at(16, "16:02"), ask.question as OpenQuestion);
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H2"] });
    const no = say("Nahi", homes, at(16, "16:02"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("Theek hai. Mehta ghar ko kuch nahi bataya jayega.");
    expect(no.actions).toEqual([]);
  });

  it("two homes: the name decides, otherwise she picks by number", () => {
    const mehta: HomeFacts = { ...sharma([]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] } };
    const d = say("Mehta", [sharma(week()), mehta], at(16, "10:30"));
    expect(d.household_id).toBe("H2");
    const ask = say("menu", [sharma(week()), mehta], at(16, "14:00"));
    expect(ask.replies[0]!.body).toBe("Kaunsa ghar? Number bhejiye:\n1. Sharma ghar\n2. Mehta ghar");
    const pick = say("1", [sharma(week()), mehta], at(16, "14:01"), ask.question as OpenQuestion);
    expect(pick.household_id).toBe("H1");
  });
});

describe("between her messages", () => {
  it("a pick made while she is still here is sent to her to check", () => {
    const f = sharma([...week().slice(0, 2), meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "10:45").toISOString() })], [], { last_cook_message_at: at(16, "10:32").toISOString() });
    const s = sweepHome(f, null, at(16, "10:46"));
    expect(s.replies[0]!.body).toContain("kal (Guruvaar) ke liye check kar lijiye");
    expect(s.question).toMatchObject({ type: "check" });
  });

  it("nothing is sent once she has left", () => {
    const f = sharma([meal(D(17), "lunch", ["matar_paneer"], { picked_at: at(16, "15:00").toISOString() })], [], { last_cook_message_at: at(16, "10:32").toISOString() });
    expect(sweepHome(f, null, at(16, "15:01")).replies).toEqual([]);
  });

  it("a change to today's menu reaches her once, after two quiet minutes", () => {
    const m = meal(D(16), "lunch", ["rajma"], { with_cook_at: at(16, "10:31").toISOString(), menu_sent_at: at(16, "10:31").toISOString(), picked_at: at(16, "10:40").toISOString() });
    const f = sharma([m]);
    expect(sweepHome(f, null, at(16, "10:41")).replies).toEqual([]);
    expect(sweepHome(f, null, at(16, "10:42")).replies[0]!.body).toBe("*Sharma ghar*: aaj ka menu badla hai.\nLunch, 4 log: rajma.");
  });
});
