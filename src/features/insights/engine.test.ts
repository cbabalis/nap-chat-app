import { describe, expect, it } from "vitest";
import type { Entry } from "../../../shared/entries.ts";
import {
  DAY_GROUPS,
  DEFAULT_QUESTIONS,
  ENTRY_GROUPS,
  groupsFor,
  type InsightQuery,
} from "../../../shared/insights.ts";
import { addDays, instant, weekday } from "../../../shared/time.ts";
import { clockDelta, clockMean, finding, range, runQuery, type EngineInput } from "./engine";

const TZ = "Europe/Athens";
let seq = 0;
const at = (day: string, hhmm: string) =>
  new Date(instant(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), TZ)).toISOString();
function e(tracker_key: string, day: string, time: string, over: Partial<Entry> = {}): Entry {
  return {
    id: `e${++seq}`,
    tracker_key,
    start_at: at(day, time),
    end_at: null,
    slot_key: null,
    attrs: {},
    place: "home",
    logged_by: "mum",
    deleted_at: null,
    ...over,
  } as Entry;
}

/**
 * Four weeks, Monday 16 November to Sunday 13 December 2026. Weekdays: up at 07:00, breakfast 4,
 * lunch at school 2, 30′ of screen, a fruit, bed 21:00 (10h). Weekends: up at 08:00, breakfast
 * 2, lunch at home 4 with rice, 90′ of screen, a fruit and a sweet. Friday's night is short
 * (23:00–08:00), Saturday's long (20:30–08:00). Mood is 4 after a night of 10h or more, else 1.
 */
const FIRST = "2026-11-16";
const DAYS = Array.from({ length: 28 }, (_, i) => addDays(FIRST, i));
function fixture(): Entry[] {
  const out: Entry[] = [];
  for (const d of DAYS) {
    const weekend = weekday(d) >= 6;
    const next = addDays(d, 1);
    const up = weekend ? "08:00" : "07:00";
    out.push(e("wake", d, up));
    out.push(e("meal", d, "07:45", { slot_key: "breakfast", attrs: { amount: weekend ? 2 : 4 } }));
    out.push(
      weekend
        ? e("meal", d, "13:00", {
            slot_key: "lunch",
            attrs: { amount: 4, foods: [{ key: "ρύζι", label: "Ρύζι" }] },
          })
        : e("meal", d, "12:30", {
            slot_key: "lunch",
            place: "school",
            logged_by: "teacher",
            attrs: { amount: 2 },
          }),
    );
    out.push(e("snack", d, "10:30", { attrs: { kind: "fruit" } }));
    if (weekend) out.push(e("snack", d, "17:00", { attrs: { kind: "sweet" }, logged_by: "gran" }));
    out.push(
      e("activity", d, "18:00", {
        attrs: { type: "screen", duration_min: weekend ? 90 : 30, where: "indoor" },
      }),
    );
    // Friday to bed at 23:00 (a short night), Saturday at 20:30 (a long one)
    const bed = weekday(d) === 5 ? "23:00" : weekday(d) === 6 ? "20:30" : "21:00";
    out.push(e("sleep", d, bed, { end_at: at(next, weekday(next) >= 6 ? "08:00" : "07:00") }));
  }
  // mood from the second day: good after a night of ten hours or more
  const NIGHT: Record<number, number> = { 1: 600, 2: 600, 3: 600, 4: 600, 5: 540, 6: 690, 7: 600 };
  for (const d of DAYS.slice(1)) {
    out.push(
      e("mood", d, "16:00", { attrs: { score: NIGHT[weekday(addDays(d, -1))]! >= 600 ? 4 : 1 } }),
    );
  }
  return out;
}

const ENTRIES = fixture();
const NOW = Date.parse(at("2026-12-13", "20:00"));
const q = (over: Partial<InsightQuery>): InsightQuery => ({
  subject: "meal",
  slot: null,
  metric: "amount",
  groupBy: null,
  period: { last: 28 },
  compare: false,
  skipTags: [],
  dayMode: "child",
  ...over,
});
const run = (query: InsightQuery, more: Partial<EngineInput> = {}) =>
  runQuery({ query, entries: ENTRIES, dayTags: [], timezone: TZ, now: NOW, ...more });
const byKey = (r: ReturnType<typeof run>) => Object.fromEntries(r.groups.map((g) => [g.key, g]));

describe("clock times", () => {
  it("averages around midnight", () => {
    expect(clockMean([23 * 60 + 30, 30])).toBe(0);
    expect(clockMean([21 * 60, 22 * 60])).toBe(21 * 60 + 30);
    expect(clockDelta(30, 23 * 60 + 30)).toBe(60);
    expect(clockDelta(23 * 60, 60)).toBe(-120);
  });
});

describe("periods", () => {
  it("counts back from today, this month, or a range either way round", () => {
    expect(range(q({ period: { last: 7 } }), "2026-12-13")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(range(q({ period: { month: "this" } }), "2026-12-13")).toEqual({
      from: "2026-12-01",
      to: "2026-12-13",
    });
    expect(range(q({ period: { from: "2026-12-10", to: "2026-12-01" } }), "x")).toEqual({
      from: "2026-12-01",
      to: "2026-12-10",
    });
  });
});

describe("measures", () => {
  it("averages an amount, and the share eaten well", () => {
    const r = run(q({ slot: "breakfast" }));
    expect(r.overall).toEqual({ value: (20 * 4 + 8 * 2) / 28, n: 28 });
    expect(r.unit).toBe("amount");
    expect(run(q({ slot: "lunch", metric: "ateWell" })).overall.value).toBeCloseTo(8 / 28);
    expect(run(q({ metric: "count" })).overall).toEqual({ value: 56, n: 56 });
  });

  it("measures nights: length, bedtime around midnight, wakings", () => {
    const length = run(q({ subject: "night", metric: "duration" })).overall;
    expect(length.n).toBe(28);
    expect(length.value).toBeCloseTo((5 * 600 + 540 + 690) / 7);
    const bedtime = run(q({ subject: "night", metric: "bedtime" })).overall.value!;
    expect(bedtime).toBeGreaterThan(21 * 60);
    expect(bedtime).toBeLessThan(22 * 60);
    expect(run(q({ subject: "night", metric: "wakings" })).overall.value).toBe(0);
    expect(run(q({ subject: "wake", metric: "wakeTime" })).unit).toBe("clock");
  });

  it("counts per day, with days without any as none", () => {
    // sweets only at weekends: 8 sweets over 28 days
    expect(run(q({ subject: "sweets", metric: "perDay" })).overall).toEqual({
      value: 8 / 28,
      n: 28,
    });
    expect(run(q({ subject: "screen", metric: "minutesPerDay" })).overall.value).toBeCloseTo(
      (20 * 30 + 8 * 90) / 28,
    );
    expect(run(q({ subject: "mood", metric: "goodMood" })).unit).toBe("share");
  });

  it("leaves out tagged days, and compares with the period before", () => {
    const tags = DAYS.filter((d) => weekday(d) >= 6).map((day) => ({ day, tags: ["sick"] }));
    const r = run(q({ slot: "breakfast", skipTags: ["sick"] }), { dayTags: tags });
    expect(r.overall).toEqual({ value: 4, n: 20 });
    const c = run(q({ slot: "breakfast", period: { last: 14 }, compare: true }));
    expect(c.previous).toEqual({ value: (10 * 4 + 4 * 2) / 14, n: 14 });
    // nothing logged before 16 November: the period before is empty, not zero
    const empty = run(
      q({ subject: "sweets", metric: "perDay", period: { last: 28 }, compare: true }),
    );
    expect(empty.previous).toEqual({ value: null, n: 0 });
  });
});

describe("group-by", () => {
  it("groups by day of week in week order", () => {
    const r = run(q({ subject: "night", metric: "duration", groupBy: "weekday" }));
    expect(r.groups.map((g) => g.key)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(byKey(r)["5"]).toEqual({ key: "5", value: 540, n: 4 });
  });

  it("groups by every day attribute", () => {
    const keys = (groupBy: InsightQuery["groupBy"], over: Partial<InsightQuery> = {}) =>
      run(q({ slot: "breakfast", groupBy, ...over })).groups.map((g) => g.key);
    expect(keys("daytype")).toEqual(["weekday", "weekend"]);
    expect(keys("week")).toEqual(["2026-W47", "2026-W48", "2026-W49", "2026-W50"]);
    expect(keys("month")).toEqual(["2026-11", "2026-12"]);
    expect(keys("day_tag")).toEqual(["none"]);
    expect(keys("night_before")).toEqual(["short", "mid", "long"]);
    expect(keys("had_rest")).toEqual(["no"]);
    expect(keys("screen_day")).toEqual(["under1h", "over1h"]);
    expect(keys("sweets_day")).toEqual(["0", "1"]);
    expect(keys("mood_day")).toEqual(["good", "hard"]);
  });

  it("groups by every entry attribute, splitting lists", () => {
    const keys = (groupBy: InsightQuery["groupBy"], over: Partial<InsightQuery> = {}) =>
      run(q({ groupBy, ...over })).groups.map((g) => g.key);
    expect(keys("time_bucket")).toEqual(["morning", "noon"]);
    expect(keys("place").sort()).toEqual(["home", "school"]);
    expect(keys("logged_by").sort()).toEqual(["mum", "teacher"]);
    expect(keys("slot").sort()).toEqual(["breakfast", "lunch"]);
    expect(keys("amount")).toEqual(["4", "2"]);
    const food = run(q({ groupBy: "food", metric: "ateWell" }));
    expect(food.groups).toEqual([{ key: "food:ρύζι", label: "Ρύζι", value: 1, n: 8 }]);
    expect(keys("snack_kind", { subject: "snack", metric: "count" })).toEqual(["fruit", "sweet"]);
    expect(keys("activity_type", { subject: "activity", metric: "duration" })).toEqual(["screen"]);
    expect(keys("where", { subject: "activity", metric: "duration" })).toEqual(["indoor"]);
    expect(keys("with", { subject: "activity", metric: "duration" })).toEqual([]);
  });

  it("spreads a per-day total over every day when grouped by an entry attribute", () => {
    const r = run(q({ subject: "snack", metric: "perDay", groupBy: "logged_by" }));
    expect(byKey(r).gran).toEqual({ key: "gran", value: 8 / 28, n: 28 });
    expect(byKey(r).mum!.value).toBe(1);
  });

  it("joins day features across trackers: mood after short and long nights", () => {
    const r = run(q({ subject: "mood", metric: "score", groupBy: "night_before" }));
    expect(byKey(r).short!.value).toBe(1);
    expect(byKey(r).long!.value).toBe(4);
  });

  it("offers only the attributes a subject has", () => {
    expect(groupsFor("meal")).toContain("food");
    expect(groupsFor("night")).not.toContain("food");
    expect(groupsFor("screen")).toContain("with");
    for (const g of DAY_GROUPS) expect(groupsFor("toilet")).toContain(g);
    expect(ENTRY_GROUPS.filter((g) => groupsFor("toilet").includes(g))).toEqual([
      "time_bucket",
      "place",
      "logged_by",
    ]);
  });
});

describe("a family's own tracker (M17)", () => {
  const KEY = "x_behabcxx";
  const abc = DAYS.slice(1).flatMap((d) =>
    weekday(addDays(d, -1)) === 5
      ? [1, 2, 3].map((i) => e(KEY, d, `1${i}:00`, { attrs: { f_what: "o_cry" } }))
      : weekday(d) === 3
        ? [e(KEY, d, "11:00")]
        : [],
  );
  const custom = (over: Partial<InsightQuery> = {}) =>
    q({ subject: "custom", custom: KEY, metric: "perDay", ...over });
  const withAbc = { entries: [...ENTRIES, ...abc] };

  it("counts its entries per day, by an attribute of the day such as the night before", () => {
    const r = run(custom({ groupBy: "night_before" }), withAbc);
    expect(byKey(r).short!.value).toBe(3);
    expect(byKey(r).mid!.value).toBeLessThan(byKey(r).short!.value);
    expect(r.nKind).toBe("days");
  });

  it("only its own entries, and the attributes that fit any tracker", () => {
    expect(run(custom({ metric: "count" }), withAbc).overall.value).toBe(abc.length);
    expect(run(custom({ metric: "count" })).overall.n).toBe(0);
    expect(groupsFor("custom")).toContain("night_before");
    expect(groupsFor("custom")).not.toContain("food");
  });
});

describe("findings", () => {
  it("names the lowest and highest groups when they differ enough", () => {
    const f = finding(run(q({ slot: "breakfast", groupBy: "daytype" })));
    expect(f).toMatchObject({ kind: "diff", low: { key: "weekend" }, high: { key: "weekday" } });
  });
  it("says there is too little data, or no difference", () => {
    expect(finding(run(q({ slot: "breakfast", groupBy: "weekday", period: { last: 7 } })))).toEqual(
      {
        kind: "few",
      },
    );
    expect(finding(run(q({ subject: "night", metric: "wakings", groupBy: "daytype" })))).toEqual({
      kind: "flat",
    });
    expect(finding(run(q({ slot: "breakfast" })))).toBeNull();
  });
  it("compares bedtimes on the clock", () => {
    const f = finding(run(q({ subject: "night", metric: "bedtime", groupBy: "weekday" })));
    expect(f).toMatchObject({
      kind: "diff",
      low: { value: 20 * 60 + 30 },
      high: { value: 23 * 60 },
    });
  });
  it("runs every default question", () => {
    for (const { query } of DEFAULT_QUESTIONS) {
      expect(() => run(query)).not.toThrow();
    }
  });
});
