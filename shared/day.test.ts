import { describe, expect, it } from "vitest";
import { childDayOf } from "./childDay.ts";
import { daySummary, possibleDuplicates, sleepMinutes } from "./day.ts";
import type { Entry } from "./entries.ts";

const TZ = "Europe/Athens";
let n = 0;
const entry = (tracker_key: string, start: string, over: Partial<Entry> = {}) =>
  ({
    id: `e${++n}`,
    tracker_key,
    start_at: new Date(start).toISOString(),
    end_at: null,
    slot_key: null,
    attrs: {},
    logged_by: "u",
    ...over,
  }) as Entry;

const night = entry("sleep", "2026-03-10T21:15:00+02:00", {
  end_at: new Date("2026-03-11T07:05:00+02:00").toISOString(),
});

describe("a night", () => {
  it("is 9h50 from bed to waking, and belongs to the day it started", () => {
    expect(sleepMinutes(night, TZ)).toBe(590);
    const wake = Date.parse("2026-03-11T07:05:00+02:00");
    expect(childDayOf(Date.parse(night.start_at), [wake], TZ)).toBe("2026-03-10");
    expect(childDayOf(wake, [wake], TZ)).toBe("2026-03-11");
  });
  it("counts from falling asleep when that was noted, past midnight too", () => {
    const at = (fell_asleep_at: string) =>
      sleepMinutes({ ...night, attrs: { fell_asleep_at } }, TZ);
    expect(at("21:45")).toBe(560);
    expect(at("00:05")).toBe(420);
  });
});

describe("day summary", () => {
  it("adds up meals due, snacks, activity and screen", () => {
    const at = "2026-03-10T12:00:00+02:00";
    const summary = daySummary(
      [
        night,
        entry("meal", at, { slot_key: "lunch" }),
        entry("meal", at, { slot_key: "lunch" }),
        entry("snack", at),
        entry("activity", at, { attrs: { type: "book", duration_min: 30 } }),
        entry("activity", at, { attrs: { type: "screen", duration_min: 45 } }),
      ],
      ["breakfast", "lunch"],
      TZ,
    );
    expect(summary).toEqual({
      sleep: 590,
      meals: 1,
      mealsDue: 2,
      snacks: 1,
      activity: 30,
      screen: 45,
    });
  });
});

describe("possible duplicates", () => {
  it("marks the later of two people's same meal, not one person's second helping", () => {
    const first = entry("meal", "2026-03-10T13:00:00+02:00", { slot_key: "lunch" });
    const second = entry("meal", "2026-03-10T13:05:00+02:00", {
      slot_key: "lunch",
      logged_by: "other",
    });
    const own = entry("meal", "2026-03-10T13:10:00+02:00", { slot_key: "lunch" });
    expect([...possibleDuplicates([second, first])]).toEqual([second.id]);
    expect(possibleDuplicates([first, own]).size).toBe(0);
  });

  it("marks a second wake-up within the hour, even from the same person, not a later one", () => {
    const first = entry("wake", "2026-12-16T07:05:00+02:00");
    const again = entry("wake", "2026-12-16T07:05:01+02:00");
    const later = entry("wake", "2026-12-16T08:30:00+02:00");
    expect([...possibleDuplicates([again, first])]).toEqual([again.id]);
    expect(possibleDuplicates([first, later]).size).toBe(0);
  });
});
