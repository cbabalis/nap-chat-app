// A scoped member's grant (docs/spec/09): which trackers, on which weekdays and hours, until when.
// Kept generic so the Phase 3 specialist reuses the window, valid_until and tracker filtering.
import { z } from "zod";
import { toMinutes, weekday } from "./time.ts";
import { TRACKER_KEYS } from "./trackers.ts";

/** What a teacher can be given: the school day's things. Wake, night sleep and health stay home. */
export const TEACHER_TRACKERS = [
  "meal",
  "snack",
  "activity",
  "rest",
  "toilet",
  "water",
  "mood",
  "teeth",
] as const satisfies readonly (typeof TRACKER_KEYS)[number][];

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const grantSchema = z
  .strictObject({
    trackers: z.array(z.enum(TEACHER_TRACKERS)).min(1).max(TEACHER_TRACKERS.length),
    /** Meal slots allowed when meals are granted; absent = every slot. */
    slots: z
      .array(z.string().regex(/^[a-z0-9_]{1,40}$/))
      .min(1)
      .max(12)
      .optional(),
    weekdays: z.array(z.int().min(1).max(7)).min(1).max(7),
    start: time,
    end: time,
    /** Last valid day in the family's time zone; absent = no end. */
    valid_until: z.iso.date().optional(),
    /** A one-line view of today at home (sleep, meals so far). */
    home_summary: z.boolean(),
  })
  .refine((g) => g.start < g.end, { message: "start before end", path: ["end"] });

export type TeacherGrant = z.infer<typeof grantSchema>;

/** What a teacher logs by default: the school day's meals, snacks, activities and rest. */
export const SCHOOL_TRACKERS = ["meal", "snack", "activity", "rest"] as const;
export const SCHOOL_SLOTS = ["morning_snack", "lunch"];

/** The child's school days and hours, else weekdays 08:00–16:00; valid to the next 30 June. */
export function defaultGrant(
  school: { days?: number[]; start?: string; end?: string } | null,
  today: string,
): TeacherGrant {
  const june = `${today.slice(0, 4)}-06-30`;
  return {
    trackers: [...SCHOOL_TRACKERS],
    slots: [...SCHOOL_SLOTS],
    weekdays: school?.days?.length ? [...school.days].sort() : [1, 2, 3, 4, 5],
    start: school?.start ?? "08:00",
    end: school?.end ?? "16:00",
    valid_until: today <= june ? june : `${Number(today.slice(0, 4)) + 1}-06-30`,
    home_summary: false,
  };
}

/** Is this moment (a day and minutes after midnight, family time) inside the grant's hours? */
export function inWindow(
  grant: Pick<TeacherGrant, "weekdays" | "start" | "end">,
  date: string,
  minutes: number,
): boolean {
  return (
    grant.weekdays.includes(weekday(date)) &&
    minutes >= toMinutes(grant.start) &&
    minutes <= toMinutes(grant.end)
  );
}

/** Does the grant cover this tracker (and meal slot)? */
export function coversTracker(
  grant: Pick<TeacherGrant, "trackers" | "slots">,
  trackerKey: string,
  slotKey: string | null,
): boolean {
  if (!(grant.trackers as string[]).includes(trackerKey)) return false;
  return trackerKey !== "meal" || !grant.slots || (!!slotKey && grant.slots.includes(slotKey));
}

/** A stored grant that no longer parses (an older shape) grants nothing. */
export function parseGrant(value: unknown): TeacherGrant | null {
  const parsed = grantSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A grant the server will take: something to log, some day, hours in order. */
export const grantReady = (g: TeacherGrant) =>
  g.trackers.length > 0 &&
  g.weekdays.length > 0 &&
  g.start < g.end &&
  (!g.trackers.includes("meal") || !g.slots || g.slots.length > 0);
