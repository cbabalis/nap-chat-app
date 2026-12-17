// Request bodies. Every object is strict: an unknown field (family_id, role, id, logged_by, …)
// is an error, never silently applied (SEC-03, SEC-04), and every value is bounded (SEC-06).
import { z } from "zod";
import { grantSchema, parseGrant } from "./grant.ts";
import { parseSpecialistGrant, specialistGrantSchema } from "./specialist.ts";
import { HISTORY_DAYS, INVITE_EXPIRY_HOURS } from "./invites.ts";
import { CUSTOM_LIMITS, isCustomKey } from "./custom.ts";
import { TRACKER_KEYS, isTrackerKey } from "./trackers.ts";

const name = z.string().trim().min(1).max(60);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const schoolSchema = z.strictObject({
  type: z.enum(["kindergarten", "daycare", "home"]),
  days: z.array(z.int().min(1).max(7)).max(7).optional(),
  start: time.optional(),
  end: time.optional(),
});

export const createFamilySchema = z.strictObject({
  familyName: name,
  timezone: z.string().max(64).refine(isTimeZone),
  child: z.strictObject({
    name,
    birthDate: date.nullable(),
    school: schoolSchema.nullable(),
  }),
  trackers: z.array(z.enum(TRACKER_KEYS)).max(TRACKER_KEYS.length),
});

/** The role a grant is for: a teacher's or a specialist's, and nobody else has one. */
const grantSchemas = z.union([grantSchema, specialistGrantSchema]);

/**
 * A teacher or a specialist comes with their own kind of grant and named children, nobody else
 * with a grant (docs/spec/09, 16). A specialist's grant is also never open-ended in children.
 */
const grantRules = <
  T extends { role: string; grant?: unknown; childIds: unknown; historyDays: unknown },
>(
  v: T,
) => {
  if (v.role === "teacher") {
    return !!parseGrant(v.grant) && v.childIds !== null && v.historyDays === null;
  }
  if (v.role === "specialist") {
    return !!parseSpecialistGrant(v.grant) && v.childIds !== null && v.historyDays === null;
  }
  return v.grant === undefined || v.grant === null;
};

export const createInviteSchema = z
  .strictObject({
    role: z.enum(["parent", "grandparent", "teacher", "specialist"]),
    label: name.nullable(),
    childIds: z.array(z.uuid()).min(1).max(20).nullable(),
    historyDays: z.union([z.literal(HISTORY_DAYS[0]), z.literal(HISTORY_DAYS[1])]).nullable(),
    expiresInHours: z.union(INVITE_EXPIRY_HOURS.map((h) => z.literal(h))),
    grant: grantSchemas.nullable().optional(),
    /** The parent has read what the specialist will see and agrees (SEC-45). */
    consent: z.boolean().optional(),
  })
  .refine(grantRules)
  .refine((v) => v.role !== "specialist" || v.consent === true, {
    message: "consent_required",
    path: ["consent"],
  });

export const previewInviteSchema = z.strictObject({ token });
export const acceptInviteSchema = z.strictObject({ token, name: name.optional() });
export const signInSchema = z.strictObject({ code: z.string().regex(/^\d{8}$/) });

export type CreateFamily = z.infer<typeof createFamilySchema>;
export type CreateInvite = z.infer<typeof createInviteSchema>;

export const updateMemberSchema = z
  .strictObject({
    role: z.enum(["parent", "grandparent", "teacher", "specialist"]),
    label: name.nullable(),
    childIds: z.array(z.uuid()).min(1).max(20).nullable(),
    historyDays: z.union([z.literal(HISTORY_DAYS[0]), z.literal(HISTORY_DAYS[1])]).nullable(),
    grant: grantSchemas.nullable().optional(),
    /** Needed when the change gives a specialist more than they had (SEC-45). */
    consent: z.boolean().optional(),
  })
  .refine(grantRules);

/** Pause or resume a specialist's access. */
export const careStateSchema = z.strictObject({ paused: z.boolean() });

/** A specialist opened a child's care page or report (SEC-46). */
export const careViewSchema = z.strictObject({
  childId: z.uuid(),
  what: z.enum(["care_page", "report"]),
});

export const transferSchema = z.strictObject({ userId: z.uuid() });

const childName = z.string().trim().min(1).max(40);
const color = z.string().regex(/^#[0-9a-f]{6}$/);

export const childSchema = z.strictObject({
  name: childName,
  birthDate: date.nullable(),
  school: schoolSchema.nullable(),
});

export const updateChildSchema = z.strictObject({
  name: childName.optional(),
  birthDate: date.nullable().optional(),
  school: schoolSchema.nullable().optional(),
  color: color.optional(),
  photoId: z.uuid().nullable().optional(),
  archived: z.boolean().optional(),
});

const mealSlot = z.strictObject({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: childName.optional(),
  time,
  days: z.array(z.int().min(1).max(7)).max(7),
  icon: z.string().regex(/^[a-z]{1,20}$/),
  hidden: z.boolean().optional(),
});

export const childTrackersSchema = z.strictObject({
  trackers: z
    .array(
      z.strictObject({
        // a built-in tracker, or one of the family's own (checked against the family, M14)
        key: z.string().refine((k) => isTrackerKey(k) || isCustomKey(k)),
        enabled: z.boolean(),
        slots: z
          .array(mealSlot)
          .max(12)
          .refine((slots) => new Set(slots.map((x) => x.key)).size === slots.length)
          .optional(),
      }),
    )
    // archived ones may still be listed
    .max(TRACKER_KEYS.length + 4 * CUSTOM_LIMITS.trackers)
    .refine((list) => new Set(list.map((x) => x.key)).size === list.length),
});

export const updateFamilySchema = z.strictObject({
  name: name.optional(),
  timezone: z.string().max(64).refine(isTimeZone).optional(),
  places: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
});

/** Typed by hand, so a slip cannot delete. */
export const confirmSchema = z.strictObject({ confirm: z.string().max(60) });

export const updateMeSchema = z.strictObject({
  displayName: name.optional(),
  color: color.optional(),
  simpleMode: z.boolean().optional(),
  lastFamilyId: z.uuid().optional(),
});

export type UpdateMember = z.infer<typeof updateMemberSchema>;
export type ChildInput = z.infer<typeof childSchema>;
export type UpdateChild = z.infer<typeof updateChildSchema>;
export type ChildTrackersInput = z.infer<typeof childTrackersSchema>;
export type UpdateFamily = z.infer<typeof updateFamilySchema>;
export type UpdateMe = z.infer<typeof updateMeSchema>;
