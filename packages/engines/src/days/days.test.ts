import { describe, expect, it } from "vitest";
import { atIst, checkDeadline, checkVisitFor, clock, hindiDay, isCookDay, ist, nextCookingDay, whenLabel } from "./days.ts";
import type { CookSchedule } from "../../../shared/src/index.ts";

const rekha: CookSchedule = { arrives_at: "10:30", days_off: ["sun"], leave_dates: [], meals: ["lunch", "dinner"] };

describe("days in India time", () => {
  it("reads the calendar day in India, not UTC", () => {
    // 20:00 UTC on the 15th is 1:30 AM on the 16th in India
    expect(ist(new Date("2026-12-15T20:00:00Z"))).toEqual({ date: "2026-12-16", time: "01:30", weekday: "wed" });
  });

  it("turns an India clock time into the right instant", () => {
    expect(atIst("2026-12-16", "10:30").toISOString()).toBe("2026-12-16T05:00:00.000Z");
  });

  it("names deadlines by day and time, never 'tomorrow'", () => {
    expect(whenLabel(atIst("2026-12-16", "10:30"))).toBe("Wed 10:30 AM");
    expect(clock("17:05")).toBe("5:05 PM");
  });

  it("speaks to the cook in aaj, kal and day names", () => {
    expect(hindiDay("2026-12-16", "2026-12-16")).toBe("aaj");
    expect(hindiDay("2026-12-17", "2026-12-16")).toBe("kal");
    expect(hindiDay("2026-12-21", "2026-12-19")).toBe("Somvaar");
  });
});

describe("the cook's days", () => {
  it("a weekly day off the cook comes on is a cooking day, until it is marked off", () => {
    const comes = { ...rekha, extra_dates: ["2026-12-20"] };
    expect(isCookDay("2026-12-20", rekha)).toBe(false);
    expect(isCookDay("2026-12-20", comes)).toBe(true);
    expect(isCookDay("2026-12-27", comes)).toBe(false);
    expect(nextCookingDay("2026-12-19", comes)).toBe("2026-12-20");
    expect(checkVisitFor("2026-12-21", comes)).toBe("2026-12-20");
    expect(isCookDay("2026-12-20", { ...comes, leave_dates: ["2026-12-20"] })).toBe(false);
  });

  it("the next cooking day skips her day off", () => {
    expect(nextCookingDay("2026-12-16", rekha)).toBe("2026-12-17"); // Wed -> Thu
    expect(nextCookingDay("2026-12-19", rekha)).toBe("2026-12-21"); // Sat -> Mon
  });

  it("Saturday's visit checks Monday when she is off on Sunday", () => {
    expect(checkVisitFor("2026-12-21", rekha)).toBe("2026-12-19");
    expect(checkDeadline("2026-12-21", rekha)?.toISOString()).toBe(atIst("2026-12-19", "10:30").toISOString());
  });

  it("a day of leave moves the check to the visit before it", () => {
    const onLeave = { ...rekha, leave_dates: ["2026-12-17"] };
    expect(nextCookingDay("2026-12-16", onLeave)).toBe("2026-12-18");
    expect(checkVisitFor("2026-12-18", onLeave)).toBe("2026-12-16");
  });
});
