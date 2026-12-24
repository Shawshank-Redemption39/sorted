import { describe, expect, it } from "vitest";
import { awayOn, awayStretches, awayWords } from "./week.ts";
import { addDays, dayName } from "../days/days.ts";
import { D, sharma } from "../meals/fixtures.ts";

const dateOf = (d: string) => `${Number(d.slice(8))} of ${d.slice(5, 7)}`;
const trip = (from: string, back: string, member_id = "M2", name = "rohan", id = `${member_id}:${from}`) => ({ id, member_id, name, from, back });

describe("away for a few days", () => {
  it("a trip covers every day from its first to the day before they are back, the last day included", () => {
    const f = { ...sharma([]), away: [trip(D(17), D(20))] };
    expect(awayOn(f, D(16), D(16))).toEqual([]);
    expect(awayOn(f, D(16), D(17)).map((a) => a.until)).toEqual([D(19)]);
    expect(awayOn(f, D(19), D(19))).toHaveLength(1); // the last day still says so, so "Back now" is there
    expect(awayOn(f, D(16), D(20))).toEqual([]);
    expect(awayWords(awayStretches(f, D(16))[0]!, "M1", D(16), dayName, dateOf)).toBe(`Rohan is away till ${dayName(D(19))}`);
    expect(awayWords(awayStretches(f, D(16))[0]!, "M2", D(16), dayName, dateOf)).toBe(`You are away till ${dayName(D(19))}`);
  });

  it("two trips of one person stay two, and a finished trip is gone", () => {
    const f = { ...sharma([]), away: [trip(D(22), D(24)), trip(D(17), D(19)), trip(D(10), D(12))] };
    expect(awayStretches(f, D(16)).map((a) => a.from)).toEqual([D(17), D(22)]);
  });

  it("a last day a week or more away carries its date", () => {
    const f = { ...sharma([]), away: [trip(D(17), addDays(D(16), 9))] };
    const a = awayStretches(f, D(16))[0]!;
    expect(awayWords(a, null, D(16), dayName, dateOf)).toBe(`Rohan is away till ${dayName(a.until)}, ${dateOf(a.until)}`);
  });
});
