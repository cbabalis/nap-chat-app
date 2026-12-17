import { describe, expect, it } from "vitest";
import { withTag } from "./dayTags.ts";
import { duplicateOf } from "./duplicates.ts";
import type { Entry } from "./entries.ts";
import { isRunning, runsUntilStopped, stopPatch } from "./timers.ts";
import {
  OPTIONAL_TRACKERS,
  TRACKERS,
  TRACKER_KEYS,
  teethWhen,
  trackerOf,
  withAllTrackers,
} from "./trackers.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-14T12:00:00Z");
const entry = (tracker_key: string, over: Partial<Entry> = {}) =>
  ({
    id: Math.random().toString(36),
    tracker_key,
    start_at: new Date(NOW - HOUR).toISOString(),
    end_at: null,
    deleted_at: null,
    attrs: {},
    logged_by: "other",
    ...over,
  }) as Entry;

describe("optional trackers", () => {
  it("defines every key, each lead among its own fields", () => {
    for (const key of TRACKER_KEYS) {
      const def = trackerOf(key)!;
      expect(def.key).toBe(key);
      if (def.lead) expect(def.fields.map((f) => f.key)).toContain(def.lead);
    }
    expect(trackerOf("dance")).toBeUndefined();
    expect(TRACKERS.water.defaults).toEqual({ glasses: 1 });
  });

  it("tells morning teeth from evening ones", () => {
    expect(teethWhen(7 * 60)).toBe("morning");
    expect(teethWhen(14 * 60 + 59)).toBe("morning");
    expect(teethWhen(15 * 60)).toBe("evening");
    expect(teethWhen(21 * 60)).toBe("evening");
    expect(teethWhen(60)).toBe("evening");
  });

  it("offers every built-in tracker in settings, the child's first and in order", () => {
    const list = withAllTrackers([
      { key: "meal", enabled: true },
      { key: "mood", enabled: true },
      { key: "dance", enabled: true },
    ]);
    expect(list.slice(0, 2)).toEqual([
      { key: "meal", enabled: true },
      { key: "mood", enabled: true },
    ]);
    expect(list.map((x) => x.key).sort()).toEqual([...TRACKER_KEYS].sort());
    expect(list.filter((x) => x.enabled)).toHaveLength(2);
  });
});

describe("rest as a timer", () => {
  it("runs until stopped, and is forgotten after six hours", () => {
    expect(runsUntilStopped(entry("rest"))).toBe(true);
    expect(isRunning(entry("rest"), NOW)).toBe(true);
    expect(
      isRunning(entry("rest", { start_at: new Date(NOW - 7 * HOUR).toISOString() }), NOW),
    ).toBe(false);
    expect(isRunning(entry("rest", { end_at: new Date(NOW).toISOString() }), NOW)).toBe(false);
    // other optional trackers are moments, not ranges
    for (const key of OPTIONAL_TRACKERS.filter((k) => k !== "rest")) {
      expect(isRunning(entry(key), NOW)).toBe(false);
    }
  });

  it("stops with an end and no duration field", () => {
    expect(stopPatch(entry("rest"), NOW)).toEqual({ end_at: new Date(NOW).toISOString() });
  });
});

describe("duplicates of optional trackers", () => {
  it("asks about a mood or toilet just logged by someone else, never about water", () => {
    const recent = (key: string) => [
      entry(key, { start_at: new Date(NOW - 5 * 60_000).toISOString() }),
    ];
    expect(duplicateOf(recent("mood"), "me", { trackerKey: "mood" }, NOW)).toBeDefined();
    expect(duplicateOf(recent("toilet"), "me", { trackerKey: "toilet" }, NOW)).toBeDefined();
    expect(duplicateOf(recent("water"), "me", { trackerKey: "water" }, NOW)).toBeUndefined();
  });
});

describe("day tags", () => {
  it("turns one tag on or off and keeps a fixed order", () => {
    expect(withTag([], "travel", true)).toEqual(["travel"]);
    expect(withTag(["travel"], "sick", true)).toEqual(["sick", "travel"]);
    expect(withTag(["sick", "travel"], "sick", true)).toEqual(["sick", "travel"]);
    expect(withTag(["sick", "travel"], "sick", false)).toEqual(["travel"]);
    expect(withTag(["bored", "holiday"], "sick", false)).toEqual(["holiday"]);
  });
});
