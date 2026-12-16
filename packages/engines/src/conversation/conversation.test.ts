import { describe, expect, it } from "vitest";
import { decide, homeMenuText, namedHome, pickedReply, pickMealQuestion, type BotFacts, type OpenQuestion } from "./bot.ts";
import { parseQuick } from "./intents.ts";
import { readNote } from "../voice/ruleReader.ts";

const items = [
  { id: "tomato", name: "Tomato", names: ["tamatar"] },
  { id: "atta", name: "Wheat flour", names: ["aata"] },
  { id: "potato", name: "Potato", names: ["aloo"] },
];
const mehta = { link_id: "L1", household_id: "H1", name: "Mehta ghar", slot_start: "10:00", slot_end: "11:30" };
const sharma = { link_id: "L2", household_id: "H2", name: "Sharma ghar", slot_start: "07:30", slot_end: "08:30" };
const NOW = new Date("2026-12-15T05:00:00Z"); // 10:30 in India

function facts(text: string, over: Partial<BotFacts> = {}): BotFacts {
  return {
    cook: { id: "C1", name: "Sunita" },
    profile_name: "Sunita",
    homes: [mehta, sharma],
    waiting_homes: [],
    open: null,
    text,
    is_voice: false,
    message_id: "M1",
    now: NOW,
    local_time: "10:30",
    join: null,
    reading: readNote(text, items),
    ai_reading: null,
    ai_available: false,
    item_names: { tomato: "tamatar", atta: "atta", potato: "aloo" },
    ...over,
  };
}
const later = new Date(NOW.getTime() + 60_000).toISOString();

describe("quick replies", () => {
  it("recognises the simple things without AI", () => {
    expect(parseQuick("JOIN KX7M-42RD")).toEqual({ kind: "join", code: "KX7M42RD" });
    expect(parseQuick("1")).toEqual({ kind: "number", n: 1 });
    expect(parseQuick("Haan")).toEqual({ kind: "yes" });
    expect(parseQuick("नहीं")).toEqual({ kind: "no" });
    expect(parseQuick("menu")).toEqual({ kind: "menu" });
    expect(parseQuick("chhutti")).toEqual({ kind: "leave_day" });
    expect(parseQuick("tamatar khatam")).toEqual({ kind: "free" });
  });
});

describe("joining", () => {
  it("asks her to confirm the home before asking the family", () => {
    const d = decide(facts("JOIN KX7M42RD", { cook: null, homes: [], join: { status: "found", household_id: "H9", name: "Gupta ghar" } }));
    expect(d.replies[0]).toContain("*Gupta ghar* se judna chahti hain?");
    expect(d.question).toMatchObject({ type: "join", household_id: "H9" });
    expect(d.actions).toEqual([]);
  });

  it("asks the family once she says haan", () => {
    const open: OpenQuestion = { type: "join", household_id: "H9", household_name: "Gupta ghar", code: "KX7M42RD", expires_at: later };
    const d = decide(facts("1", { cook: null, homes: [], open }));
    expect(d.actions).toEqual([{ type: "request_join", code: "KX7M42RD", name: "Sunita" }]);
    expect(d.question).toBeNull();
  });

  it("says plainly when the code is wrong", () => {
    expect(decide(facts("JOIN AAAAAAAA", { join: { status: "wrong_code" } })).replies[0]).toContain("kisi ghar ka nahi");
  });

  it("tells a new phone how to join", () => {
    expect(decide(facts("namaste", { cook: null, homes: [] })).replies[0]).toContain("JOIN");
  });
});

describe("stock notes", () => {
  it("reads back with the home's name and waits for haan", () => {
    const d = decide(facts("tamatar khatam, atta kam"));
    expect(d.replies[0]).toBe("Maine samjha: *Mehta ghar* mein tamatar khatam, atta kam.\nSahi hai?\n1 Haan · 2 Nahi");
    expect(d.actions).toEqual([]); // nothing changes before haan
    expect(d.question).toMatchObject({ type: "stock", household_id: "H1" });
  });

  it("changes stock only after haan", () => {
    const q = decide(facts("tamatar khatam")).question as OpenQuestion;
    const d = decide(facts("haan", { open: q }));
    expect(d.actions[0]).toMatchObject({ type: "apply_stock", household_id: "H1", changes: [{ item_id: "tomato", action: "out" }] });
    expect(d.replies[0]).toBe("Theek hai. Mehta ghar ko bata diya, list mein daal diya.");
  });

  it("changes nothing on nahi", () => {
    const q = decide(facts("tamatar khatam")).question as OpenQuestion;
    const d = decide(facts("2", { open: q }));
    expect(d.actions).toEqual([{ type: "mark_message", message_id: "M1", confirmed: "no" }]);
  });

  it("never guesses between two homes outside their slots", () => {
    const d = decide(facts("aloo khatam", { local_time: "15:00" }));
    expect(d.replies[0]).toBe("Kaunse ghar ki baat hai?\n1 Sharma ghar\n2 Mehta ghar"); // in visit order
    const d2 = decide(facts("1", { open: d.question as OpenQuestion, local_time: "15:00" }));
    expect(d2.replies[0]).toContain("*Sharma ghar* mein aloo khatam");
  });

  it("an expired read-back changes nothing", () => {
    const q = { ...(decide(facts("tamatar khatam")).question as Extract<OpenQuestion, { type: "stock" }>), expires_at: new Date(NOW.getTime() - 1).toISOString() };
    const d = decide(facts("haan", { open: q }));
    expect(d.actions).toEqual([{ type: "mark_message", message_id: "M1", confirmed: "expired" }]);
    expect(d.question).toBeNull();
  });

  it("asks the AI for notes the rules cannot read", () => {
    expect(decide(facts("aaj sabzi wale se kuch nahi liya", { ai_available: true })).needs_ai).toBe(true);
    const d = decide(facts("aaj sabzi wale se kuch nahi liya", { ai_available: false }));
    expect(d.replies[0]).toContain("samajh nahi aaya");
  });

  it("uses the AI reading on the second pass", () => {
    const d = decide(facts("woh laal wali sabzi khatam", { ai_available: true, ai_reading: { changes: [{ item_id: "tomato", action: "out", amount: null }], unclear_items: [], leftover_words: false } }));
    expect(d.replies[0]).toContain("tamatar khatam");
  });

  it("voice notes say 'Maine suna'", () => {
    expect(decide(facts("tamatar khatam", { is_voice: true })).replies[0]).toMatch(/^Maine suna: \*Mehta ghar\*/);
  });
});

describe("other requests", () => {
  it("typing a home's name asks for that home's menu", () => {
    expect(decide(facts("Mehta ghar")).actions).toEqual([{ type: "home_menu", household_id: "H1", household_name: "Mehta ghar" }]);
    expect(decide(facts("sharma ka menu?")).actions).toEqual([{ type: "home_menu", household_id: "H2", household_name: "Sharma ghar" }]);
    expect(decide(facts("Namaste, mehta")).actions[0]).toMatchObject({ household_id: "H1" });
  });
  it("a kitchen note that names a home is still a kitchen note", () => {
    expect(namedHome("mehta ghar tamatar khatam", [mehta, sharma])).toBeNull();
    expect(decide(facts("mehta ghar tamatar khatam")).actions).toEqual([]);
  });
  it("menu with two homes asks which one", () => {
    expect(decide(facts("menu")).replies[0]).toBe("Kaunse ghar ka menu? Ghar ka naam likhiye:\n• Mehta ghar\n• Sharma ghar");
    expect(decide(facts("menu", { homes: [mehta] })).actions[0]).toMatchObject({ type: "home_menu", household_id: "H1" });
  });
  it("chhutti asks before telling the families", () => {
    const d = decide(facts("chhutti"));
    expect(d.actions).toEqual([]);
    const d2 = decide(facts("haan", { open: d.question as OpenQuestion }));
    expect(d2.actions).toEqual([{ type: "leave_today", household_ids: ["H1", "H2"] }]);
  });
});

describe("the cook picks when nobody else did", () => {
  const ask: OpenQuestion = {
    type: "pick_meal",
    household_id: "H1",
    household_name: "Mehta ghar",
    date: "2026-12-15",
    meal: "dinner",
    day_word: "aaj",
    options: [
      { number: 1, recipe_id: "R1", name: "Palak dal" },
      { number: 2, recipe_id: "R2", name: "Aloo gobi" },
      { number: 3, recipe_id: "R3", name: "Jeera aloo" },
    ],
    shown_id: "S1",
    expires_at: later,
  };

  it("asks with numbers", () => {
    expect(pickMealQuestion(ask as Extract<OpenQuestion, { type: "pick_meal" }>, 4)).toBe(
      "*Mehta ghar*: aaj raat ka khana abhi tay nahi hua (4 log).\nGhar mein jo saamaan hai, usse yeh ban sakta hai:\n1 Palak dal\n2 Aloo gobi\n3 Jeera aloo\nNumber bhejiye.",
    );
  });

  it("a number picks that dish, even 2, which otherwise means no", () => {
    const d = decide(facts("2", { open: ask }));
    expect(d.actions).toEqual([{ type: "pick_meal", household_id: "H1", household_name: "Mehta ghar", day_word: "aaj", date: "2026-12-15", meal: "dinner", recipe_id: "R2", name: "Aloo gobi", shown_id: "S1" }]);
    expect(pickedReply(d.actions[0] as never)).toBe("Theek hai. *Mehta ghar*: aaj raat mein *Aloo gobi*. Ghar walon ko bata diya.");
    expect(d.question).toBeNull();
  });

  it("a number that is not on the list asks again", () => {
    const d = decide(facts("7", { open: ask }));
    expect(d.actions).toEqual([]);
    expect(d.replies[0]).toContain("1 Palak dal");
  });

  it("a stock note while the question is open is still understood", () => {
    const d = decide(facts("tamatar khatam", { open: ask }));
    expect(d.question).not.toBe("keep");
    expect((d.question as OpenQuestion).type).toBe("stock");
  });

  it("the menu reply says what to cook and whether everything is at home", () => {
    const m = { name: "Mehta ghar", status: "active", paused_until: null, eaters: 4, lines: ["Dopahar (4 log): Dal tadka, Roti"], undecided: [], missing: [] };
    expect(homeMenuText("Sunita", m)).toBe("Namaste Sunita! *Mehta ghar* ka aaj ka menu: Dopahar (4 log): Dal tadka, Roti\nSaara samaan ghar par hai.");
    expect(homeMenuText("Sunita", { ...m, lines: [...m.lines, "Raat (4 log): Palak paneer"], missing: ["Paneer"] })).toBe(
      "Namaste Sunita! *Mehta ghar* ka aaj ka menu:\nDopahar (4 log): Dal tadka, Roti\nRaat (4 log): Palak paneer\nYeh abhi aana baaki hai: paneer.",
    );
    expect(homeMenuText("Sunita", { ...m, lines: ["Raat: abhi tay nahi"] })).toBe("Namaste Sunita! *Mehta ghar* ka aaj ka menu abhi tay nahi hua. Ghar walon ko bata diya hai.");
    expect(homeMenuText("Sunita", { ...m, status: "paused", paused_until: "2026-12-20" })).toBe("Namaste Sunita! *Mehta ghar* wale bahar hain, 20 Dec tak. Tab tak khana nahi banana.");
});
});
