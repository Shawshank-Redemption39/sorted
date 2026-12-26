// The daily conversation with Rekha, as stories: the Sharma home from the build spec.
import { describe, expect, it } from "vitest";
import { LOGIN_LINK_SLOT, decideCook, parseCook, spokenName, arrivalAsk, sweepHome, type CookDecision, type CookInput, type OpenQuestion } from "./cook.ts";
import { waWords } from "../words/cookWhatsApp.ts";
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

describe("the home's name always gives today and the next day", () => {
  const after = (f: HomeFacts, change: (m: HomeFacts["meals"][number]) => object): HomeFacts => ({ ...f, meals: f.meals.map((m) => ({ ...m, ...change(m) })) });
  const iso = (t: string) => at(16, t).toISOString();
  const body = (d: ReturnType<typeof say>) => d.replies.map((r) => r.body).join("\n---\n");
  const twice = { schedule: { arrives_at: "10:30", second_arrives_at: "18:30", days_off: ["sun"], leave_dates: [], meals: ["lunch", "dinner"] } } as Partial<HomeFacts>;

  it("sent a second time before she answered: tomorrow's food is still there, and still asked", () => {
    const f = after(sharma(week()), (m) => (m.date === D(17) ? { check_sent_at: iso("10:32"), picked_at: iso("09:00") } : { with_cook_at: iso("10:32"), menu_sent_at: iso("10:32") }));
    const d = say("Sharma", f, at(16, "10:40"));
    expect(body(d)).toContain("*Aaj lunch* (4 log):");
    expect(body(d)).toContain("*Kal lunch*: Matar paneer aur Roti.");
    expect(body(d)).toContain("*Kal dinner*: Rajma aur Jeera rice.");
    expect(d.question).toMatchObject({ type: "check", date: D(17) });
  });

  it("today already cooked: what was made today, and tomorrow's food", () => {
    const f = after(sharma(week()), (m) => (m.date === D(16) ? { cooked_at: iso("12:00") } : {}));
    const d = say("Sharma", f, at(16, "20:00"));
    expect(body(d)).toContain("*Aaj lunch* ban gaya hai: Aloo gobi.\n*Aaj dinner* ban gaya hai: Rajma.");
    expect(body(d)).toContain("*Kal lunch ke liye*");
    expect(body(d).endsWith("Kal ka saamaan hai ji?")).toBe(true);
    expect(d.actions.map((a) => a.type)).toEqual(["last_home", "check_sent"]);
  });

  it("today cooked and tomorrow checked: both are still named, with nothing to ask", () => {
    const f = after(sharma(week()), (m) => (m.date === D(16) ? { cooked_at: iso("12:00") } : { picked_at: iso("09:00"), checked_at: iso("12:05"), checked_by: "cook" }));
    const d = say("Sharma", f, at(16, "20:00"));
    for (const x of ["*Aaj lunch* ban gaya hai", "*Aaj dinner* ban gaya hai", "*Kal lunch*: Matar paneer aur Roti. Saamaan hai.", "*Kal dinner*: Rajma aur Jeera rice. Saamaan hai."]) expect(body(d)).toContain(x);
    expect(d.question).toBeNull();
    expect(d.replies[0]!.buttons).toBeUndefined();
  });

  it("nobody said lunch was cooked: she is asked, one meal at a time, then about tomorrow's things", () => {
    let f = sharma(week());
    const d = say("Sharma", f, at(16, "21:45"));
    expect(d.replies[0]!.body).toContain("*Aaj lunch*: Aloo gobi.\n*Aaj dinner*: Rajma.");
    expect(d.replies[0]!.body.endsWith("Aaj ka lunch ban gaya?")).toBe(true);
    expect(d.replies[0]!.buttons).toEqual(["Ban gaya", "Abhi nahi"]);
    const one = say("Ban gaya", f, at(16, "21:46"), d.question as OpenQuestion);
    expect(one.actions[0]).toEqual({ type: "cooked", household_id: "H1", meal_ids: [f.meals[0]!.id] });
    expect(one.replies[0]!.body).toBe("*Sharma ghar*: shukriya ji!\n\nAaj ka dinner ban gaya?");
    f = after(f, (m) => (m === f.meals[0] ? { cooked_at: iso("21:46") } : {}));
    const two = say("Haan ji", f, at(16, "21:47"), one.question as OpenQuestion);
    expect(two.actions[0]).toEqual({ type: "cooked", household_id: "H1", meal_ids: [f.meals[1]!.id] });
    expect(two.replies[0]!.body).toBe("*Sharma ghar*: shukriya ji!\n\nKal ka saamaan hai ji?");
    expect(two.replies[0]!.buttons).toEqual(["Haan ji", "Kuch kam hai", "Kuch aur banaya"]);
    for (const t of ["Haan ji", "theek hai ji", "ok ji"]) expect(say(t, f, at(16, "21:48"), two.question as OpenQuestion).actions[0], t).toMatchObject({ type: "check_answer", date: D(17), missing: [] });
  });

  it("'Abhi nahi' marks nothing, gives the amounts, and goes on to the ingredients", () => {
    const f = sharma(week());
    const d = say("Abhi nahi", f, at(16, "15:01"), say("Sharma", f, at(16, "15:00")).question as OpenQuestion);
    expect(d.actions).toEqual([]);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji.\n\n*Aaj lunch* (4 log):\nAloo gobi: 3 aloo, 1 gobi\n\nAaj aur kal ka saamaan hai ji?");
    expect(d.question).toMatchObject({ type: "check", date: D(17) });
  });

  it("something missing instead of an answer is for the ingredients, never a yes to 'ban gaya?'", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "15:00")).question as OpenQuestion;
    expect(say("Kuch kam hai", f, at(16, "15:01"), q).question).toMatchObject({ type: "what_missing", date: D(17) });
    expect(say("paneer nahi hai", f, at(16, "15:01"), q).question).toMatchObject({ type: "confirm_missing", date: D(17) });
    const lost = say("blah", f, at(16, "15:01"), q);
    expect(lost.question).toMatchObject({ type: "check" });
    expect(lost.actions).toEqual([]);
  });

  it("half an hour after the menu she is asked if it is cooked, and still gets the amounts", () => {
    const f = after(sharma(week()), (m) => (m.date === D(16) ? { with_cook_at: iso("10:32"), menu_sent_at: iso("10:32") } : {}));
    const d = say("Sharma", f, at(16, "11:10"));
    expect(body(d)).toContain("Aloo gobi: 3 aloo, 1 gobi");
    expect(body(d).endsWith("Aaj ka lunch ban gaya?")).toBe(true);
  });

  it("someone at home answered for lunch in between: her yes never marks another meal", () => {
    let f = sharma(week());
    const q = say("Sharma", f, at(16, "21:45")).question as OpenQuestion;
    f = after(f, (m) => (m === f.meals[0] ? { cooked_at: iso("21:46") } : {}));
    const d = say("Ban gaya", f, at(16, "21:47"), q);
    expect(d.actions).toEqual([]);
    expect(d.replies[0]!.body).toContain("Aaj ka dinner ban gaya?");
  });

  it("a cook who comes twice: 'ho gaya' after lunch leaves dinner alone", () => {
    const f = after(sharma(week(), [], twice), (m) => (m.date === D(16) && m.meal === "lunch" ? { with_cook_at: iso("10:32") } : {}));
    expect(say("ho gaya", f, at(16, "11:30")).actions[0]).toEqual({ type: "cooked", household_id: "H1", meal_ids: [f.meals[0]!.id] });
    // On the second visit lunch is named, asked about, and dinner is given in full.
    const d = say("Sharma", f, at(16, "18:35"));
    expect(body(d)).toContain("*Aaj lunch*: Aloo gobi.");
    expect(body(d)).toContain("*Aaj dinner* (4 log):");
    expect(d.question).toMatchObject({ type: "confirm_cooked", meal_ids: [f.meals[0]!.id] });
  });

  it("nothing picked, nothing cooked, or a day off: every day still has a line", () => {
    const none = say("Sharma", sharma([]), at(16, "15:00"));
    for (const x of ["*Aaj lunch* ke liye kuch tay nahi hua tha.", "*Aaj dinner* abhi tay nahi hua.", "*Kal lunch* abhi tay nahi hua.", "*Kal dinner* abhi tay nahi hua."]) expect(body(none)).toContain(x);
    const out = say("Sharma", after(sharma(week()), (m) => (m.date === D(17) && m.meal === "lunch" ? { no_cooking: "eating_out" } : {})), at(16, "10:32"));
    expect(body(out)).toContain("*Kal lunch*: nahi banana hai.");
    const sat = say("Sharma", sharma([meal(D(21), "lunch", ["rajma"])]), at(19, "10:32"));
    expect(body(sat)).toContain("*Kal* aapki chhutti hai.");
    expect(body(sat)).toContain("*Somvaar lunch ke liye* (4 log):");
  });

  it("breakfast, lunch and dinner on both days: tomorrow is names only, so it all fits in one message", () => {
    const many = ["aloo_gobi", "matar_paneer", "rajma", "jeera_rice", "roti"];
    const f = sharma([16, 17].flatMap((n) => (["breakfast", "lunch", "dinner"] as const).map((k) => meal(D(n), k, many))), [], { schedule: { arrives_at: "08:00", days_off: [], leave_dates: [], meals: ["breakfast", "lunch", "dinner"] } } as Partial<HomeFacts>);
    const d = say("Sharma", f, at(16, "08:05"));
    expect(d.replies).toHaveLength(1);
    for (const x of ["*Aaj breakfast*", "*Aaj lunch*", "*Aaj dinner*", "*Kal breakfast*:", "*Kal lunch*:", "*Kal dinner*:"]) expect(d.replies[0]!.body).toContain(x);
    expect(d.replies[0]!.body.length).toBeLessThanOrEqual(1024);
    expect(d.replies[0]!.buttons).toEqual(["Haan ji", "Kuch kam hai"]);
  });
});

describe("a visit", () => {
  it("she sends the home's name: one message with today's food in full, tomorrow's by name, and one check for both", () => {
    const d = say("Sharma", sharma(week()), at(16, "10:32"));
    expect(d.replies.map((r) => r.body)).toEqual([
      [
        "*Sharma ghar*",
        "",
        "*Aaj lunch* (4 log):",
        "Aloo gobi: 3 aloo, 1 gobi",
        "",
        "*Aaj dinner* (4 log):",
        "Rajma: 1 cup rajma, 2 pyaz, 2 tamatar",
        "",
        "*Kal lunch*: Matar paneer aur Roti.",
        "*Kal dinner*: Rajma aur Jeera rice.",
        "",
        "Aaj aur kal ka saamaan hai ji?",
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
    expect(d.replies[0]!.body).toContain("*Kal dinner*: Rajma. Saamaan hai.");
    expect(d.replies[0]!.buttons).toBeUndefined();
    expect(d.question).toBeNull();
  });

  it("'Samajh nahi aaya' sends each dish again with its day and a video, tells the family, and asks the same check", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const d = say("Samajh nahi aaya", f, at(16, "10:33"), q);
    const body = d.replies[0]!.body;
    expect(body.startsWith("*Sharma ghar*: yeh dekhiye ji:")).toBe(true);
    expect(body).toMatch(/\n\*AAJ LUNCH\*\n.+\. Video: https:\/\/www\.youtube\.com\/results\?search_query=.+%20recipe/);
    expect(body.indexOf("*AAJ LUNCH*")).toBeLessThan(body.indexOf("*KAL LUNCH*"));
    expect(body.endsWith("Aaj aur kal ka saamaan hai ji?")).toBe(true);
    expect(d.replies[0]!.buttons).toEqual(["Haan ji", "Kuch kam hai"]);
    expect(d.actions).toHaveLength(1);
    expect(d.actions[0]).toMatchObject({ type: "event", kind: "cook_unsure", title: "Rekha wasn't sure about today's and Thursday's dishes" });
    // The check is still waiting, and her Haan after it still answers it.
    expect(d.question).toMatchObject({ type: "check", date: D(17) });
    expect(say("Haan ji", f, at(16, "10:35"), d.question as OpenQuestion).actions[0]).toMatchObject({ type: "check_answer", missing: [] });
  });

  it("a meal the family changed after she was sent it is never named as confirmed", () => {
    const base = sharma(week());
    const q = say("Sharma", base, at(16, "10:32")).question as OpenQuestion;
    // 10:33: the family changes tomorrow's lunch. 10:35: her Haan ji, to what she read at 10:32.
    const f = { ...base, meals: base.meals.map((m) => (m.date === D(17) && m.meal === "lunch" ? { ...m, check_sent_at: at(16, "10:32").toISOString(), picked_at: at(16, "10:33").toISOString() } : m)) };
    const d = say("Haan ji", f, at(16, "10:35"), q);
    const asked = (d.question as Extract<OpenQuestion, { type: "confirm_dish" }>).queue.map((x) => f.meals.find((m) => m.id === x.meal_id)!);
    expect(asked.some((m) => m.date === D(16) && m.meal === "lunch")).toBe(true);
    expect(asked.some((m) => m.date === D(17) && m.meal === "lunch")).toBe(false);
    expect((d.actions.find((a) => a.type === "event") as { body: string }).body).not.toContain("Thursday's lunch");
  });

  it("each dish is confirmed by name; 'Samajh nahi aaya' explains once, then leaves it to the family; roti is never asked", () => {
    let f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    // Also after something was missing: the dishes still follow.
    const start = haan(say("Paneer nahi hai", f, at(16, "10:33"), q), f, at(16, "10:34"));
    expect(start.replies).toHaveLength(1);
    expect(start.replies[0]!.body).toMatch(/\n\*AAJ LUNCH\*: Aloo gobi\n\*AAJ DINNER\*: Rajma\n\*KAL LUNCH\*: Matar paneer\n\*KAL DINNER\*: Rajma, Jeera rice\n\nTheek hai ji\?$/);
    const mark = (d: ReturnType<typeof say>, t: string) => {
      for (const c of d.actions) if (c.type === "dish_confirmed") f = { ...f, meals: f.meals.map((m) => (m.id === c.meal_id ? { ...m, dishes: m.dishes.map((x) => (x.position === c.position ? { ...x, confirmed_at: at(16, t).toISOString() } : x)) } : m)) };
      return d;
    };
    // One "Theek hai" is a yes to every dish named, and the family is told once.
    const all = say("Theek hai", f, at(16, "10:35"), start.question as OpenQuestion);
    expect(all.actions.filter((a) => a.type === "dish_confirmed")).toHaveLength(5);
    expect(all.actions.filter((a) => a.type === "event")).toEqual([expect.objectContaining({ kind: "dishes_confirmed", title: "Rekha confirmed each dish by name" })]);
    expect((all.actions.find((a) => a.type === "event") as { body: string }).body).toContain("Thursday's dinner: Rajma and Jeera rice");
    expect(all.replies.map((r) => r.body)).toEqual(["*Sharma ghar*: shukriya ji!"]);
    expect(all.question).toBeNull();
    // Not clear: one dish at a time from here.
    const one = say("Samajh nahi aaya", f, at(16, "10:35"), start.question as OpenQuestion);
    expect(one.replies.map((r) => r.body)).toEqual(["*Sharma ghar*: ek-ek karke dekhte hain ji.\n\n*AAJ LUNCH*: Aloo gobi. Theek hai ji?"]);
    expect(one.actions).toEqual([]);
    const a = mark(say("Theek hai", f, at(16, "10:35"), one.question as OpenQuestion), "10:35");
    expect(a.replies[0]!.body).toBe("*Sharma ghar*: *AAJ DINNER*: Rajma. Theek hai ji?");
    // This one isn't clear: what goes in it, a video, and asked again. The family is told.
    const b = say("Samajh nahi aaya", f, at(16, "10:36"), a.question as OpenQuestion);
    expect(b.replies).toHaveLength(1);
    expect(b.replies[0]!.body).toMatch(/Rajma\. Isme .+ lagta hai\.\nVideo: https:\/\/www\.youtube\.com\/results\?search_query=Rajma%20recipe\n\nAb theek hai ji\?$/);
    expect(b.actions).toEqual([expect.objectContaining({ type: "event", kind: "cook_unsure", title: "Rekha wasn't sure about Rajma" })]);
    // Still not clear: left to the family, and the next dish is asked in the same message.
    const c = say("Samajh nahi aaya", f, at(16, "10:37"), b.question as OpenQuestion);
    expect(c.replies.map((x) => x.body)).toEqual(["*Sharma ghar*: theek hai ji, ghar wale bata denge.\n\n*KAL LUNCH*: Matar paneer. Theek hai ji?"]);
    expect(c.actions).toEqual([]);
  });

  it("'samajh nahi aaya ji' works, also with no check waiting, and roti gets no video", () => {
    const f = sharma(week());
    const d = say("Samajh nahi aaya ji", f, at(16, "12:00"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(d.replies[0]!.body).toContain("*AAJ LUNCH*");
    expect(d.replies[0]!.body).toMatch(/\nRoti(\n|$)/);
    expect(d.replies[0]!.buttons).toBeUndefined();
    expect(d.actions[0]).toMatchObject({ type: "event", kind: "cook_unsure" });
    expect(parseCook("mujhe samajh nahi aaya").kind).toBe("not_clear");
  });

  it("the explanation never grows past what WhatsApp sends with buttons", () => {
    const all = Object.keys(DISHES).slice(0, 6);
    const f = sharma([meal(D(16), "lunch", all), meal(D(16), "dinner", all), meal(D(17), "lunch", all), meal(D(17), "dinner", all)]);
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const body = say("Samajh nahi aaya", f, at(16, "10:33"), q).replies[0]!.body;
    expect(body.length).toBeLessThanOrEqual(1024);
    expect(body).toContain("Video: https://");
  });

  it("amounts follow the people eating, guests included", () => {
    const f = sharma([meal(D(16), "lunch", ["rajma", "roti"], { people: 6 })]);
    expect(say("Sharma", f, at(16, "10:32")).replies[0]!.body).toContain("*Aaj lunch* (6 log):\nRajma: 1½ cup rajma, 3 pyaz, 3 tamatar\nRoti: 18");
  });

  it("a cook who comes twice gets lunch in the morning and dinner in the evening", () => {
    const f = sharma(week(), [], { schedule: { arrives_at: "10:30", second_arrives_at: "18:30", days_off: ["sun"], leave_dates: [], meals: ["lunch", "dinner"] } });
    const morning = say("Sharma", f, at(16, "10:32")).replies[0]!.body;
    expect(morning).toContain("*Aaj lunch*");
    expect(morning).toContain("*Kal lunch*: Matar paneer aur Roti.");
    // Dinner is for the second visit: one line each day, without its ingredients.
    expect(morning).toContain("*Aaj dinner*: Rajma.");
    expect(morning).toContain("*Kal dinner*: Rajma aur Jeera rice.");
    expect(morning).not.toContain("*Aaj dinner* (");
    const evening = say("Sharma", f, at(16, "18:35"));
    expect(evening.replies[0]!.body).toContain("*Aaj dinner* (4 log):\nRajma: 1 cup rajma, 2 pyaz, 2 tamatar");
    expect(evening.replies[0]!.body).toContain("*Kal dinner*: Rajma aur Jeera rice.");
    expect(evening.replies[0]!.body).toContain("*Aaj lunch*: Aloo gobi.");
    expect(evening.replies[0]!.body).toContain("*Kal lunch*: Matar paneer aur Roti.");
    expect(evening.replies[0]!.body).not.toContain("lunch* (");
    // Dinner's things are needed by the evening visit, not the morning one.
    const done = haan(say("Paneer nahi hai, rajma thoda hai", f, at(16, "18:36"), evening.question as OpenQuestion), f, at(16, "18:37"));
    expect(done.actions.find((a) => a.type === "check_answer")).toMatchObject({ needed_by: at(17, "18:30").toISOString() });
  });

  it("'Haan ji' checks today and tomorrow with nothing missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const d = say("Haan ji", f, at(16, "10:34"), q);
    // Then every dish by name, the day in capitals in front, in the same message with one question.
    expect(d.replies).toEqual([
      { household_id: "H1", body: "*Sharma ghar*: shukriya ji!\n\n*AAJ LUNCH*: Aloo gobi\n*AAJ DINNER*: Rajma\n*KAL LUNCH*: Matar paneer\n*KAL DINNER*: Rajma, Jeera rice\n\nTheek hai ji?", buttons: ["Theek hai", "Samajh nahi aaya"] },
    ]);
    expect(d.question).toMatchObject({ type: "confirm_dish" });
    expect(say("Sab hai", f, at(16, "10:34"), q).actions[0]).toMatchObject({ type: "check_answer", missing: [] });
    expect(d.actions[0]).toMatchObject({ type: "check_answer", date: D(17), missing: [] });
    expect(d.actions[1]).toMatchObject({ type: "event", title: "Rekha checked today's and Thursday's food", body: "Everything is at home." });
    expect(d.question).toMatchObject({ type: "confirm_dish" }); // the dishes are now asked one by one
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
    expect(done.replies[0]!.body.split("\n\n")[0]).toBe("*Sharma ghar*: paneer aur rajma (kam) ghar walon ko bata diya. Shukriya ji!");
    expect(done.replies[0]!.buttons).toEqual(["Theek hai", "Samajh nahi aaya"]);
    expect(done.question).toMatchObject({ type: "confirm_dish" });
    expect(done.actions[0]).toEqual({ type: "report_missing", household_id: "H1", date: D(16), missing: [{ item_id: "rajma", name: "Rajma", status: "low", for_meals: ["dinner"] }] });
    expect(done.actions[1]).toMatchObject({ type: "check_answer", date: D(17), needed_by: at(17, "10:30").toISOString(), missing: [{ item_id: "paneer", name: "Paneer", status: "out", for_meals: ["lunch"] }] });
    expect(done.actions[2]).toMatchObject({ title: "Rekha checked today's and Thursday's food", body: "Needed today: Rajma (running low). Needed for Thursday: Paneer. Buy by Thu 10:30 AM. Approve it in Groceries and it goes into the Zepto cart." });
  });

  it("'Kuch kam hai' asks what, and a bare list means those are missing", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    expect(ask.replies[0]!.body).toBe("*Sharma ghar*: kya kam hai ji? Chuniye, ya likh / bol dijiye.");
    const read = say("paneer aur matar", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: paneer nahi, matar nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "10:35"));
    expect(done.replies[0]!.body.split("\n\n")[0]).toBe("*Sharma ghar*: paneer aur matar ghar walon ko bata diya. Shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "check_answer", date: D(17) });
  });

  it("'Nahi' to the read-back asks again, and more things while it waits are read back together", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("paneer nahi hai", f, at(16, "10:33"), q);
    const no = say("Nahi", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji, phir se bata dijiye kya kam hai.");
    expect(no.actions).toEqual([]);
    expect(no.question).toMatchObject({ type: "what_missing" });
    const more = say("atta bhi nahi hai", f, at(16, "10:34"), ask.question as OpenQuestion);
    expect(more.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: paneer nahi, atta nahi. Sahi hai ji?");
    expect(more.actions).toEqual([]);
  });

  it("a voice note the bot can't match is asked for once more, then read back; Haan sends her words to the family, Nahi asks again", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const ask = say("Kuch kam hai", f, at(16, "10:33"), q);
    const once = say("Eben, khaay, nu. Eben, nu.", f, at(16, "10:34"), ask.question as OpenQuestion, { voice: true });
    expect(once.question).toMatchObject({ type: "say_again", back: { type: "what_missing" } });
    const heard = say("Eben, khaay, nu. Eben, nu.", f, at(16, "10:34"), once.question as OpenQuestion, { voice: true });
    expect(heard.replies[0]!.body).toBe('*Sharma ghar*: "Eben, khaay, nu. Eben, nu.". Ghar walon ko bata dein?');
    expect(heard.replies[0]!.buttons).toEqual(["Haan ji", "Nahi"]);
    expect(heard.actions).toEqual([]);
    const no = say("Nahi", f, at(16, "10:35"), heard.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji. Phir se likh ya bol dijiye.");
    expect(no.actions).toEqual([]);
    expect(no.question).toMatchObject({ type: "what_missing" });
    const yes = say("Haan ji", f, at(16, "10:35"), heard.question as OpenQuestion);
    expect(yes.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya.");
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
    expect(d.replies[0]!.body).toContain("*Kal lunch* abhi tay nahi hua.");
    expect(d.replies[0]!.body.endsWith("Aaj ka saamaan hai ji?")).toBe(true);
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
    expect(d.replies[0]!.body).toContain("*Kal lunch* abhi tay nahi hua.");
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
    expect(h.replies[0]!.body).toBe("*Sharma ghar*: shukriya ji!");
    expect(h.actions[0]).toMatchObject({ type: "cooked" });
  });

  it("'Kuch aur banaya' lists the coming days' meals; her tap swaps the two days, tells her the new day, and tells the family", () => {
    const base = sharma(week());
    const todayLunch = base.meals.find((m) => m.date === D(16) && m.meal === "lunch")!;
    const cook = (f: HomeFacts, id: string) => ({ ...f, meals: f.meals.map((m) => (m.id === id ? { ...m, started_at: at(16, "10:40").toISOString(), cooked_at: at(16, "11:40").toISOString() } : m)) });
    const f = cook(base, todayLunch.id);
    // The button comes with "done cooking", only when a later meal could have been made instead.
    expect(say("Ho gaya", base, at(16, "11:40")).replies[0]!.buttons).toEqual(["Kuch aur banaya"]);
    const ask = say("Kuch aur banaya", f, at(16, "11:41"));
    expect(ask.replies[0]!.body).toBe("*Sharma ghar*: aaj kya bana ji? Chuniye.");
    const rows = ask.replies[0]!.list!.sections[0]!.rows;
    const next = f.meals.find((m) => m.date === D(17) && m.meal === "lunch")!;
    expect(rows[0]).toEqual({ id: `sorted:swap:${todayLunch.id}:${next.id}`, title: "Kal lunch", description: "Matar paneer, Roti" });
    expect(rows.at(-1)).toMatchObject({ id: "sorted:swap:none", title: "Inme se nahi" });
    expect(ask.actions).toEqual([]);
    const d = say(rows[0]!.id, f, at(16, "11:42"));
    expect(d.actions[0]).toEqual({ type: "swap", household_id: "H1", today_id: todayLunch.id, other_id: next.id });
    expect(d.actions[1]).toMatchObject({ type: "event", kind: "meals_swapped", title: "Rekha made Matar paneer and Roti today" });
    expect((d.actions[1] as { body: string }).body).toContain("Thursday's lunch is now Aloo gobi");
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji, aaj matar paneer aur roti. Ab *KAL LUNCH*: aloo gobi.");
    // "None of these": nothing is swapped, the family is told, and she is asked what it was.
    const none = say("sorted:swap:none", f, at(16, "11:42"));
    expect(none.actions).toHaveLength(1);
    expect(none.actions[0]).toMatchObject({ type: "event", kind: "made_other" });
    // A row from an old list, after that meal was cooked or changed: nothing is swapped.
    expect(say(`sorted:swap:${todayLunch.id}:gone`, f, at(16, "11:42")).actions).toEqual([]);
  });

  it("lunch and dinner both cooked: the list has a section for each, so the right one changes places", () => {
    const base = sharma(week());
    const f = { ...base, meals: base.meals.map((m) => (m.date === D(16) ? { ...m, cooked_at: at(16, "11:40").toISOString() } : m)) };
    const sections = say("Kuch aur banaya", f, at(16, "11:41")).replies[0]!.list!.sections;
    expect(sections.map((x) => x.title)).toEqual(["Aaj lunch ki jagah", "Aaj dinner ki jagah"]);
    const dinner = f.meals.find((m) => m.date === D(16) && m.meal === "dinner")!;
    expect(sections[1]!.rows[0]!.id.startsWith(`sorted:swap:${dinner.id}:`)).toBe(true);
    expect(sections.reduce((n, x) => n + x.rows.length, 0)).toBeLessThanOrEqual(10);
  });

  it("a yes never lands on a dish the family changed after it was asked", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const start = say("Haan ji", f, at(16, "10:33"), q);
    expect(start.replies[0]!.body).toContain("*AAJ LUNCH*: Aloo gobi\n");
    // The family swaps that lunch's first dish for rajma before she answers.
    const lunch = f.meals.find((m) => m.date === D(16) && m.meal === "lunch")!;
    const rajma = f.meals.flatMap((m) => m.dishes).find((d) => d.name === "Rajma")!;
    const changed = { ...f, meals: f.meals.map((m) => (m.id === lunch.id ? { ...m, dishes: m.dishes.map((d) => (d.position === 0 ? { ...rajma, position: 0, confirmed_at: null } : d)) } : m)) };
    const d = say("Theek hai", changed, at(16, "10:36"), start.question as OpenQuestion);
    expect(d.actions.some((a) => a.type === "dish_confirmed" && a.meal_id === lunch.id)).toBe(false);
    expect(d.replies).toHaveLength(1);
    expect(d.replies[0]!.body).toMatch(/^\*Sharma ghar\*: menu badla hai ji\. Ab yeh hai:\n\n\*AAJ LUNCH\*: Rajma/);
    const again = say("Theek hai", changed, at(16, "10:37"), d.question as OpenQuestion);
    expect(again.actions[0]).toMatchObject({ type: "dish_confirmed", meal_id: lunch.id, position: 0 });
  });

  it("'paneer nahi hai' in between the dish questions is read back, and the dishes go on after her Haan", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const start = say("Haan ji", f, at(16, "10:33"), q);
    const note = say("Paneer nahi hai", f, at(16, "10:34"), start.question as OpenQuestion);
    expect(note.replies[0]!.body).toContain("paneer nahi. Sahi hai ji?");
    const done = haan(note, f, at(16, "10:35"));
    expect(done.actions[0]).toMatchObject({ type: "report_missing" });
    expect(done.replies).toHaveLength(1);
    expect(done.replies[0]!.body).toContain("\n\n*AAJ LUNCH*: Aloo gobi\n");
    expect(done.question).toMatchObject({ type: "confirm_dish" });
  });

  it("one message for each thing she sends: a note, a day off and a missing thing together, a thank-you, a word Sorted can't read", () => {
    const f = sharma(week());
    const q = say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
    const read = say("paneer nahi hai aur kal nahi aaungi aur gas khatam hai", f, at(16, "10:33"), q);
    const done = haan(read, f, at(16, "10:34"));
    expect(done.replies).toHaveLength(1);
    expect(done.replies[0]!.body).toMatch(/^\*Sharma ghar\*: Kal chhutti\. Paneer ghar walon ko bata diya\. Shukriya ji!\n\n\*AAJ LUNCH\*/);
    expect(done.actions.map((a) => a.type)).toEqual(expect.arrayContaining(["check_answer", "leave", "event"]));
    // The dishes just shown are never sent again by themselves.
    expect(say("thank you", f, at(16, "10:35"), done.question as OpenQuestion).replies.map((r) => r.body)).toEqual(["*Sharma ghar*: shukriya ji 🙏"]);
    expect(say("xyz", f, at(16, "10:36"), done.question as OpenQuestion).replies.map((r) => r.body)).toEqual(["*Sharma ghar*: samajh nahi aaya ji.\n\nUpar wala khana theek hai ji?"]);
  });

  it("the name sent again after she checked both days: the food, and no question she already answered", () => {
    const base = sharma(week());
    const f = { ...base, meals: base.meals.map((m) => ({ ...m, picked_at: at(15, "20:00").toISOString(), ...(m.date === D(16) ? { with_cook_at: at(16, "10:32").toISOString(), menu_sent_at: at(16, "10:32").toISOString() } : { checked_at: at(16, "10:34").toISOString(), checked_by: "cook" as const }) })) };
    const d = say("Sharma", f, at(16, "10:40"));
    expect(d.replies[0]!.body).toContain("*Aaj lunch* (4 log):");
    expect(d.replies[0]!.body).not.toContain("saamaan hai ji?");
    expect(d.question).toBeNull();
    // The family changed today's lunch since: asked again.
    const changed = { ...f, meals: f.meals.map((m) => (m.date === D(16) && m.meal === "lunch" ? { ...m, picked_at: at(16, "10:38").toISOString() } : m)) };
    expect(say("Sharma", changed, at(16, "10:40")).question).toMatchObject({ type: "check", today: { date: D(16) } });
  });

  it("another row of a list sent before her first choice still corrects it", () => {
    const base = sharma([...week(), meal(D(18), "lunch", ["kadhi"])]);
    const [t, thu, fri] = [D(16), D(17), D(18)].map((d) => base.meals.find((m) => m.date === d && m.meal === "lunch")!);
    const f = { ...base, meals: base.meals.map((m) => (m.id === thu!.id ? { ...m, date: D(16), cooked_at: at(16, "11:40").toISOString(), swapped_with: t!.id } : m.id === t!.id ? { ...m, date: D(17) } : m)) };
    // The old list's rows carry today's original id.
    const d = say(`sorted:swap:${t!.id}:${fri!.id}`, f, at(16, "11:45"));
    expect(d.actions[0]).toEqual({ type: "swap", household_id: "H1", today_id: thu!.id, other_id: fri!.id });
    // The row she already chose, tapped again: nothing changes.
    const same = say(`sorted:swap:${t!.id}:${thu!.id}`, f, at(16, "11:46"));
    expect(same.actions).toEqual([]);
    expect(same.replies[0]!.body).toBe("*Sharma ghar*: shukriya ji 🙏");
  });

  it("'tamatar chahiye' and 'aloo gobi ke liye tamatar aur paneer' are things she needs, read without AI", () => {
    const f = sharma(week());
    const one = say("tamatar chahiye", f, at(16, "11:00"));
    expect(one.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi. Sahi hai ji?");
    const two = say("aloo gobi ke liye tamatar aur paneer", f, at(16, "11:01"));
    expect((two.question as { missing: { item_id: string }[] }).missing.map((m) => m.item_id)).toEqual(["tomato", "paneer"]);
  });

  it("'matar paneer ke liye tamatar' goes on the list for the day matar paneer is planned", () => {
    const f = sharma(week());
    const thu = f.meals.find((m) => m.date === D(17) && m.meal === "lunch")!;
    const read = say("matar paneer ke liye tamatar", f, at(16, "11:00"));
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: tamatar nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "11:01"));
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(17), missing: [{ item_id: "tomato", for_meals: ["lunch"] }] });
    expect((done.actions[1] as { body: string }).body).toBe("Needed for Thursday's lunch: Tomato. Approve it in Groceries and it goes into the Zepto cart.");
    expect(thu.dishes[0]!.name).toBe("Matar paneer");
  });

  it("'paneer nahi chahiye' asks the family for nothing", () => {
    const f = sharma(week());
    const d = say("paneer nahi chahiye", f, at(16, "11:00"));
    expect(d.actions.some((a) => a.type === "report_missing")).toBe(false);
    expect(d.question === null || d.question === "keep" || (d.question as OpenQuestion).type !== "confirm_missing").toBe(true);
  });

  it("a second tap puts the first right: the family is told what is back and what moved", () => {
    const base = sharma([...week(), meal(D(18), "lunch", ["kadhi"])]);
    const [t, thu, fri] = [D(16), D(17), D(18)].map((d) => base.meals.find((m) => m.date === d && m.meal === "lunch")!);
    // After the first tap (Thursday's lunch): Thursday's row sits in today's place and remembers today's original row, which sits on Thursday.
    const f = { ...base, meals: base.meals.map((m) => (m.id === thu!.id ? { ...m, date: D(16), cooked_at: at(16, "11:40").toISOString(), swapped_with: t!.id } : m.id === t!.id ? { ...m, date: D(17) } : m)) };
    const d = say(`sorted:swap:${thu!.id}:${fri!.id}`, f, at(16, "11:45"));
    expect(d.actions[0]).toEqual({ type: "swap", household_id: "H1", today_id: thu!.id, other_id: fri!.id });
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: theek hai ji, aaj nani's kadhi. Ab *SHUKRAVAAR LUNCH*: aloo gobi.");
    expect((d.actions[1] as { body: string }).body).toContain("Thursday's lunch is Matar paneer and Roti again");
    // Tapping the meal that was moved away: it was made after all, and only the first swap is undone.
    const undo = say(`sorted:swap:${thu!.id}:${t!.id}`, f, at(16, "11:46"));
    expect((undo.actions[1] as { body: string }).body).toBe("Today's lunch was Aloo gobi after all. Thursday's lunch is Matar paneer and Roti again.");
  });

  it("'Kuch khatam' during the day is read back, then goes on today's list", () => {
    const f = sharma(week());
    const ask = say("Kuch khatam", f, at(16, "11:00"));
    const read = say("tamatar khatam", f, at(16, "11:01"), ask.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "11:02"));
    expect(done.replies[0]!.body).toBe("*Sharma ghar*: tamatar ghar walon ko bata diya. Shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
  });

  it("something only the next day needs goes on the list for that day", () => {
    const f = sharma(week());
    const read = say("atta khatam ho gaya", f, at(16, "11:01"), null, { last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Kal ke liye: atta nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "11:02"));
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(17), missing: [{ item_id: "atta", for_meals: ["lunch"] }] });
    expect(done.actions[1]).toMatchObject({ body: "Needed for Thursday: Wheat flour (atta). Approve it in Groceries and it goes into the Zepto cart." });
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
    const d = decideCook({ cook: null, homes: [], open: null, last_home: null, text: "hi", now: at(16, "10:00"), reading: readNote("hi", []) });
    expect(d.replies[0]!.body).toContain("kisi ghar se juda nahi hai");
  });

  const noHaan = (f: HomeFacts): HomeFacts => ({ ...f, cook: { ...f.cook!, consent_at: null } });

  it("her first message gets the consent text in her words; Haan then gives the menu", () => {
    const f = noHaan(sharma(week()));
    const first = say("Sharma", f, at(16, "10:31"));
    expect(first.replies[0]!.body).toContain("sirf isi kaam ke liye");
    expect(first.replies[0]!.body).toMatch(/^Namaste ji! Main Sorted hoon, \*Sharma ghar\*/); // no name: each home calls her its own way
    expect(first.question).toMatchObject({ type: "consent" });
    const yes = say("Haan", f, at(16, "10:32"), first.question as OpenQuestion);
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H1"] });
    expect(yes.replies).toHaveLength(1); // what to send, then the food, in one message
    expect(yes.replies[0]!.body).toContain("bas *Sharma* likh dijiye");
    expect(yes.replies[0]!.body).toContain("*Aaj lunch* (4 log):");
  });

  it("'English' to the hello gets one short line in English, never the hello again; anything else only asks again", () => {
    const f = noHaan(sharma(week()));
    const first = say("Sharma", f, at(16, "10:31"));
    const en = say("English", f, at(16, "10:32"), first.question as OpenQuestion);
    expect(en.replies).toEqual([{ household_id: null, body: "Okay, English now.\n\nYou'll get each day's food here. Your number and voice notes are used only for this. Okay?", buttons: ["Yes", "No"] }]);
    expect(en.actions).toEqual([{ type: "language", language: "en" }]);
    expect(say("kya hai yeh", f, at(16, "10:33"), first.question as OpenQuestion).replies.map((r) => r.body)).toEqual(["Shuru karein ji?"]);
  });

  it("the welcome video comes once, after her first Haan, in her language, with the food after it", () => {
    const welcome_video = { hinglish: "https://x/hi.mp4", en: "https://x/en.mp4" };
    const f = noHaan(sharma(week()));
    const q = say("Sharma", f, at(16, "10:31"), null, { welcome_video });
    expect(q.replies.some((r) => r.video)).toBe(false); // never before her Haan
    const yes = say("Haan", f, at(16, "10:32"), q.question as OpenQuestion, { welcome_video });
    expect(yes.replies).toHaveLength(2);
    expect(yes.replies[0]).toEqual({ household_id: null, body: "Shukriya ji! Ghar pahunch kar bas *Sharma* likh dijiye.", video: "https://x/hi.mp4" });
    expect(yes.replies[1]!.body.startsWith("*Sharma ghar*")).toBe(true);
    const english = { ...f, cook: { ...f.cook!, language: "en" as const } };
    expect(say("Yes", english, at(16, "10:32"), q.question as OpenQuestion, { welcome_video }).replies[0]!.video).toBe("https://x/en.mp4");
    // Later days, and a second home, never send it again.
    expect(say("Sharma", sharma(week()), at(16, "10:32"), null, { welcome_video }).replies.some((r) => r.video)).toBe(false);
    const mehta = { ...f, household: { ...f.household, id: "H2", name: "Mehta ghar" } };
    const homes = [sharma(week()), mehta];
    const ask = say("Mehta", homes, at(16, "16:01"), null, { welcome_video });
    expect(say("Haan", homes, at(16, "16:02"), ask.question as OpenQuestion, { welcome_video }).replies.some((r) => r.video)).toBe(false);
  });

  it("her first message is Login (from the app): Haan then sends the link she asked for", () => {
    const f = noHaan(sharma(week()));
    const first = say("Login", f, at(16, "10:31"));
    expect(first.replies[0]!.body).toContain("sirf isi kaam ke liye");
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
    expect(ask.replies[0]!.body).toContain("*Mehta ghar* ne bhi aapko joda hai");
    expect(ask.actions).toEqual([]);
    expect(ask.question).toMatchObject({ type: "consent", household_ids: ["H2"] });
    // She was talking about Sharma a minute ago: her Haan for Mehta still gets Mehta's visit, not Sharma's.
    const yes = say("Haan", homes, at(16, "16:02"), ask.question as OpenQuestion, { last_home: { household_id: "H1", at: at(16, "16:00").toISOString() } });
    expect(yes.actions[0]).toEqual({ type: "consent", household_ids: ["H2"] });
    expect(yes.household_id).toBe("H2");
    expect(yes.replies.map((r) => r.body).join(" ")).toContain("*Mehta ghar*");
    expect(yes.replies.map((r) => r.body).join(" ")).not.toContain("Sharma");
    const no = say("Nahi", homes, at(16, "16:02"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("Theek hai ji, Mehta ghar ko nahi joda.");
    expect(no.actions).toEqual([]);
  });

  it("two homes: the name decides, otherwise she picks by number", () => {
    const mehta: HomeFacts = { ...sharma([]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] } };
    const d = say("Mehta", [sharma(week()), mehta], at(16, "10:30"));
    expect(d.household_id).toBe("H2");
    const ask = say("menu", [sharma(week()), mehta], at(16, "14:00"));
    expect(ask.replies[0]!.body).toBe("Kaun sa ghar ji?\n1. Sharma ghar\n2. Mehta ghar");
    const pick = say("1", [sharma(week()), mehta], at(16, "14:01"), ask.question as OpenQuestion);
    expect(pick.household_id).toBe("H1");
    // At Mehta's usual time, "hi" still asks: a home is never guessed from the clock.
    expect(say("hi", [sharma(week()), mehta], at(16, "16:02")).question).toMatchObject({ type: "which_home" });
  });

  it("one home at a time: naming the other home closes the first, and the other home waits meanwhile", () => {
    const mehta: HomeFacts = { ...sharma([meal(D(17), "dinner", ["rajma"], { picked_at: at(16, "16:05").toISOString() })]), household: { id: "H2", name: "Mehta ghar", house_code: "AAAAAAAA", eaters: 3, setup_step: 3 }, schedule: { arrives_at: "16:00", days_off: [], leave_dates: [], meals: ["dinner"] }, last_cook_message_at: at(16, "16:00").toISOString() };
    const homes = [sharma(week()), mehta];
    const d = say("Mehta", homes, at(16, "16:01"), null, { last_home: { household_id: "H1", at: at(16, "15:58").toISOString() } });
    expect(d.replies).toHaveLength(1); // said in the same message as Mehta's food
    expect(d.replies[0]!.body.startsWith("*Sharma* ki baat band. Ab sirf *Mehta* ki baat:\n\n*Mehta ghar*\n")).toBe(true);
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
      "*Test-3397* aapke number se juda nahi hai. Ghar walon se kahiye ki app mein jod dein.\n\nKaun sa ghar ji?\n1. Test home\n2. Eden",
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
    expect(sweepHome(f, null, at(16, "10:42"), { household_id: "H1", at: at(16, "10:31").toISOString() }).replies[0]!.body).toBe("*Sharma ghar*: aaj ka menu badla hai ji.\n\n*Aaj lunch* (4 log):\nRajma: 1 cup rajma, 2 pyaz, 2 tamatar");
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
    expect(d.replies[0]).toEqual({ household_id: "H1", body: "*Sharma ghar*: aaj aur kal ka saamaan hai ji?", buttons: ["Haan ji", "Kuch kam hai"] });
    expect(d.actions).toEqual([]);
    expect(d.question).toBe("keep");
  });

  it("a sentence Sorted can't read goes to the family as she wrote it, and the check still waits without being sent again", () => {
    const q = visit().question as OpenQuestion;
    const d = say("didi aaj thoda late aaungi", sharma(week()), at(16, "10:33"), q);
    expect(d.replies[0]).toEqual({ household_id: "H1", body: "*Sharma ghar*: ghar walon ko bata diya." });
    expect(d.actions).toContainEqual({ type: "event", household_id: "H1", kind: "cook_note", title: "Rekha wrote on WhatsApp", body: "“didi aaj thoda late aaungi”", dedupe: null });
    expect(d.question).toBe("keep");
  });

  it("a voice note Sorted can't read is read back, then passed on as a voice note", () => {
    const f = sharma(week());
    const heard = say("kal main do baje aaungi", f, at(16, "12:00"), null, { voice: true, last_home: { household_id: "H1", at: at(16, "10:32").toISOString() } });
    expect(heard.replies[0]!.body).toBe('*Sharma ghar*: "kal main do baje aaungi". Ghar walon ko bata dein?');
    expect(heard.actions).toEqual([]);
    const d = say("Haan ji", f, at(16, "12:01"), heard.question as OpenQuestion);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya.");
    expect(d.actions[0]).toMatchObject({ kind: "cook_note", title: "Rekha sent a voice note", body: "“kal main do baje aaungi”" });
  });

  it("asked what's missing, a sentence Sorted can't read reaches the family as her words", () => {
    const q: OpenQuestion = { type: "what_missing", household_id: "H1", date: D(17), meal_ids: [], tries: 0, expires_at: at(16, "13:00").toISOString() };
    const d = say("woh laal wala masala", sharma(week()), at(16, "10:34"), q);
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: ghar walon ko bata diya.");
    expect(d.actions[0]).toMatchObject({ kind: "cook_note", title: "Rekha says something is missing for Thursday", body: "“woh laal wala masala”" });
    expect(d.question).toBeNull();
  });

  it("one word Sorted doesn't know is not passed on, and the reply names the home", () => {
    const d = say("xyz", sharma(week()), at(16, "12:00"));
    expect(d.replies[0]!.body).toBe("*Sharma ghar*: samajh nahi aaya ji. Khane ke liye *Sharma* likhiye. Kuch kam ho to aise: *paneer nahi hai*.");
    expect(d.actions).toEqual([]);
  });

  it("the home's name in Hindi letters starts the visit", () => {
    const d = say("शर्मा", sharma(week()), at(16, "10:32"));
    expect(d.replies[0]!.body.startsWith("*Sharma ghar*\n")).toBe(true);
  });

  it("'Nahi' to a day off names the homes that were not told", () => {
    const ask = say("kal chhutti", sharma(week()), at(16, "12:00"));
    const no = say("Nahi", sharma(week()), at(16, "12:01"), ask.question as OpenQuestion);
    expect(no.replies[0]!.body).toBe("Theek hai ji, Sharma ghar ko nahi bataya.");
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
    expect(one.replies[0]!.body).toBe("*Sharma ghar*: paneer likh liya. Aur kuch? Nahi to *Bas, itna hi* dabaiye.");
    expect(one.actions).toEqual([]);
    const again = one.replies[0]!.list!;
    expect(again.sections.flatMap((x) => x.rows.map((r) => r.title))).not.toContain("Paneer");
    expect(again.sections[0]).toEqual({ title: "Ho gaya", rows: [{ id: "sorted:done", title: "Bas, itna hi" }] });
    const two = say("sorted:miss:tomato", f, at(16, "10:35"), one.question as OpenQuestion);
    expect(two.actions).toEqual([]);
    const read = say("sorted:done", f, at(16, "10:36"), two.question as OpenQuestion);
    expect(read.replies[0]!.body).toBe("*Sharma ghar*: Aaj: tamatar nahi. Kal ke liye: paneer nahi. Sahi hai ji?");
    const done = haan(read, f, at(16, "10:37"));
    expect(done.replies[0]!.body.split("\n\n")[0]).toBe("*Sharma ghar*: paneer aur tamatar ghar walon ko bata diya. Shukriya ji!");
    expect(done.actions[0]).toMatchObject({ type: "report_missing", date: D(16) });
    expect(done.actions.find((a) => a.type === "check_answer")).toMatchObject({ date: D(17), missing: [{ item_id: "paneer", for_meals: ["lunch"] }] });
    expect(done.question).toMatchObject({ type: "confirm_dish" });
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

describe("later days with more or fewer people", () => {
  // Wednesday 16 December, 10:35 AM: today and Thursday are said in the visit message anyway.
  const guests = (date: string, m: "lunch" | "dinner", count: number) => ({ id: `g${date}${m}`, date, meal: m, kind: "guest" as const, count, member_id: "M1", by: "Priya" });
  const out = (date: string, m: "lunch" | "dinner") => ({ id: `o${date}${m}`, date, meal: m, kind: "out" as const, count: 1, member_id: "M2", by: "Rohan" });
  const told = async (f: HomeFacts) => {
    const { visitReply } = await import("./cook.ts");
    return visitReply(f, at(16, "10:35")).replies.map((r) => r.body).join("\n");
  };

  it("says the day, how many and the food, after today and tomorrow and before the question", async () => {
    const text = await told(sharma([...week(), meal(D(22), "dinner", ["matar_paneer", "roti"])], [], { notes: [guests(D(22), "dinner", 3)] }));
    expect(text).toContain("*Mangalvaar 22 December dinner*: 7 log, 3 zyada. Matar paneer aur Roti.");
    expect(text.indexOf("Kal dinner")).toBeLessThan(text.indexOf("Mangalvaar 22"));
    expect(text.indexOf("Mangalvaar 22")).toBeLessThan(text.lastIndexOf("?"));
  });

  it("says nothing of days with the usual number, and tomorrow's guests only once", async () => {
    const f = sharma([...week(), meal(D(22), "dinner", ["roti"])]);
    expect(await told(f)).not.toContain("22 December");
    const text = await told({ ...f, notes: [guests(D(17), "dinner", 2)], meals: f.meals.map((m) => (m.date === D(17) && m.meal === "dinner" ? { ...m, people: 6 } : m)) });
    expect(text.match(/6 log/g)).toHaveLength(1);
    expect(text).not.toContain("zyada");
  });

  it("someone away for days is one line, across the cook's day off", async () => {
    const days = [18, 19, 21, 22].flatMap((d) => [out(D(d), "lunch"), out(D(d), "dinner")]);
    const text = await told(sharma(week(), [], { notes: days }));
    expect(text).toContain("*Shukravaar 18 December se Mangalvaar 22 December*: 3 log, 1 kam.");
    expect(text.match(/1 kam/g)).toHaveLength(1);
  });

  it("one day away with nothing picked is one line, and a day the cook is off is left out", async () => {
    const text = await told(sharma(week(), [], { notes: [out(D(20), "lunch"), out(D(21), "lunch"), out(D(21), "dinner")] }));
    expect(text).toContain("*Somvaar 21 December*: 3 log, 1 kam.");
    expect(text).not.toContain("20 December");
  });

  it("in English for a cook who reads English", async () => {
    const f = sharma([...week(), meal(D(22), "dinner", ["roti"])], [], { notes: [guests(D(22), "dinner", 1), out(D(18), "lunch"), out(D(18), "dinner"), out(D(19), "lunch"), out(D(19), "dinner")] });
    f.cook = { ...f.cook!, language: "en" };
    const text = await told(f);
    expect(text).toContain("*Tuesday 22 December dinner*: 5 people, 1 more. Roti.");
    expect(text).toContain("*Friday 18 December to Saturday 19 December*: 3 people, 1 fewer.");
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
    expect(body).toMatch(/^\*Sharma ghar\*/);
    expect(body).toContain("*Today's lunch* (4 people):");
    expect(body).toContain("*Tomorrow's lunch*: Matar paneer and Roti.");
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
    expect(d.replies[0]!.body.split("\n\n")[0]).toBe("*Sharma ghar*: I've told the family: paneer and tomato (low). Thank you!");
  });

  it("\"English\" or \"Hinglish\" changes her language, answers in the new one and asks the waiting question again", () => {
    const h = sharma(week());
    const v = say("Sharma", h, at(16, "10:32"));
    const d = say("I want english", h, at(16, "10:33"), v.question as OpenQuestion);
    expect(d.actions).toContainEqual({ type: "language", language: "en" });
    expect(d.replies[0]!.body).toContain("okay, English now.");
    expect(d.replies[0]!.body).toContain("Is everything for today and tomorrow at home?");
    expect(d.replies[0]!.buttons).toEqual(["Yes, all there", "Something's missing"]);
    const back = say("hinglish", english(), at(16, "10:34"));
    expect(back.actions).toContainEqual({ type: "language", language: "hinglish" });
    expect(back.replies[0]!.body).toContain("theek hai ji, ab Hinglish.");
  });

  it("an English day off is understood", () => {
    const d = say("day off tomorrow", english(), at(16, "12:00"));
    expect(d.replies[0]!.body).toBe("Day off tomorrow? Shall I tell Sharma ghar?");
  });
});

describe("a whole note, understood by Sorted's own engine", () => {
  const f = sharma(week());
  const check = () => say("Sharma", f, at(16, "10:32")).question as OpenQuestion;
  const kinds = (d: { actions: { type: string }[] }) => d.actions.map((a) => a.type);
  const body = (d: ReturnType<typeof say>) => d.replies.map((r) => r.body).join("\n---\n");

  it("reads back everything she said, and sends nothing before her Haan", () => {
    const q = say("paneer nahi hai, gas bhi khatam, parso nahi aaungi", f, at(16, "10:33"), check());
    expect(body(q)).toBe('*Sharma ghar*: Kal ke liye: paneer nahi. Parso chhutti. Ghar walon ko yeh bhi bata dein: "gas bhi khatam". Sahi hai ji?');
    expect(q.actions).toEqual([]);
    const d = haan(q, f, at(16, "10:34"));
    expect(kinds(d)).toContain("check_answer");
    expect(d.actions).toContainEqual({ type: "leave", household_ids: ["H1"], date: D(18) });
    expect(d.actions).toContainEqual(expect.objectContaining({ kind: "cook_note", body: "“gas bhi khatam”" }));
  });

  it("keeps what is clear and asks only about the unclear part, with buttons", () => {
    const q = say("paneer nahi hai aur woh hari wali cheez bhi", f, at(16, "10:33"), check());
    expect(q.question).toMatchObject({ type: "which_item", missing: [{ item_id: "paneer", status: "out" }] });
    expect(q.replies[0]!.body).toContain("paneer likh liya. *hari wali cheez* matlab kya, ji?");
    const buttons = q.replies[0]!.buttons!;
    expect(buttons.at(-1)).toBe("Kuch aur");
    expect(q.actions).toEqual([]);
    const tapped = say(buttons[0]!, f, at(16, "10:34"), q.question as OpenQuestion);
    expect(tapped.question).toMatchObject({ type: "confirm_missing" });
    expect((tapped.question as { missing: unknown[] }).missing).toHaveLength(2);
  });

  it("still unclear after one question: her own words go to the family, after her Haan", () => {
    const q = say("woh hari wali cheez nahi hai", f, at(16, "10:33"), check());
    const other = say("Kuch aur", f, at(16, "10:34"), q.question as OpenQuestion);
    expect(body(other)).toBe("*Sharma ghar*: uska naam likh ya bol dijiye.");
    const still = say("arre wohi patte wali", f, at(16, "10:35"), other.question as OpenQuestion);
    expect(body(still)).toContain('Ghar walon ko yeh bhi bata dein: "hari wali cheez: arre wohi patte wali". Sahi hai ji?');
    const d = haan(still, f, at(16, "10:36"));
    expect(d.actions).toContainEqual(expect.objectContaining({ kind: "cook_note" }));
  });

  it("never takes 'hai' as missing: one thing is there, the other isn't", () => {
    const q = say("aloo hai par paneer nahi", f, at(16, "10:33"), check());
    expect((q.question as { missing: { item_id: string }[] }).missing.map((m) => m.item_id)).toEqual(["paneer"]);
  });

  it("'paneer mil gaya' during the read-back takes it off, and the check is asked again", () => {
    const q = say("paneer nahi hai", f, at(16, "10:33"), check());
    const d = say("paneer mil gaya", f, at(16, "10:34"), q.question as OpenQuestion);
    expect(d.actions).toEqual([]);
    expect(d.question).toMatchObject({ type: "check" });
  });

  it("'paneer' then a lone 'hai' never sends paneer as missing", () => {
    const q = say("paneer", f, at(16, "10:33"), check());
    const d = say("hai", f, at(16, "10:34"), q.question as OpenQuestion);
    expect(d.actions).toEqual([]);
    expect(d.question).toBe("keep");
  });

  it("a question is not a missing thing", () => {
    const d = say("bhindi bana doon kya", f, at(16, "10:33"), check());
    expect(d.question).toBe("keep");
    expect(kinds(d)).toEqual(["event", "last_home"]);
  });

  it("leave takes real days, and 'chhutti nahi hai' is not a leave", () => {
    const many = say("kal aur parso nahi aaungi", f, at(16, "12:00"));
    expect(body(many)).toBe("Kal aur parso chhutti? Sharma ghar ko bata dein?");
    const d = say("Haan", f, at(16, "12:01"), many.question as OpenQuestion);
    expect(d.actions.filter((a) => a.type === "leave").map((a) => (a as { date: string }).date)).toEqual([D(17), D(18)]);
    expect(d.replies).toHaveLength(1);
    expect(body(say("3 din ki chhutti chahiye", f, at(16, "12:00")))).toBe("Kal se Shanivaar tak chhutti? Sharma ghar ko bata dein?");
    expect(say("25 tarikh ko chhutti", f, at(16, "12:00")).question).toMatchObject({ date: D(25) });
    expect(say("chhutti nahi hai kal aaungi", f, at(16, "12:00")).question).toBe("keep");
  });

  it("a home's name with news in it is news for that home, not a hello", () => {
    const mehta = { ...sharma(week()), household: { ...f.household, id: "H2", name: "Mehta ghar" } } as HomeFacts;
    const d = say("sharma atta khatam", [f, mehta], at(16, "10:33"));
    expect(d.question).toMatchObject({ type: "confirm_missing", household_id: "H1", missing: [{ item_id: "atta" }] });
    expect(say("sharma ji", [f, mehta], at(16, "10:33")).actions).toContainEqual(expect.objectContaining({ type: "menu_given", household_id: "H1" }));
    // No name and two homes: which one is asked, and what she said is not lost.
    const q = say("paneer khatam", [f, mehta], at(16, "10:33"));
    expect(q.question).toMatchObject({ type: "which_home", note: { text: "paneer khatam" } });
    for (const answer of ["2", "Mehta"]) expect(say(answer, [f, mehta], at(16, "10:34"), q.question as OpenQuestion).question).toMatchObject({ type: "confirm_missing", household_id: "H2", missing: [{ item_id: "paneer" }] });
  });

  it("a photo or a silent voice note gets its own reply, never 'samajh nahi aaya'", () => {
    expect(body(say("", f, at(16, "10:33"), check()))).toContain("Likh ya bol dijiye.");
    expect(body(say("", f, at(16, "10:33"), check(), { voice: true }))).toContain("awaaz saaf nahi aayi");
  });

  it("speaks English to a cook who chose it", () => {
    const e = { ...f, cook: { ...f.cook!, language: "en" } } as HomeFacts;
    const q = say("no paneer, gas is over", e, at(16, "10:33"), say("Sharma", e, at(16, "10:32")).question as OpenQuestion);
    expect(body(q)).toMatch(/paneer missing\. I'll also tell the family: "gas is over"\. Is that right\?$/);
  });

  it("a misheard name is offered as the nearest-sounding things in this home's food", () => {
    const q = say("कमाकर खत्म", f, at(16, "10:33"), check(), { voice: true });
    expect(q.question).toMatchObject({ type: "which_item" });
    expect(q.replies[0]!.buttons).toContain("Tamatar");
    expect(q.actions).toEqual([]);
  });

  it("a garbled voice note is asked for once more, then read back before the family gets it", () => {
    const first = say("हर जी बढ़ोतरी", f, at(16, "10:33"), check(), { voice: true });
    expect(first.question).toMatchObject({ type: "say_again", back: { type: "check" } });
    expect(first.actions).toEqual([]);
    const clear = say("sab hai", f, at(16, "10:34"), first.question as OpenQuestion, { voice: true });
    expect(kinds(clear)).toContain("check_answer");
    const again = say("हर जी बढ़ोतरी", f, at(16, "10:34"), first.question as OpenQuestion, { voice: true });
    expect(again.question).toMatchObject({ type: "confirm_note" });
    expect(again.actions).toEqual([]);
  });

  it("a garbled 'bana … gaya' never marks food cooked", () => {
    expect(kinds(say("bhi bhi bana jo gaya", f, at(16, "12:00"), null, { voice: true, last_home: { household_id: "H1", at: at(16, "11:50").toISOString() } }))).toEqual([]);
  });

  it("a voice 'aaj yahin aaungi' may be a lost 'nahi': the day off is asked, never assumed", () => {
    const d = say("आज यहीं आऊँगा", f, at(16, "09:00"), null, { voice: true });
    expect(d.question).toMatchObject({ type: "confirm_leave", date: D(16) });
    expect(d.actions).toEqual([]);
    expect(say("aaj aaungi", f, at(16, "09:00")).question).toBe("keep"); // typed, it is what it says
  });

  it("a misheard name is still found with 'khatam hone wala hai' after it", () => {
    const q = say("कमाकर खत्म होने वाला है", f, at(16, "10:33"), check(), { voice: true });
    expect(q.replies[0]!.buttons).toContain("Tamatar");
    expect((q.question as { things: unknown[] }).things).toMatchObject([{ status: "low" }]);
  });
});

describe("what she says she will make, against the plan", () => {
  // Today lunch aloo gobi, dinner rajma; tomorrow lunch matar paneer.
  const now = at(16, "10:00");
  const check = () => {
    const f = sharma(week());
    return { f, open: say("Sharma", f, now).question as OpenQuestion };
  };

  it("shows the plan when the dish is another one, and her words still go to the family after her Haan", () => {
    const { f, open } = check();
    const d = say("aaj bhindi masala banaungi, aloo nahi hai", f, now, open);
    expect(d.replies[0]!.body).toMatch(/^\*Sharma ghar\*: plan yeh hai:\n\*AAJ LUNCH\*: Aloo gobi/i);
    expect(d.replies[0]!.body).toContain("bhindi masala banaungi");
    expect(d.actions).toEqual([]);
    expect(d.question).toMatchObject({ type: "confirm_missing", missing: [{ item_id: "potato", status: "out" }] });
    expect(haan(d, f, now).actions.some((a) => a.type === "event" && a.kind === "cook_note")).toBe(true);
  });

  it("takes the planned dish as an okay: nothing for the family, and the check still waits", () => {
    const { f, open } = check();
    const d = say("aaj rajma banaungi", f, now, open);
    expect(d.actions).toEqual([]);
    expect(d.question).toBe("keep");
    expect(d.replies[0]!.body).not.toContain("plan yeh hai");
  });

  it("asks the read-back again after explaining, when she didn't understand", () => {
    const { f, open } = check();
    const first = say("aloo nahi hai", f, now, open);
    const d = say("samajh nahi aaya", f, now, first.question as OpenQuestion);
    expect(d.question).toBe("keep");
    expect(d.replies.at(-1)!.buttons).toEqual(["Haan ji", "Nahi"]);
    expect(d.replies.at(-1)!.body).toContain("aloo nahi");
  });
});

describe("read back as missing and never answered", () => {
  const f = sharma(week());
  const asked = () => say("paneer nahi hai", f, at(16, "10:35"), say("Sharma", f, at(16, "10:32")).question as OpenQuestion).question as OpenQuestion;

  it("asks the cook once more after 15 minutes, and tells the family nothing", () => {
    const q = asked();
    expect(sweepHome(f, q, at(16, "10:49")).once).toBeUndefined();
    const s = sweepHome(f, q, at(16, "10:50"));
    expect(s.actions).toEqual([]);
    expect(s.once!.reply.body).toMatch(/^\*Sharma ghar\*: ek baar bata dijiye ji\. .*paneer nahi.*Sahi hai ji\?$/);
    expect(s.once!.reply.buttons).toEqual(["Haan ji", "Nahi"]);
    // The same key every minute, so it goes out once.
    expect(sweepHome(f, q, at(16, "11:10")).once!.key).toBe(s.once!.key);
  });

  it("a late yes puts it on the list; a no puts nothing there", () => {
    const q = asked();
    expect(say("Haan ji", f, at(16, "11:00"), q).actions.some((a) => a.type === "check_answer" && a.missing[0]?.item_id === "paneer")).toBe(true);
    expect(say("Nahi", f, at(16, "11:00"), q).actions).toEqual([]);
  });

  it("says nothing once it is answered or too old", () => {
    expect(sweepHome(f, null, at(16, "11:00")).once).toBeUndefined();
    expect(sweepHome(f, asked(), at(16, "13:40")).once).toBeUndefined();
  });
});

describe("a missing thing said with a question, and a read-back turned down", () => {
  const f = sharma(week());
  const now = at(16, "11:10");
  const asked = () => { const d = say("paneer nahi hai", f, now); expect(d.question).toMatchObject({ type: "confirm_missing" }); return d.question as OpenQuestion; };
  const lists = (d: ReturnType<typeof say>) => d.actions.some((a) => a.type === "check_answer" || a.type === "report_missing");

  it("keeps the thing when she also asks something, and only after her Haan", () => {
    for (const [t, id] of [["tamatar khatam hai kya aap mangwa doge", "tomato"], ["paneer khatam ho gaya kab aayega", "paneer"], ["paneer nahi hai kya banau", "paneer"]] as const) {
      const d = say(t, f, now);
      expect(d.question, t).toMatchObject({ type: "confirm_missing", missing: [{ item_id: id }] });
      expect(lists(d), t).toBe(false);
      expect(lists(say("Haan ji", f, now, d.question as OpenQuestion)), t).toBe(true);
    }
    expect(say("paneer nahi hai kya", f, now).question).not.toMatchObject({ type: "confirm_missing" });
  });

  it("mat mangwao, rehne do, cancel or mil gaya drops it", () => {
    for (const t of ["nahi mat mangwao", "mat mangwao", "rehne do", "cancel", "paneer rehne do", "paneer ki zaroorat nahi hai", "haan mil gaya", "mil gaya", "नहीं मत मंगवाओ"]) {
      const d = say(t, f, now, asked());
      expect(lists(d), t).toBe(false);
      expect(d.question, t).toMatchObject({ type: "what_missing" });
    }
  });

  it("haan about coming or finding is not a yes to what was asked", () => {
    for (const t of ["haan aa rahi hoon", "haan bas pahunch rahi hoon", "haan ji nikal gayi hoon"]) {
      const d = say(t, f, now, asked());
      expect(lists(d), t).toBe(false);
    }
    const cooked: OpenQuestion = { type: "confirm_cooked", household_id: "H1", meal_ids: [f.meals[0]!.id], check: null, expires_at: at(16, "14:00").toISOString() };
    const check = { type: "check", household_id: "H1", date: D(17), meal_ids: [], expires_at: at(16, "14:00").toISOString() } as OpenQuestion;
    for (const q of [cooked, check]) for (const t of ["haan aa rahi hoon", "haan ji nikal gayi hoon", "haan mil gaya"]) {
      const d = say(t, f, now, q);
      expect(d.actions, `${q.type} ${t}`).toEqual([]);
      expect(d.question, `${q.type} ${t}`).toBe("keep");
    }
  });
});

describe("have you reached the home?", () => {
  const f = sharma(week());
  const ask = (h: HomeFacts, time: string, open: OpenQuestion | null = null, last: { household_id: string; at: string } | null = null, day = 16) => arrivalAsk(h, open, at(day, time), last);
  const arrived = () => ask(f, "10:45")!.question;
  const twice = { schedule: { ...f.schedule!, second_arrives_at: "18:30" } };

  it("is asked 15 minutes after the usual time, once a visit", () => {
    expect(ask(f, "10:44")).toBeNull();
    const a = ask(f, "10:45")!;
    expect(a.reply).toEqual({ household_id: "H1", body: "*Sharma ghar*: kya aap ghar par hain?", buttons: ["Haan ji", "Aaj nahi"] });
    expect(ask(f, "11:00")!.key).toBe(a.key);
    expect(ask(f, "11:20")).toBeNull();
    const en = { ...f, cook: { ...f.cook!, language: "en" as const } };
    expect(ask(en, "10:45")!.reply).toMatchObject({ body: "*Sharma ghar*: have you reached the home?", buttons: ["Yes", "Not today"] });
  });

  it("stays quiet on a day off, on leave, and before the cook has said Haan", () => {
    expect(ask(f, "10:45", null, null, 20)).toBeNull(); // Sunday
    expect(ask({ ...f, schedule: { ...f.schedule!, leave_dates: [D(16)] } }, "10:45")).toBeNull();
    expect(ask({ ...f, cook: { ...f.cook!, consent_at: null } }, "10:45")).toBeNull();
  });

  it("stays quiet when no food is planned, or it is already cooked", () => {
    expect(ask(sharma([]), "10:45")).toBeNull();
    const all = (x: object) => ({ ...f, meals: f.meals.map((m) => ({ ...m, ...x })) });
    expect(ask(all({ cooked_at: at(16, "09:00").toISOString() }), "10:45")).toBeNull();
    expect(ask(all({ no_cooking: "eating_out" }), "10:45")).toBeNull();
  });

  it("stays quiet when the cook has written or tapped today, but not because of yesterday", () => {
    expect(ask({ ...f, last_cook_message_at: at(16, "08:00").toISOString() }, "10:45")).toBeNull();
    expect(ask({ ...f, last_cook_message_at: at(15, "11:30").toISOString() }, "10:45")).not.toBeNull();
    expect(ask({ ...f, meals: f.meals.map((m) => ({ ...m, started_at: at(16, "10:35").toISOString() })) }, "10:45")).toBeNull();
  });

  it("stays quiet while another question or another home is being talked about", () => {
    const q = say("Sharma", f, at(16, "10:20")).question as OpenQuestion;
    expect(ask(f, "10:45", q)).toBeNull();
    expect(ask(f, "10:45", null, { household_id: "H2", at: at(16, "10:30").toISOString() })).toBeNull();
  });

  it("the evening visit is asked about on its own", () => {
    const h = { ...f, ...twice, last_cook_message_at: at(16, "10:40").toISOString() };
    expect(ask(h, "10:45")).toBeNull();
    expect(ask(h, "18:45")).not.toBeNull();
    expect(ask({ ...h, last_cook_message_at: at(16, "17:00").toISOString() }, "18:45")).toBeNull();
  });

  it("Haan ji, or 'aa gayi hoon', gets today's and tomorrow's food", () => {
    const menu = say("Sharma", f, at(16, "10:50"));
    for (const t of ["Haan ji", "main aa gayi hoon", "namaste"]) {
      const d = say(t, f, at(16, "10:50"), arrived());
      expect(d.replies, t).toEqual(menu.replies);
      expect(d.question, t).toEqual(menu.question);
    }
  });

  it("Aaj nahi is a day off for this home at once, and the family is told", () => {
    const d = say("Aaj nahi", f, at(16, "10:50"), arrived());
    expect(d.replies.map((r) => r.body)).toEqual(["*Sharma ghar*: theek hai ji, ghar walon ko bata diya."]);
    expect(d.actions).toMatchObject([{ type: "leave", household_ids: ["H1"], date: D(16) }, { type: "event", kind: "cook_leave", title: "Rekha isn't coming today", body: expect.stringContaining("Today's food is up to you.") }]);
    expect(d.question).toBeNull();
  });

  it("any other nahi is asked about first, and coming late is not a day off", () => {
    expect(say("Nahi", f, at(16, "10:50"), arrived())).toMatchObject({ actions: [], question: { type: "confirm_leave" } });
    for (const t of ["abhi nahi, 10 minute", "main late aaungi", "raaste mein hoon", "ruko"]) expect(say(t, f, at(16, "10:50"), arrived()).actions.some((a) => a.type === "leave"), t).toBe(false);
  });

  it("something said instead is still taken for this home", () => {
    expect(say("paneer nahi hai", f, at(16, "10:50"), arrived()).question).toMatchObject({ type: "confirm_missing", household_id: "H1" });
  });

  it("nahi with the day coming is today off, after a yes", () => {
    for (const t of ["nahi kal aaungi", "nahi aaj chutti hai", "nahi main aaj chhutti par hoon", "Nahi"]) {
      const d = say(t, f, at(16, "10:50"), arrived());
      expect(d.question, t).toMatchObject({ type: "confirm_leave", date: D(16) });
      expect(d.replies[0]!.body, t).toBe("Aaj chhutti? Sharma ghar ko bata dein?");
    }
    expect(say("kal nahi aaungi", f, at(16, "10:50"), arrived()).question).toMatchObject({ type: "confirm_leave", date: D(17) });
  });

  it("being at the home, in any words, gets the food", () => {
    const menu = say("Sharma", f, at(16, "10:50")).replies;
    for (const t of ["ghar par hoon", "ghar mein hoon didi", "haan pahunch gayi", "haan ghar par hoon", "reached", "main pahunch gaya", "ok ji"]) expect(say(t, f, at(16, "10:50"), arrived()).replies, t).toEqual(menu);
  });

  it("on the way gets one okay, and the buttons still work after it", () => {
    for (const t of ["aa rahi hu", "nahi abhi raste mein hoon", "not reached yet", "10 minute mein aa rahi hoon", "abhi nahi", "raaste mein hoon", "ruko"]) {
      const d = say(t, f, at(16, "10:50"), arrived());
      expect(d, t).toMatchObject({ replies: [{ body: "*Sharma ghar*: theek hai ji." }], actions: [], question: "keep" });
    }
  });

  it("nahi nahi, main aa rahi hoon is not a day off", () => {
    for (const q of [null, arrived()]) expect(JSON.stringify(say("nahi nahi main aa rahi hoon", f, at(16, "10:50"), q)), String(q)).not.toContain("leave");
    expect(say("aaj nahi kal aaungi", f, at(16, "10:50")).question).toMatchObject({ type: "confirm_leave", date: D(16) });
    expect((say("aaj nahi kal aaungi", f, at(16, "10:50")).question as { dates?: string[] }).dates ?? [D(16)]).toEqual([D(16)]);
  });

  it("is never asked again, whatever the reply, and news is kept", () => {
    for (const t of ["Kuch kam hai", "sab khatam hai", "main late aaungi", "gas khatam hai", "kya?", "🙂", "paneer nahi hai", "xyz", "", "thank you", "Ho gaya", "Shuru", "Haan samajh gayi"]) {
      const d = say(t, f, at(16, "10:50"), arrived());
      expect(JSON.stringify(d.replies), t).not.toContain("aap ghar par hain");
    }
    // Its buttons still work after other news, until the cooking starts.
    for (const t of ["main late aaungi", "gas khatam hai", "xyz"]) expect(say(t, f, at(16, "10:50"), arrived()).question, t).toBe("keep");
    for (const t of ["Ho gaya", "Shuru"]) expect(say(t, f, at(16, "10:50"), arrived()).question, t).not.toBe("keep");
    expect(say("Kuch kam hai", f, at(16, "10:50"), arrived()).question).toMatchObject({ type: "what_missing" });
    expect(say("sab khatam hai", f, at(16, "10:50"), arrived()).question).toMatchObject({ type: "what_missing" });
  });

  it("what somebody told the cook is passed on, never a missing thing", () => {
    expect(say("didi ne bola aaj mat aao", f, at(16, "10:50")).question).toBe("keep");
    expect(say("didi ne bola aaj mat aao, paneer khatam hai", f, at(16, "10:50")).question).toMatchObject({ type: "confirm_missing" });
  });

  it("a late Aaj nahi still counts, and an unanswered morning doesn't hide the evening", () => {
    expect(say("Aaj nahi", f, at(16, "15:00"), arrived()).actions[0]).toMatchObject({ type: "leave", date: D(16) });
    expect(ask({ ...f, ...twice }, "18:45", arrived())).not.toBeNull();
  });

  it("Aaj nahi after lunch was cooked is only the rest of the day", () => {
    const h = { ...f, ...twice, meals: f.meals.map((m) => (m.meal === "lunch" ? { ...m, cooked_at: at(16, "12:00").toISOString() } : m)) };
    const d = say("Aaj nahi", h, at(16, "18:50"), ask(h, "18:45")!.question);
    expect(d.actions).toMatchObject([{ type: "event", kind: "cook_leave", title: "Rekha isn't coming back today" }]);
  });

  it("STOP, or 'mujhe message mat bhejo', stops it", () => {
    for (const t of ["STOP", "mujhe message mat bhejo", "please don't message me"]) expect(say(t, f, at(16, "10:50"), arrived()), t).toMatchObject({ actions: [{ type: "no_asking" }], question: null });
    expect(say("paneer mat bhejo", f, at(16, "10:50")).actions.some((a) => a.type === "no_asking")).toBe(false);
  });
});

describe("answers that come late, or are about something else", () => {
  const f = sharma(week());
  const asked = () => say("paneer nahi hai", f, at(16, "10:35"), say("Sharma", f, at(16, "10:32")).question as OpenQuestion).question as OpenQuestion;

  it("a yes hours later still puts it on the list; other words are said afresh", () => {
    expect(say("Haan ji", f, at(16, "16:00"), asked()).actions.some((a) => a.type === "check_answer" && a.missing[0]?.item_id === "paneer")).toBe(true);
    const d = say("aloo khatam", f, at(16, "16:00"), asked());
    expect((d.question as Extract<OpenQuestion, { type: "confirm_missing" }>).missing.map((m) => m.item_id)).toEqual(["potato"]);
    expect(say("Haan ji", f, at(17, "09:00"), asked()).actions).toEqual([]);
  });

  it("more things added don't bring a second reminder", () => {
    const q = asked();
    const more = say("aloo bhi nahi hai", f, at(16, "10:52"), q).question as OpenQuestion;
    expect(sweepHome(f, more, at(16, "11:00")).once).toBeUndefined();
    expect(sweepHome(f, more, at(16, "11:08")).once!.key).toBe(sweepHome(f, q, at(16, "10:51")).once!.key);
  });

  it("'haan pahunch gayi' is not a yes to a question about stock, cooking or a read-back", () => {
    for (const t of ["haan pahunch gayi", "haan ghar par hoon"]) {
      expect(say(t, f, at(16, "10:36"), asked()).actions, t).toEqual([]);
      expect(say(t, f, at(16, "10:36"), say("Sharma", f, at(16, "10:32")).question as OpenQuestion).actions.some((a) => a.type === "check_answer" || a.type === "cooked"), t).toBe(false);
    }
  });
});

describe("mistakes found by reading whole chats", () => {
  const f = sharma(week());
  const mehta: HomeFacts = { ...f, household: { ...f.household, id: "H2", name: "Mehta ghar" } };
  const missing = (h: HomeFacts | HomeFacts[] = f, t = at(16, "10:35")) => say("paneer nahi hai", h, t, null, { last_home: { household_id: "H1", at: at(16, "10:34").toISOString() } }).question as OpenQuestion;
  const paneerSaved = (d: CookDecision) => d.actions.some((a) => (a.type === "report_missing" || a.type === "check_answer") && a.missing.some((m) => m.item_id === "paneer"));

  it("'theek hai ji', 'ok ji', 'hanji', 'yes please' are a yes at joining, to the dishes and to a read-back", () => {
    const fresh = { ...f, cook: { ...f.cook!, consent_at: null } };
    const join = say("Sharma", fresh, at(16, "10:30")).question as OpenQuestion;
    const dishes = say("Haan ji", f, at(16, "10:33"), say("Sharma", f, at(16, "10:32")).question as OpenQuestion).question as OpenQuestion;
    expect(dishes.type).toBe("confirm_dish");
    for (const t of ["theek hai ji", "ok ji", "hanji", "yes please"]) {
      expect(say(t, fresh, at(16, "10:31"), join).actions[0], t).toMatchObject({ type: "consent" });
      expect(say(t, f, at(16, "10:34"), dishes).actions.some((a) => a.type === "dish_confirmed"), t).toBe(true);
      expect(paneerSaved(say(t, f, at(16, "10:36"), missing())), t).toBe(true);
    }
    for (const t of ["thank you", "acha", "please", "hai"]) expect(paneerSaved(say(t, f, at(16, "10:36"), missing())), t).toBe(false);
  });

  it("a day off in between: the read-back comes back in the same message, whatever the answer", () => {
    const leave = say("kal nahi aaungi", f, at(16, "10:36"), missing());
    expect(leave.question).toMatchObject({ type: "confirm_leave", waiting: [{ type: "confirm_missing" }] });
    for (const t of ["Haan ji", "Nahi"]) {
      const d = say(t, f, at(16, "10:37"), leave.question as OpenQuestion);
      expect(d.replies).toHaveLength(1);
      expect(d.replies[0]!.body).toMatch(/paneer nahi\. Sahi hai ji\?$/);
      expect(paneerSaved(say("Haan ji", f, at(16, "10:38"), d.question as OpenQuestion))).toBe(true);
    }
  });

  it("another home in between: it waits until that home is done, or this one is named again", () => {
    const homes = [f, mehta];
    const there = say("Mehta", homes, at(16, "10:36"), missing(homes));
    expect(there.question).toMatchObject({ household_id: "H2", waiting: [{ household_id: "H1" }] });
    expect(there.replies.map((r) => r.body).join()).not.toContain("paneer nahi");
    const checked = say("Haan ji", homes, at(16, "10:37"), there.question as OpenQuestion);
    const done = say("Theek hai", homes, at(16, "10:38"), checked.question as OpenQuestion);
    expect(done.replies).toHaveLength(1);
    expect(done.replies[0]!.body).toMatch(/\*Sharma ghar\*: .*paneer nahi\. Sahi hai ji\?$/);
    expect(done.question).toMatchObject({ type: "confirm_missing", household_id: "H1" });

    const back = say("Sharma", homes, at(16, "10:37"), there.question as OpenQuestion);
    expect(back.replies.at(-1)!.body).toMatch(/paneer nahi\. Sahi hai ji\?$/);
    expect(paneerSaved(say("Haan ji", homes, at(16, "10:38"), back.question as OpenQuestion))).toBe(true);
  });

  it("a yes the next morning reads it back once more, then saves it", () => {
    const d = say("Haan ji", f, at(17, "09:00"), missing(f, at(16, "20:30")));
    expect(d.actions).toEqual([]);
    expect(d.replies[0]!.body).toMatch(/paneer nahi\. Sahi hai ji\?$/);
    expect(paneerSaved(say("Haan ji", f, at(17, "09:01"), d.question as OpenQuestion))).toBe(true);
    // Two days later it is only a yes.
    expect(say("Haan ji", f, at(18, "21:00"), missing(f, at(16, "20:30"))).question).not.toMatchObject({ type: "confirm_missing" });
  });

  it("the dishes of a day off are not asked about", () => {
    const q = say("paneer nahi hai aur kal nahi aaungi", f, at(16, "10:35"), say("Sharma", f, at(16, "10:32")).question as OpenQuestion).question as OpenQuestion;
    const d = say("Haan ji", f, at(16, "10:36"), q);
    expect(d.replies[0]!.body).toContain("AAJ LUNCH");
    expect(d.replies[0]!.body).not.toContain("KAL LUNCH");
  });

  it("'start' after Stop undoes it, and the menu isn't locked; without a Stop it is still the cooking", () => {
    expect(say("start", f, at(16, "10:35"), null, { cook: { id: "C1", stopped: true } }).actions).toEqual([{ type: "asking_ok" }]);
    expect(say("start", f, at(16, "10:35")).actions.some((a) => a.type === "asking_ok")).toBe(false);
  });

  it("tomorrow's things are not called there while one is still to be bought", () => {
    const ts = at(16, "09:00").toISOString();
    const row = { ...f.list[0], id: "L1", item_id: "rajma", name: "Rajma", for_date: D(17), for_meals: ["lunch"], bought_at: null } as HomeFacts["list"][number];
    const h = { ...f, meals: f.meals.map((m) => (m.date === D(17) ? { ...m, checked_at: ts, checked_by: "cook" as const, picked_at: at(15, "20:00").toISOString() } : m)) };
    const line = (list: HomeFacts["list"]) => say("Sharma", { ...h, list }, at(16, "10:32")).replies[0]!.body.split("\n").find((l) => l.startsWith("*Kal lunch*"))!;
    expect(line([])).toContain("Saamaan hai.");
    expect(line([row])).not.toContain("Saamaan hai");
  });

  it("asks for Hindi in more ways", () => {
    for (const t of ["hindi me likho", "hindi mein likhiye ji", "english nahi aati", "i can't read english"]) expect(parseCook(t), t).toEqual({ kind: "language", language: "hinglish" });
    expect(parseCook("english me likho")).toEqual({ kind: "language", language: "en" });
  });

  it("says which dal and brinjal in the cook's words, never '2 for bharta'", () => {
    const n = (item_id: string, name: string, names: string[]) => spokenName({ item_id, name, names } as never);
    expect(n("big_brinjal", "Big brinjal (for bharta)", ["bharta baingan"])).toBe("bharta baingan");
    expect(n("moong_dal", "Moong dal (yellow)", ["moong dal", "moong"])).toBe("moong dal");
    expect(n("whole_urad", "Whole urad (black)", ["sabut urad"])).toBe("sabut urad");
    expect(n("atta", "Wheat flour (atta)", ["gehu ka atta"])).toBe("atta");
  });

  it("small words: one person, a heading that fits, and a capital I", () => {
    const w = waWords("en");
    expect(w.people(1, null)).toBe("1 person");
    for (const m of ["breakfast", "lunch", "dinner"] as const) expect(w.insteadOf(w.today(m)).length).toBeLessThanOrEqual(24);
    expect(say("", { ...f, cook: { ...f.cook!, language: "en" } }, at(16, "10:35")).replies[0]!.body).toContain(": I can't see pictures");
  });
});
