import { describe, expect, it } from "vitest";
import { pronouns } from "./pronouns.ts";
import { COOK_WORDS } from "./cookApp.ts";
import { parseCook } from "../conversation/cook.ts";

describe("words about the cook", () => {
  it("are neutral unless the home said otherwise", () => {
    for (const g of [null, undefined]) {
      const p = pronouns(g);
      expect(`${p.They} check${p.s} it while ${p.theyre} there, in ${p.their} Hisaab`).toBe("They check it while they're there, in their Hisaab");
      expect(`${p.they} ${p.has} left`).toBe("they have left");
    }
  });

  it("follow the gender the home set", () => {
    const she = pronouns("female");
    const he = pronouns("male");
    expect(`${she.They} check${she.s} it, ${she.their} number, thank ${she.them}`).toBe("She checks it, her number, thank her");
    expect(`${he.They} check${he.s} it, ${he.their} number, thank ${he.them}`).toBe("He checks it, his number, thank him");
    expect(`${he.theyll} cook, ${he.they} ${he.has} left`).toBe("he'll cook, he has left");
  });

  it("the cook's own app never uses a feminine or masculine verb for the cook", () => {
    // Hinglish and Hindi are the two of the seven that mark gender on "you ..." verbs.
    for (const [key, phrase] of Object.entries(COOK_WORDS)) {
      expect(phrase[0], key).not.toMatch(/\baap\b[^.?]*\b\w+(ti|te) (hain|ho)\b|\b(karungi|karunga|aaungi|aaunga|rahi hoon|raha hoon)\b/i);
      expect(phrase[1], key).not.toMatch(/(^|\s)आप\s[^।?]*(ती|ते) (हैं|हो)|ूँगी|ूंगी|ूँगा|ूंगा|रही हूँ|रहा हूँ/);
    }
  });

  it("the bot understands a cook of any gender", () => {
    expect(parseCook("kal nahi aaunga")).toEqual({ kind: "leave", when: "tomorrow" });
    expect(parseCook("kal nahi aaungi")).toEqual({ kind: "leave", when: "tomorrow" });
    expect(parseCook("shuru kar raha hoon")).toEqual({ kind: "started" });
    expect(parseCook("shuru kar rahi hoon")).toEqual({ kind: "started" });
  });
});
