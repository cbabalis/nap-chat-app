import { describe, expect, it } from "vitest";
import { childDayOf } from "./childDay.ts";
import type { Entry } from "./entries.ts";
import { tickHlc } from "./hlc.ts";
import { clock, instant, weekday } from "./time.ts";
import { frequentFoods, slotState, slotTime, suggest, type DayContext } from "./today.ts";
import { DEFAULT_MEAL_SLOTS } from "./trackers.ts";

const TZ = "Europe/Athens";
const at = (iso: string) => Date.parse(iso); // offsets written out: +02:00 winter, +03:00 summer
const day = (iso: string, wakes: string[] = []) => childDayOf(at(iso), wakes.map(at), TZ);

function entry(tracker_key: string, start: string, over: Partial<Entry> = {}): Entry {
  return {
    tracker_key,
    start_at: new Date(at(start)).toISOString(),
    slot_key: null,
    attrs: {},
    ...over,
  } as Entry;
}
const ctx = (now: string, entries: Entry[] = []): DayContext => ({
  entries,
  now: at(now),
  timezone: TZ,
});
const ALL = new Set(["wake", "sleep", "meal"]);
const breakfast = DEFAULT_MEAL_SLOTS[0]!;

describe("childDayOf", () => {
  it("keeps a midnight bedtime on the day it started from", () => {
    expect(day("2026-12-13T00:20:00+02:00")).toBe("2026-12-12");
  });
  it("uses the calendar date from 04:00 when no wake is logged", () => {
    expect(day("2026-12-12T04:00:00+02:00")).toBe("2026-12-12");
    expect(day("2026-12-12T03:59:00+02:00")).toBe("2026-12-11");
  });
  it("counts an early wake, and what follows it, as the new day", () => {
    const wake = "2026-12-12T03:30:00+02:00";
    expect(day(wake, [wake])).toBe("2026-12-12");
    expect(day("2026-12-12T03:45:00+02:00", [wake])).toBe("2026-12-12");
    expect(day("2026-12-12T03:00:00+02:00", [wake])).toBe("2026-12-11");
  });
  it("does not move breakfast to yesterday when the wake is logged late", () => {
    expect(day("2026-12-12T08:00:00+02:00", ["2026-12-12T10:00:00+02:00"])).toBe("2026-12-12");
  });
  it("leaves a night waking at 02:00 with the evening before", () => {
    expect(day("2026-12-13T02:00:00+02:00", ["2026-12-12T07:00:00+02:00"])).toBe("2026-12-12");
  });
  it("handles the clock changes", () => {
    // 2027-03-28: 03:00 jumps to 04:00. 2026-10-25: 04:00 falls back to 03:00.
    expect(day("2027-03-28T04:10:00+03:00")).toBe("2027-03-28");
    expect(day("2027-03-28T02:59:00+02:00")).toBe("2027-03-27");
    expect(day("2026-10-25T03:30:00+03:00")).toBe("2026-10-24");
    expect(day("2026-10-25T03:30:00+02:00")).toBe("2026-10-24");
    expect(clock(instant("2026-10-25", 7 * 60, TZ), TZ)).toBe("07:00");
    expect(clock(instant("2027-03-28", 7 * 60, TZ), TZ)).toBe("07:00");
  });
  it("knows its weekdays", () => {
    expect(weekday("2026-12-14")).toBe(1);
    expect(weekday("2026-12-13")).toBe(7);
  });
});

describe("meal slots", () => {
  const state = (time: string, e?: Entry) =>
    slotState(ctx(`2026-12-14T${time}:00+02:00`), "2026-12-14", 7 * 60 + 45, e);
  it("go from waiting to suggested to missed", () => {
    expect(state("07:14")).toBe("waiting");
    expect(state("07:15")).toBe("suggested");
    expect(state("08:45")).toBe("suggested");
    expect(state("08:46")).toBe("missed");
    expect(state("12:00", entry("meal", "2026-12-14T07:50:00+02:00"))).toBe("done");
  });

  const history = [1, 2, 3].map((n) =>
    entry("meal", `2026-12-1${n}T08:30:00+02:00`, { slot_key: "breakfast" }),
  );
  it("keep the configured time until there are two weeks of data", () => {
    expect(slotTime(ctx("2026-12-14T07:00:00+02:00", history), breakfast)).toBe(7 * 60 + 45);
  });
  it("then follow what the child actually does", () => {
    const old = entry("snack", "2026-11-28T10:00:00+02:00");
    expect(slotTime(ctx("2026-12-14T07:00:00+02:00", [old, ...history]), breakfast)).toBe(
      8 * 60 + 30,
    );
  });
});

describe("suggest", () => {
  const run = (now: string, entries: Entry[] = []) =>
    suggest(ctx(now, entries), ALL, DEFAULT_MEAL_SLOTS);

  it("offers wake and breakfast in the morning", () => {
    expect(run("2026-12-14T07:30:00+02:00")).toEqual(["wake", "meal:breakfast"]);
  });
  it("drops what is already logged", () => {
    const done = [
      entry("wake", "2026-12-14T07:00:00+02:00"),
      entry("meal", "2026-12-14T07:20:00+02:00", { slot_key: "breakfast" }),
    ];
    expect(run("2026-12-14T07:30:00+02:00", done)).toEqual([]);
  });
  it("offers sleep from half an hour before the usual bedtime", () => {
    const beds = [
      entry("sleep", "2026-12-11T21:00:00+02:00"),
      entry("sleep", "2026-12-12T21:10:00+02:00"),
      entry("sleep", "2026-12-14T00:10:00+02:00"), // late night of the 13th
    ];
    expect(run("2026-12-14T20:30:00+02:00", beds)).not.toContain("sleep");
    expect(run("2026-12-14T20:45:00+02:00", beds)).toContain("sleep");
  });
  it("skips a slot on a day it does not happen", () => {
    expect(run("2026-12-12T10:00:00+02:00")).not.toContain("meal:morning_snack");
    expect(run("2026-12-14T10:00:00+02:00")).toContain("meal:morning_snack");
  });
});

describe("foods", () => {
  it("lists the most frequent for this slot", () => {
    const meal = (keys: string[], slot_key = "breakfast") =>
      entry("meal", "2026-12-13T08:00:00+02:00", {
        slot_key,
        attrs: { foods: keys.map((k) => ({ key: k, label: k })) },
      });
    const entries = [meal(["αυγό", "γάλα"]), meal(["γάλα"]), meal(["ρύζι"], "lunch")];
    const got = frequentFoods(ctx("2026-12-14T08:00:00+02:00", entries), "meal", "breakfast");
    expect(got.map((f) => f.key)).toEqual(["γάλα", "αυγό"]);
  });
});

describe("tickHlc", () => {
  it("never goes backwards", () => {
    expect(tickHlc(undefined, 100, "d")).toBe("100-0-d");
    expect(tickHlc("100-0-d", 100, "d")).toBe("100-1-d");
    expect(tickHlc("200-4-e", 100, "d")).toBe("200-5-d");
    expect(tickHlc("100-4-d", 101, "d")).toBe("101-0-d");
  });
});

describe("teeth as a habit", () => {
  const TEETH = new Set(["teeth"]);
  const brushed = (date: string, time: string, when: string) =>
    entry("teeth", `${date}T${time}:00+02:00`, { attrs: { when } });
  const history = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].flatMap((d) => [
    brushed(d, "08:00", "morning"),
    brushed(d, "20:30", "evening"),
  ]);

  it("is suggested within 45 minutes of the usual time", () => {
    expect(suggest(ctx("2026-12-12T08:30:00+02:00", history), TEETH, [])).toEqual(["teeth"]);
    expect(suggest(ctx("2026-12-12T20:00:00+02:00", history), TEETH, [])).toEqual(["teeth"]);
    expect(suggest(ctx("2026-12-12T09:00:00+02:00", history), TEETH, [])).toEqual([]);
    expect(suggest(ctx("2026-12-12T13:00:00+02:00", history), TEETH, [])).toEqual([]);
  });

  it("is not suggested once logged today, nor before it is a habit", () => {
    const done = [...history, brushed("2026-12-12", "07:50", "morning")];
    expect(suggest(ctx("2026-12-12T08:10:00+02:00", done), TEETH, [])).toEqual([]);
    expect(suggest(ctx("2026-12-12T08:00:00+02:00", history.slice(0, 4)), TEETH, [])).toEqual([]);
    expect(suggest(ctx("2026-12-12T08:00:00+02:00", history), new Set(), [])).toEqual([]);
  });
});
