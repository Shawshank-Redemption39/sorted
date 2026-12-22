import { describe, expect, it } from "vitest";
import {
  HOUSE_CODE_ALPHABET,
  extractJoinCode,
  formatHouseCode,
  generateHouseCode,
  normalizeHouseCode,
  normalizeUsername,
  usernameKey,
  whichHome,
  type CookHome,
} from "./index.ts";

describe("house codes", () => {
  it("are 8 characters from the 31 safe ones", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateHouseCode();
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    }
    expect(HOUSE_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it("accept the way people type or read them", () => {
    expect(normalizeHouseCode("kx7m-42rd")).toBe("KX7M42RD");
    expect(normalizeHouseCode(" KX7M 42RD ")).toBe("KX7M42RD");
    expect(formatHouseCode("KX7M42RD")).toBe("KX7M-42RD");
  });

  it("refuse look-alikes and wrong lengths instead of guessing", () => {
    expect(normalizeHouseCode("KX7M42R0")).toBeNull(); // zero
    expect(normalizeHouseCode("KX7M42RO")).toBeNull(); // letter O
    expect(normalizeHouseCode("KX7M42R")).toBeNull();
  });

  it("are found in a WhatsApp join message", () => {
    expect(extractJoinCode("JOIN KX7M42RD")).toBe("KX7M42RD");
    expect(extractJoinCode("join kx7m-42rd")).toBe("KX7M42RD");
    expect(extractJoinCode("tamatar khatam")).toBeNull();
  });
});

describe("usernames", () => {
  it("are tidied and compared without case", () => {
    expect(normalizeUsername("  Rohan   K ")).toBe("Rohan K");
    expect(usernameKey("ROHAN  k")).toBe("rohan k");
    expect(normalizeUsername("अनीता")).toBe("अनीता");
    expect(normalizeUsername("x")).toBeNull();
    expect(normalizeUsername("<script>")).toBeNull();
  });
});

describe("which home is this message about", () => {
  const mehta: CookHome = { link_id: "L1", household_id: "H1", name: "Mehta ghar", slot_start: "10:00", slot_end: "11:30" };
  const sharma: CookHome = { link_id: "L2", household_id: "H2", name: "Sharma ghar", slot_start: "08:00", slot_end: "09:30" };
  const iyer: CookHome = { link_id: "L3", household_id: "H3", name: "Iyer home", slot_start: null, slot_end: null };

  it("knows a home's name written in Hindi letters", () => {
    expect(whichHome({ message: "शर्मा घर", homes: [mehta, sharma], openConversationLinkId: "L1", now: "10:15" }))
      .toEqual({ kind: "home", link_id: "L2", because: "named" });
    expect(whichHome({ message: "मेहता", homes: [mehta, sharma], openConversationLinkId: null, now: "15:00" }))
      .toEqual({ kind: "home", link_id: "L1", because: "named" });
    // Roman names still match word for word: "sharmila" is not Sharma.
    expect(whichHome({ message: "sharmila", homes: [mehta, sharma], openConversationLinkId: null, now: "15:00" }).kind).toBe("ask");
  });

  it("when two names match, the fuller one wins: 'Test 3397' is not 'Test home'", () => {
    const test: CookHome = { link_id: "L4", household_id: "H4", name: "Test home", slot_start: null, slot_end: null };
    const t3397: CookHome = { link_id: "L5", household_id: "H5", name: "Test 3397", slot_start: null, slot_end: null };
    expect(whichHome({ message: "Test 3397", homes: [test, t3397], openConversationLinkId: "L4", now: "15:00" })).toEqual({ kind: "home", link_id: "L5", because: "named" });
    expect(whichHome({ message: "test", homes: [test, t3397], openConversationLinkId: null, now: "15:00" })).toEqual({ kind: "home", link_id: "L4", because: "named" });
  });

  it("two homes with the same words in their names: the one written exactly so, or it asks; never the home before", () => {
    const old: CookHome = { link_id: "L5", household_id: "H5", name: "Test 3397", slot_start: null, slot_end: null };
    const fresh: CookHome = { link_id: "L6", household_id: "H6", name: "test-3397", slot_start: null, slot_end: null };
    const homes = [mehta, old, fresh];
    expect(whichHome({ message: "test-3397", homes, openConversationLinkId: "L5", now: "10:15" })).toEqual({ kind: "home", link_id: "L6", because: "named" });
    expect(whichHome({ message: "Test 3397", homes, openConversationLinkId: "L6", now: "10:15" })).toEqual({ kind: "home", link_id: "L5", because: "named" });
    const d = whichHome({ message: "test 3397 ka menu", homes, openConversationLinkId: "L1", now: "10:15" });
    expect(d).toMatchObject({ kind: "ask", because: "same_name", options: [{ link_id: "L5" }, { link_id: "L6" }] });
  });

  it("a longer name than any of hers is no home of hers: 'Test-3397' is not 'Test home'", () => {
    const test: CookHome = { link_id: "L4", household_id: "H4", name: "Test home", slot_start: null, slot_end: null };
    const homes = [test, sharma];
    for (const message of ["Test-3397", "test 3397", "Test 3397 ghar", "Test-mumbai", "sharma 2"]) {
      expect(whichHome({ message, homes, openConversationLinkId: "L4", now: "15:00" })).toEqual({ kind: "unknown_name", said: message });
    }
    // Words about the home, not part of its name.
    for (const message of ["Test", "test home", "Test ka menu", "test-home", "Test ghar mein 2 tamatar hain"]) {
      expect(whichHome({ message, homes, openConversationLinkId: "L2", now: "15:00" })).toEqual({ kind: "home", link_id: "L4", because: "named" });
    }
  });

  it("spaces and dashes in a name don't matter", () => {
    const test: CookHome = { link_id: "L4", household_id: "H4", name: "Test home", slot_start: null, slot_end: null };
    for (const name of ["test3397", "Test – 3397", "Test 3397 ghar", "test-3397 "]) {
      const homes = [test, { ...test, link_id: "L7", household_id: "H7", name }];
      expect(whichHome({ message: "Test-3397", homes, openConversationLinkId: "L4", now: "15:00" })).toEqual({ kind: "home", link_id: "L7", because: "named" });
    }
    // Each fits half of what she wrote.
    const homes = [test, { ...test, link_id: "L8", household_id: "H8", name: "3397" }];
    expect(whichHome({ message: "Test-3397", homes, openConversationLinkId: "L4", now: "15:00" })).toMatchObject({ kind: "ask", options: [{ link_id: "L4" }, { link_id: "L8" }] });
  });

  it("uses a home named in the message first", () => {
    expect(whichHome({ message: "Sharma ghar mein tamatar khatam", homes: [mehta, sharma], openConversationLinkId: "L1", now: "10:15" }))
      .toEqual({ kind: "home", link_id: "L2", because: "named" });
  });

  it("then the conversation already open", () => {
    expect(whichHome({ message: "haan", homes: [mehta, sharma], openConversationLinkId: "L1", now: "08:30" }))
      .toEqual({ kind: "home", link_id: "L1", because: "open_conversation" });
  });

  it("then her time slot", () => {
    expect(whichHome({ message: "paneer khatam", homes: [mehta, sharma], openConversationLinkId: null, now: "10:45" }))
      .toEqual({ kind: "home", link_id: "L1", because: "time_slot" });
  });

  it("then her only home", () => {
    expect(whichHome({ message: "dhaniya kam hai", homes: [iyer], openConversationLinkId: null, now: "15:00" }))
      .toEqual({ kind: "home", link_id: "L3", because: "only_home" });
  });

  it("asks with a numbered list instead of guessing", () => {
    const d = whichHome({ message: "dhaniya kam hai", homes: [mehta, sharma, iyer], openConversationLinkId: null, now: "15:00" });
    expect(d.kind).toBe("ask");
    if (d.kind === "ask") expect(d.options.map((o) => o.name)).toEqual(["Sharma ghar", "Mehta ghar", "Iyer home"]);
  });

  it("knows when she has no active homes", () => {
    expect(whichHome({ message: "hi", homes: [], openConversationLinkId: null, now: "10:00" })).toEqual({ kind: "no_homes" });
  });
});
