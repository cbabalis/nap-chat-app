import { describe, expect, it } from "vitest";
import type { Entry } from "./entries.ts";
import { DEFAULT_MEAL_SLOTS } from "./trackers.ts";
import {
  daysOfWeek,
  isoWeekOf,
  mondayOf,
  nightSleep,
  shiftWeek,
  weekGrid,
  type WeekInput,
} from "./week.ts";

const TZ = "Europe/Athens";
function entry(tracker_key: string, start: string, over: Partial<Entry> = {}): Entry {
  return {
    id: Math.random().toString(36),
    tracker_key,
    start_at: new Date(Date.parse(start)).toISOString(),
    end_at: null,
    slot_key: null,
    attrs: {},
    ...over,
  } as Entry;
}

describe("ISO weeks", () => {
  it("numbers weeks from Monday, with the year of their Thursday", () => {
    expect(isoWeekOf("2026-12-14")).toBe("2026-W51");
    expect(isoWeekOf("2026-12-20")).toBe("2026-W51");
    expect(isoWeekOf("2026-12-21")).toBe("2026-W52");
    expect(isoWeekOf("2027-01-01")).toBe("2026-W53");
    expect(isoWeekOf("2027-01-04")).toBe("2027-W01");
    expect(isoWeekOf("2025-12-29")).toBe("2026-W01");
  });
  it("finds the Monday of a week, and refuses what is not one", () => {
    expect(mondayOf("2026-W51")).toBe("2026-12-14");
    expect(mondayOf("2026-W01")).toBe("2025-12-29");
    expect(mondayOf("2026-W53")).toBe("2026-12-28");
    expect(mondayOf("2025-W53")).toBeNull();
    expect(mondayOf("2026-W00")).toBeNull();
    expect(mondayOf("2026-51")).toBeNull();
    expect(daysOfWeek("2026-12-14")).toHaveLength(7);
    expect(daysOfWeek("2026-12-14").at(-1)).toBe("2026-12-20");
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(shiftWeek("2027-W01", -1)).toBe("2026-W53");
  });
});

describe("the week grid", () => {
  const days = daysOfWeek("2026-12-07"); // Mon 7 to Sun 13 December
  const input = (entries: Entry[], today = "2026-12-11"): WeekInput => ({
    entries,
    timezone: TZ,
    today,
    now: Date.parse(`${today}T07:30:00+02:00`),
    enabled: new Set(["wake", "meal", "snack", "activity", "sleep"]),
    slots: DEFAULT_MEAL_SLOTS,
  });
  const row = (rows: ReturnType<typeof weekGrid>, id: string) => rows.find((r) => r.id === id)!;

  it("shows how much was eaten, what was missed, and what does not apply", () => {
    const rows = weekGrid(
      input([
        entry("wake", "2026-12-07T07:05:00+02:00"),
        entry("meal", "2026-12-07T07:50:00+02:00", { slot_key: "breakfast", attrs: { amount: 4 } }),
        entry("meal", "2026-12-08T07:50:00+02:00", { slot_key: "breakfast", attrs: {} }),
      ]),
      days,
    );
    const breakfast = row(rows, "meal:breakfast").cells;
    expect(breakfast[0]).toEqual({ kind: "level", level: 4, value: 4 });
    expect(breakfast[1]).toEqual({ kind: "level", level: 3, value: 3 });
    expect(breakfast[2]).toEqual({ kind: "missed" });
    expect(breakfast[4]).toEqual({ kind: "open" }); // today, not due yet
    const late = weekGrid(
      {
        ...input([entry("snack", "2026-12-07T10:00:00+02:00")]),
        now: Date.parse("2026-12-11T09:00:00+02:00"),
      },
      days,
    );
    expect(row(late, "meal:breakfast").cells[4]).toEqual({ kind: "missed" });
    expect(row(late, "meal:lunch").cells[4]).toEqual({ kind: "open" });
    expect(breakfast[5]).toEqual({ kind: "future" });
    // no morning snack at weekends, and it does not count as missed
    expect(row(rows, "meal:morning_snack").cells[5]).toEqual({ kind: "future" });
    const past = weekGrid(input([entry("wake", "2026-12-07T07:05:00+02:00")], "2026-12-14"), days);
    expect(row(past, "meal:morning_snack").cells[5]).toEqual({ kind: "na" });
    expect(row(rows, "wake").cells[0]).toMatchObject({ kind: "level" });
    expect(row(rows, "wake").cells[1]).toEqual({ kind: "none" });
  });

  it("shades snacks by count and screen by minutes", () => {
    const rows = weekGrid(
      input([
        ...[10, 11, 12, 16, 17].map((h) => entry("snack", `2026-12-08T${h}:00:00+02:00`)),
        entry("activity", "2026-12-08T18:00:00+02:00", {
          attrs: { type: "screen", duration_min: 45 },
        }),
        entry("activity", "2026-12-08T19:00:00+02:00", {
          attrs: { type: "screen" },
          end_at: "2026-12-08T19:30:00+02:00",
        }),
        entry("activity", "2026-12-08T10:00:00+02:00", {
          attrs: { type: "bike", duration_min: 60 },
        }),
      ]),
      days,
    );
    expect(row(rows, "snack").cells[1]).toEqual({ kind: "level", level: 4, value: 5 });
    expect(row(rows, "snack").cells[2]).toEqual({ kind: "level", level: 0, value: 0 });
    expect(row(rows, "screen").cells[1]).toEqual({ kind: "level", level: 3, value: 75 });
  });

  it("counts nothing as missed before the first day anything was logged", () => {
    const rows = weekGrid(input([entry("snack", "2026-12-09T10:00:00+02:00")]), days);
    expect(row(rows, "meal:lunch").cells.slice(0, 3)).toEqual([
      { kind: "none" },
      { kind: "none" },
      { kind: "missed" },
    ]);
    expect(row(rows, "snack").cells[0]).toEqual({ kind: "none" });
  });

  it("leaves out rows for trackers that are off", () => {
    const rows = weekGrid({ ...input([]), enabled: new Set(["meal"]) }, days);
    expect(rows.every((r) => r.id.startsWith("meal:"))).toBe(true);
  });

  it("puts each night on the day it started, past midnight too", () => {
    const nights = nightSleep(
      input([
        entry("wake", "2026-12-08T07:00:00+02:00"),
        entry("sleep", "2026-12-07T21:00:00+02:00", { end_at: "2026-12-08T07:00:00+02:00" }),
        entry("wake", "2026-12-09T07:30:00+02:00"),
        entry("sleep", "2026-12-09T00:30:00+02:00", {
          end_at: "2026-12-09T07:30:00+02:00",
          attrs: { fell_asleep_at: "00:45" },
        }),
      ]),
      days,
    );
    expect(nights.slice(0, 3)).toEqual([600, 405, null]);
  });
});
