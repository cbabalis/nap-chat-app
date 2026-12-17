// What a device may send about an entry (SEC-03, SEC-06): strict and bounded.
import { z } from "zod";
import { ACTIVITY_NAME_MAX, activityKey, activityLabel } from "../shared/activities.ts";
import { PRACTICE_KEY } from "../shared/care.ts";
import { isCustomKey } from "../shared/custom.ts";
import {
  ACTIVITY_TYPES,
  HEALTH_KINDS,
  TEETH_WHEN,
  TEMP_RANGE,
  TOILET_KINDS,
  isTrackerKey,
} from "../shared/trackers.ts";

const short = z.string().max(40);
const scale5 = z.int().min(0).max(4);
const instant = z.iso.datetime().refine((v) => v >= "2000", "too old");
const foods = z.array(z.strictObject({ key: short, label: short })).max(20);

// The key is recomputed from the label: a client's key is never trusted (file 05).
const custom = z
  .strictObject({ key: z.string().max(80), label: z.string().max(ACTIVITY_NAME_MAX * 2) })
  .transform(({ label }) => {
    const tidy = activityLabel(label);
    return { key: activityKey(tidy), label: tidy };
  })
  .refine((c) => c.key.length > 0);

const ATTRS = {
  wake: z.strictObject({ mood_on_wake: scale5.optional() }),
  sleep: z.strictObject({
    fell_asleep_at: z
      .string()
      .regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/)
      .optional(),
    night_wakings: z.int().min(0).max(20).optional(),
    routine: z
      .array(z.enum(["bath", "teeth", "story", "screen"]))
      .max(4)
      .optional(),
  }),
  meal: z.strictObject({ amount: scale5.optional(), foods: foods.optional() }),
  snack: z.strictObject({
    kind: z.enum(["fruit", "sweet", "salty", "drink", "dairy"]).optional(),
    foods: foods.optional(),
    quantity: z.enum(["little", "normal", "lot"]).optional(),
    given_by: short.optional(),
  }),
  activity: z
    .strictObject({
      type: z.enum([...ACTIVITY_TYPES, "custom"] as unknown as [string, ...string[]]),
      custom: custom.nullable().optional(),
      duration_min: z.int().min(0).max(1440).optional(),
      with: z.array(short).max(20).optional(),
      where: z.enum(["outdoor", "indoor"]).optional(),
      how: scale5.optional(),
      timer: z.boolean().optional(),
    })
    .refine((a) => a.type !== "custom" || !!a.custom),
  mood: z.strictObject({ score: scale5.optional() }),
  rest: z.strictObject({}),
  toilet: z.strictObject({ kind: z.enum(TOILET_KINDS).optional() }),
  teeth: z.strictObject({ when: z.enum(TEETH_WHEN).optional() }),
  health: z.strictObject({
    kind: z.enum(HEALTH_KINDS).optional(),
    // one decimal, as a thermometer shows it
    temp_c: z
      .number()
      .min(TEMP_RANGE.min)
      .max(TEMP_RANGE.max)
      .transform((v) => Math.round(v * 10) / 10)
      .nullable()
      .optional(),
    medicine: z.string().max(80).nullable().optional(),
    dose: short.nullable().optional(),
  }),
  water: z.strictObject({ glasses: z.int().min(1).max(10).optional() }),
};

const fieldClock = z
  .record(
    z.string().regex(/^[a-z_]{1,32}(\.[a-z_]{1,32})?$/),
    z.string().regex(/^\d{1,15}-\d{1,6}-[A-Za-z0-9_]{1,32}$/),
  )
  .refine((c) => Object.keys(c).length <= 32);

export const pushEntrySchema = z
  .strictObject({
    id: z.uuid().toLowerCase(),
    child_id: z.uuid().toLowerCase(),
    // a built-in one, a family's own (its attrs are checked against its definition, M14) or a
    // home exercise done (its attrs are checked against the exercise, M16)
    tracker_key: z.string().refine((k) => isTrackerKey(k) || isCustomKey(k) || k === PRACTICE_KEY),
    slot_key: z
      .string()
      .regex(/^[a-z0-9_]{1,40}$/)
      .nullable(),
    start_at: instant,
    end_at: instant.nullable(),
    attrs: z.record(z.string(), z.unknown()),
    // a built-in place or one of the family's own
    place: z.string().min(1).max(40).nullable(),
    note: z.string().max(1000).nullable(),
    deleted_at: instant.nullable(),
    photo_id: z.uuid().toLowerCase().nullable().optional(),
    field_clock: fieldClock,
  })
  .transform((e, ctx) => {
    if (!isTrackerKey(e.tracker_key)) return e as typeof e & { attrs: Record<string, unknown> };
    const attrs = ATTRS[e.tracker_key].safeParse(e.attrs);
    if (!attrs.success) {
      ctx.addIssue({ code: "custom", message: "attrs" });
      return z.NEVER;
    }
    return { ...e, attrs: attrs.data as Record<string, unknown> };
  });

export type PushItem = z.output<typeof pushEntrySchema>;

export const batchSchema = z.strictObject({ entries: z.array(z.unknown()).min(1).max(50) });

export const renameSchema = z.strictObject({
  from: z.string().min(1).max(80),
  to: z.string().min(1).max(ACTIVITY_NAME_MAX),
});
