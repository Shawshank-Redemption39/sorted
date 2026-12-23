import { describe, expect, it } from "vitest";
import { COOK_LANGUAGES, COOK_WORDS, LANGUAGE_NAMES, inScript, listIn, say, type CookWord } from "./cookApp.ts";

const words = Object.keys(COOK_WORDS) as CookWord[];
const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("the cook app's words", () => {
  it("every phrase is written in all seven languages", () => {
    expect(COOK_LANGUAGES).toHaveLength(7);
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual([...COOK_LANGUAGES].sort());
    for (const w of words) {
      expect(COOK_WORDS[w], w).toHaveLength(7);
      for (const p of COOK_WORDS[w]) expect(p.trim().length, w).toBeGreaterThan(0);
    }
  });

  it("every language keeps the same blanks to fill in", () => {
    for (const w of words) for (const p of COOK_WORDS[w]) expect(slots(p), w).toBe(slots(COOK_WORDS[w][0]));
  });

  it("each language is written in its own script", () => {
    const script = { hi: /[\u0900-\u097F]/, ne: /[\u0900-\u097F]/, bho: /[\u0900-\u097F]/, kn: /[\u0C80-\u0CFF]/, te: /[\u0C00-\u0C7F]/ } as const;
    for (const w of words) {
      const p = COOK_WORDS[w];
      // Hinglish and English are Roman script only.
      expect(/[^\u0000-\u024F\u2000-\u206F·…]/.test(p[0]), `${w} hinglish`).toBe(false);
      expect(/[^\u0000-\u024F\u2000-\u206F·…]/.test(p[6]), `${w} en`).toBe(false);
      for (const [lang, re] of Object.entries(script)) {
        const text = p[COOK_LANGUAGES.indexOf(lang as "hi")]!;
        expect(re.test(text), `${w} ${lang}`).toBe(true);
      }
    }
  });

  it("fills in the blanks and joins lists her way", () => {
    expect(say("hinglish", "people", { n: 4 })).toBe("4 log");
    expect(say("en", "people", { n: 4 })).toBe("4 people");
    expect(say("hinglish", "spice_mild")).toBe("Kam teekha");
    expect(say("hi", "spice_hot")).toBe("ज़्यादा तीखा");
    expect(say("kn", "homes_count", { n: 2 })).toBe("2 ಮನೆ");
    expect(say("hinglish", "home_added", { home: "Gupta ghar" })).toBe("Gupta ghar jud gaya");
    expect(say("hinglish", "waiting_n", { n: 2 })).toBe("2 ghar abhi baaki");
    expect(say("hinglish", "tell_home_n", { home: "Gupta ghar", n: 2 })).toBe("Gupta ghar ko batao · 2");
    expect(say("hinglish", "dish_done_q", { dish: "Rajma chawal" })).toBe("Rajma chawal ban gaya?");
    expect(say("hinglish", "item_out")).toBe("Khatam");
    expect(listIn("hinglish", ["aloo", "gobi", "tamatar"])).toBe("aloo, gobi aur tamatar");
    expect(listIn("en", ["aloo"])).toBe("aloo");
  });

  it("picks a name in her script when the catalog has one", () => {
    expect(inScript("hi", ["tamatar", "टमाटर"])).toBe("टमाटर");
    expect(inScript("kn", ["tamatar", "टमाटर"])).toBeNull();
    expect(inScript("hinglish", ["टमाटर"])).toBeNull();
  });
});
