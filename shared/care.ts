// Goals and home exercises (docs/spec/16, M16): what a specialist or a parent writes down for a
// child, and the practice entries that answer it. Pure: the server and the screens share it.
import { z } from "zod";
import type { Entry } from "./entries.ts";
import { local } from "./time.ts";
import { isoWeekOf } from "./week.ts";

/** What a goal belongs to. A paediatrician does not set therapy goals. */
export const GOAL_DISCIPLINES = ["ot", "speech", "psych", "special_ed", "physio", "other"] as const;
export type GoalDiscipline = (typeof GOAL_DISCIPLINES)[number];
export const MEASURES = ["help_level", "count", "yes_no", "scale5"] as const;
export type Measure = (typeof MEASURES)[number];
export const GOAL_STATUSES = ["active", "paused", "achieved", "archived"] as const;
export const EXERCISE_STATUSES = ["active", "paused", "archived"] as const;
/** The people besides the parents who may be shown an exercise. */
export const SHARE_ROLES = ["grandparent", "teacher"] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];
/** The practice entry's tracker key: an ordinary entry, so it syncs, merges and exports. */
export const PRACTICE_KEY = "practice";

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();
const day = z.iso.date().nullable();

export const goalInputSchema = z.strictObject({
  childId: z.uuid(),
  discipline: z.enum(GOAL_DISCIPLINES),
  title: text(80).min(1),
  description: optional(500),
  measure: z.enum(MEASURES),
  baseline: optional(200),
  target: optional(200),
  reviewOn: day,
});
export const goalUpdateSchema = z
  .strictObject({
    title: text(80).min(1),
    description: optional(500),
    measure: z.enum(MEASURES),
    baseline: optional(200),
    target: optional(200),
    reviewOn: day,
    status: z.enum(GOAL_STATUSES),
  })
  .partial();

const suggestedTime = z.union([
  z.enum(["morning", "afternoon", "evening"]),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
]);
const freq = z.strictObject({
  per: z.enum(["day", "week"]),
  times: z.int().min(1).max(14),
});
const shareList = z
  .array(z.enum(SHARE_ROLES))
  .max(SHARE_ROLES.length)
  .refine((l) => new Set(l).size === l.length);

export const exerciseInputSchema = z.strictObject({
  goalId: z.uuid(),
  title: text(60).min(1),
  instructions: optional(1000),
  freq,
  suggestedTime: suggestedTime.nullable(),
  durationMin: z.int().min(1).max(120).nullable(),
  countLabel: optional(20),
  /** Only a parent decides who else sees it (docs/spec/16). */
  visibleTo: shareList.optional(),
});
export const exerciseUpdateSchema = z
  .strictObject({
    title: text(60).min(1),
    instructions: optional(1000),
    freq,
    suggestedTime: suggestedTime.nullable(),
    durationMin: z.int().min(1).max(120).nullable(),
    countLabel: optional(20),
    visibleTo: shareList,
    status: z.enum(EXERCISE_STATUSES),
  })
  .partial();

export type GoalInput = z.infer<typeof goalInputSchema>;
export type GoalUpdate = z.infer<typeof goalUpdateSchema>;
export type ExerciseInput = z.infer<typeof exerciseInputSchema>;
export type ExerciseUpdate = z.infer<typeof exerciseUpdateSchema>;

export interface Goal {
  id: string;
  childId: string;
  discipline: GoalDiscipline;
  title: string;
  description: string | null;
  measure: Measure;
  baseline: string | null;
  target: string | null;
  reviewOn: string | null;
  status: (typeof GOAL_STATUSES)[number];
  createdBy: string;
  createdAt: string;
}

/**
 * An exercise as one reader may see it. Parents and the specialists who may read the goal get all
 * of it; anyone else gets the title and instructions only, with the clinical fields null (SEC-48).
 */
export interface PlanExercise {
  id: string;
  childId: string;
  title: string;
  instructions: string | null;
  freqPer: "day" | "week";
  freqTimes: number;
  suggestedTime: string | null;
  durationMin: number | null;
  countLabel: string | null;
  status: (typeof EXERCISE_STATUSES)[number];
  goalId: string | null;
  discipline: GoalDiscipline | null;
  visibleTo: ShareRole[] | null;
  createdBy: string | null;
}

export interface CarePlan {
  goals: Goal[];
  exercises: PlanExercise[];
}

/** The attrs of a practice entry. `goal_id` is optional: a reader who may not see goals omits it. */
export const practiceAttrsSchema = z.strictObject({
  exercise_id: z.uuid(),
  goal_id: z.uuid().optional(),
  help: z.int().min(0).max(4).optional(),
  count: z.int().min(0).max(999).optional(),
  how: z.int().min(0).max(4).optional(),
});

/** The help level a first tap starts at: not "alone", which would be assumed praise (docs/spec/16). */
export const DEFAULT_HELP = 3;

const practiceOf = (e: Entry, exerciseId: string) =>
  !e.deleted_at && e.tracker_key === PRACTICE_KEY && e.attrs.exercise_id === exerciseId;

export interface Progress {
  done: number;
  plan: number;
  per: "day" | "week";
  /** Done as often as planned for the period: nothing more is asked. */
  met: boolean;
}

/** How often an exercise was done today or this week (Monday first), in the family's time zone. */
export function progressOf(
  ex: Pick<PlanExercise, "id" | "freqPer" | "freqTimes">,
  entries: Entry[],
  now: number,
  timezone: string,
): Progress {
  const today = local(now, timezone).date;
  const week = isoWeekOf(today);
  const done = entries.filter((e) => {
    if (!practiceOf(e, ex.id)) return false;
    const date = local(Date.parse(e.start_at), timezone).date;
    return ex.freqPer === "day" ? date === today : isoWeekOf(date) === week;
  }).length;
  return { done, plan: ex.freqTimes, per: ex.freqPer, met: done >= ex.freqTimes };
}

/** The help level to start from: the last one logged for this exercise, else the default. */
export function lastHelp(entries: Entry[], exerciseId: string): number {
  const last = entries
    .filter((e) => practiceOf(e, exerciseId) && typeof e.attrs.help === "number")
    .sort((a, b) => b.start_at.localeCompare(a.start_at))[0];
  return (last?.attrs.help as number | undefined) ?? DEFAULT_HELP;
}

/** Active exercises of a child whose goal is still being worked on. */
export function activeFor(plan: CarePlan, childId: string): PlanExercise[] {
  const open = new Set(plan.goals.filter((g) => g.status === "active").map((g) => g.id));
  return plan.exercises.filter(
    (e) =>
      e.childId === childId &&
      e.status === "active" &&
      // a reader who sees no goals is only given exercises that are on
      (e.goalId === null || plan.goals.length === 0 || open.has(e.goalId)),
  );
}

// A device's memory of its exercises' titles, so that a practice entry on the day's list is named
// after its exercise. Filled whenever the plan arrives, like the family's own trackers.
const titles = new Map<string, string>();
export const rememberExercises = (list: Pick<PlanExercise, "id" | "title">[]) => {
  for (const e of list) titles.set(e.id, e.title);
};
export const exerciseTitle = (id: unknown): string | undefined =>
  typeof id === "string" ? titles.get(id) : undefined;
