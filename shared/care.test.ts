import { describe, expect, it } from "vitest";
import {
  activeFor,
  DEFAULT_HELP,
  exerciseInputSchema,
  goalInputSchema,
  lastHelp,
  practiceAttrsSchema,
  progressOf,
  type CarePlan,
  type PlanExercise,
} from "./care.ts";
import type { Entry } from "./entries.ts";
import { canCreateEntry, canEditEntry, canReadEntry, type Member } from "./policy.ts";
import { instant } from "./time.ts";

const TZ = "Europe/Athens";
const UUID = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
let seq = 0;
const ex = (over: Partial<PlanExercise> = {}): PlanExercise => ({
  id: "ex1",
  childId: "a",
  title: "Κουμπιά",
  instructions: null,
  freqPer: "week",
  freqTimes: 3,
  suggestedTime: null,
  durationMin: null,
  countLabel: null,
  status: "active",
  goalId: "g1",
  discipline: "ot",
  visibleTo: [],
  createdBy: "u",
  ...over,
});
const done = (day: string, minutes = 600, attrs: Record<string, unknown> = {}, over = {}): Entry =>
  ({
    id: `e${seq++}`,
    child_id: "a",
    tracker_key: "practice",
    start_at: new Date(instant(day, minutes, TZ)).toISOString(),
    deleted_at: null,
    attrs: { exercise_id: "ex1", help: 2, ...attrs },
    ...over,
  }) as unknown as Entry;
// Wednesday 2026-12-16 at noon
const NOW = instant("2026-12-16", 12 * 60, TZ);

describe("progress", () => {
  it("counts this week, Monday first, in the family's time zone", () => {
    const entries = [
      done("2026-12-14"), // Monday
      done("2026-12-16"),
      done("2026-12-13"), // last Sunday: another week
      done("2026-12-16", 600, {}, { deleted_at: "2026-12-16T10:00:00Z" }),
      done("2026-12-16", 600, { exercise_id: "other" }),
    ];
    expect(progressOf(ex(), entries, NOW, TZ)).toEqual({
      done: 2,
      plan: 3,
      per: "week",
      met: false,
    });
    expect(progressOf(ex({ freqTimes: 2 }), entries, NOW, TZ).met).toBe(true);
  });
  it("counts today for an exercise planned by the day", () => {
    const entries = [done("2026-12-16", 480), done("2026-12-16", 900), done("2026-12-15")];
    expect(progressOf(ex({ freqPer: "day", freqTimes: 2 }), entries, NOW, TZ)).toMatchObject({
      done: 2,
      met: true,
    });
  });
  it("starts from the last help level, else with a hint, never alone", () => {
    expect(lastHelp([], "ex1")).toBe(DEFAULT_HELP);
    expect(DEFAULT_HELP).toBe(3);
    const entries = [done("2026-12-14", 600, { help: 1 }), done("2026-12-16", 600, { help: 4 })];
    expect(lastHelp(entries, "ex1")).toBe(4);
    expect(lastHelp(entries, "other")).toBe(3);
  });
});

describe("what is on", () => {
  const goal = (id: string, status: "active" | "paused") =>
    ({ id, childId: "a", status }) as unknown as CarePlan["goals"][number];
  it("active exercises of active goals, for this child", () => {
    const plan: CarePlan = {
      goals: [goal("g1", "active"), goal("g2", "paused")],
      exercises: [
        ex(),
        ex({ id: "paused", status: "paused" }),
        ex({ id: "of-paused-goal", goalId: "g2" }),
        ex({ id: "other-child", childId: "b" }),
      ],
    };
    expect(activeFor(plan, "a").map((e) => e.id)).toEqual(["ex1"]);
  });
  it("for a reader with no goals, the exercises they were given", () => {
    const shared = ex({ goalId: null, discipline: null });
    expect(activeFor({ goals: [], exercises: [shared] }, "a")).toEqual([shared]);
  });
});

describe("what may be sent", () => {
  const goal = {
    childId: UUID,
    discipline: "speech",
    title: "t",
    description: null,
    measure: "count",
    baseline: null,
    target: null,
    reviewOn: null,
  };
  it("goals and exercises are strict and bounded", () => {
    expect(goalInputSchema.safeParse(goal).success).toBe(true);
    expect(goalInputSchema.safeParse({ ...goal, discipline: "paediatric" }).success).toBe(false);
    expect(goalInputSchema.safeParse({ ...goal, extra: 1 }).success).toBe(false);
    const e = {
      goalId: UUID,
      title: "x",
      freq: { per: "day", times: 14 },
      suggestedTime: "18:30",
      durationMin: 5,
      instructions: null,
      countLabel: "  ",
    };
    const parsed = exerciseInputSchema.safeParse(e);
    expect(parsed.success && parsed.data.countLabel).toBeNull();
    expect(exerciseInputSchema.safeParse({ ...e, freq: { per: "day", times: 0 } }).success).toBe(
      false,
    );
    expect(exerciseInputSchema.safeParse({ ...e, suggestedTime: "noon" }).success).toBe(false);
  });
  it("practice attrs", () => {
    const id = UUID;
    expect(
      practiceAttrsSchema.safeParse({ exercise_id: id, help: 4, count: 3, how: 0 }).success,
    ).toBe(true);
    expect(practiceAttrsSchema.safeParse({ exercise_id: "x" }).success).toBe(false);
    expect(practiceAttrsSchema.safeParse({ exercise_id: id, note: "x" }).success).toBe(false);
  });
});

describe("practice entries and the roles", () => {
  const TODAY = "2026-12-16";
  const ref = (over = {}) => ({
    childId: "a",
    date: TODAY,
    trackerKey: "practice",
    minutes: 600,
    exerciseId: "ex1",
    ...over,
  });
  const member = (
    role: Member["role"],
    exercises: string[] = [],
    over: Partial<Member> = {},
  ): Member =>
    ({ role, childIds: null, grant: null, exercises: new Set(exercises), ...over }) as Member;
  it("parents read and log any", () => {
    for (const role of ["owner", "parent"] as const) {
      expect(canReadEntry(member(role), ref(), TODAY)).toBe(true);
      expect(canCreateEntry(member(role), ref(), TODAY)).toBe(true);
    }
  });
  it("a grandparent only the exercises shared with them", () => {
    const g = member("grandparent", ["ex1"]);
    expect(canReadEntry(g, ref(), TODAY)).toBe(true);
    expect(canCreateEntry(g, ref(), TODAY)).toBe(true);
    expect(canReadEntry(g, ref({ exerciseId: "ex2" }), TODAY)).toBe(false);
    expect(canReadEntry(g, ref({ exerciseId: undefined }), TODAY)).toBe(false);
    expect(canReadEntry(member("grandparent"), ref(), TODAY)).toBe(false);
    expect(canEditEntry(g, "u", { ...ref(), loggedBy: "other" }, TODAY)).toBe(false);
    expect(canEditEntry(g, "u", { ...ref(), loggedBy: "u" }, TODAY)).toBe(true);
  });
  it("a teacher and a specialist read what they are given but log nothing yet", () => {
    const grant = {
      trackers: ["meal"],
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      start: "00:00",
      end: "23:59",
      home_summary: false,
    };
    const teacher = member("teacher", ["ex1"], { grant });
    expect(canReadEntry(teacher, ref(), TODAY)).toBe(false);
    expect(canCreateEntry(teacher, ref(), TODAY, 600)).toBe(false);
    const spec = member("specialist", ["ex1"], {
      childIds: ["a"],
      grant: {
        discipline: "ot",
        title: "x",
        packs: [],
        see_trackers: [],
        history_days: 7,
        care_team: false,
        valid_until: "2027-06-01",
      },
    });
    expect(canReadEntry(spec, ref(), TODAY)).toBe(true);
    expect(canReadEntry(spec, ref({ exerciseId: "ex2" }), TODAY)).toBe(false);
    expect(canReadEntry(spec, ref({ childId: "b" }), TODAY)).toBe(false);
    expect(canCreateEntry(spec, ref(), TODAY)).toBe(false);
  });
});
