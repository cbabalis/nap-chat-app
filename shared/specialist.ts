// A specialist's grant (docs/spec/16): a therapist the parents invited, who sees only what the
// grant lists, for a limited time, and logs nothing of their own in this milestone (M15).
// Stored in family_members."grant" like a teacher's; the two shapes never parse as each other.
import { z } from "zod";
import { addDays } from "./time.ts";
import { TRACKER_KEYS } from "./trackers.ts";

export const DISCIPLINES = [
  "ot",
  "speech",
  "psych",
  "special_ed",
  "physio",
  "paediatric",
  "other",
] as const;
export type Discipline = (typeof DISCIPLINES)[number];

/** What a parent can share with a specialist: everything but health, which stays in the family. */
export const SPECIALIST_TRACKERS = [
  "wake",
  "sleep",
  "meal",
  "snack",
  "activity",
  "mood",
  "rest",
  "toilet",
  "teeth",
  "water",
] as const satisfies readonly (typeof TRACKER_KEYS)[number][];

/** Observation packs a specialist may be given (M17 turns them on; here they are only recorded). */
export const PACKS = ["speech", "ot", "behaviour"] as const;

/** How far back the shared trackers reach, in days counting today. */
export const SPECIALIST_HISTORY_DAYS = [7, 30, 90, 180] as const;

const unique = (list: readonly unknown[]) => new Set(list).size === list.length;

export const specialistGrantSchema = z.strictObject({
  discipline: z.enum(DISCIPLINES),
  title: z.string().trim().min(1).max(40),
  packs: z.array(z.enum(PACKS)).max(PACKS.length).refine(unique, { message: "duplicates" }),
  see_trackers: z
    .array(z.enum(SPECIALIST_TRACKERS))
    .max(SPECIALIST_TRACKERS.length)
    .refine(unique, { message: "duplicates" }),
  history_days: z.union(SPECIALIST_HISTORY_DAYS.map((d) => z.literal(d))),
  /** Whether this specialist and the other specialists who also have it on see each other's notes. */
  care_team: z.boolean(),
  /** Last valid day, "YYYY-MM-DD" in the family's time zone. A specialist always has an end. */
  valid_until: z.iso.date(),
  /** A parent has paused the access: it comes back when they say so. */
  paused: z.boolean().optional(),
});

export type SpecialistGrant = z.infer<typeof specialistGrantSchema>;

/** A stored grant that no longer parses (or is a teacher's) grants nothing. */
export function parseSpecialistGrant(value: unknown): SpecialistGrant | null {
  const parsed = specialistGrantSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The pre-ticked suggestions for each discipline (docs/spec/16): only what the work needs. */
export const SUGGESTED_TRACKERS: Record<Discipline, SpecialistGrant["see_trackers"]> = {
  speech: [],
  ot: ["meal", "snack"],
  psych: ["sleep", "mood"],
  special_ed: [],
  physio: ["activity"],
  paediatric: [],
  other: [],
};
const OWN_PACK: Partial<Record<Discipline, (typeof PACKS)[number]>> = {
  speech: "speech",
  ot: "ot",
  psych: "behaviour",
};

/** Six months of access, the discipline's own pack and the trackers its work usually needs. */
export function defaultSpecialistGrant(discipline: Discipline, today: string): SpecialistGrant {
  const pack = OWN_PACK[discipline];
  return {
    discipline,
    title: "",
    packs: pack ? [pack] : [],
    see_trackers: [...SUGGESTED_TRACKERS[discipline]],
    history_days: 30,
    care_team: false,
    valid_until: addDays(today, 182),
  };
}

/** What the grant lets the specialist see about the child, as the consent screen lists it. */
export interface Scope {
  trackers: readonly string[];
  historyDays: number;
  packs: readonly string[];
  careTeam: boolean;
  validUntil: string;
}
export const scopeOf = (g: SpecialistGrant): Scope => ({
  trackers: g.see_trackers,
  historyDays: g.history_days,
  packs: g.packs,
  careTeam: g.care_team,
  validUntil: g.valid_until,
});

/** What an access change adds, by name. Nothing listed means it only narrows or keeps (SEC-45). */
export type Widening = "trackers" | "history" | "packs" | "care_team" | "later" | "children";

/**
 * What the change gives the specialist that they did not have. A new grant (`before` null) widens
 * everything it lists. Children: `null` is all of them.
 */
export function widening(
  before: { grant: SpecialistGrant; childIds: string[] | null } | null,
  after: { grant: SpecialistGrant; childIds: string[] | null },
): Widening[] {
  if (!before) return ["trackers", "history", "packs", "care_team", "later", "children"];
  const out: Widening[] = [];
  const b = before.grant;
  const a = after.grant;
  if (a.see_trackers.some((k) => !b.see_trackers.includes(k))) out.push("trackers");
  if (a.history_days > b.history_days) out.push("history");
  if (a.packs.some((p) => !b.packs.includes(p))) out.push("packs");
  if (a.care_team && !b.care_team) out.push("care_team");
  if (a.valid_until > b.valid_until) out.push("later");
  const more =
    before.childIds !== null &&
    (after.childIds === null || after.childIds.some((id) => !before.childIds!.includes(id)));
  if (more) out.push("children");
  return out;
}

/** The first day of the trackers a specialist sees, today counting as day one. */
export const specialistStart = (g: SpecialistGrant, today: string) =>
  addDays(today, 1 - g.history_days);

/** May the specialist see this tracker's entry on this day? Default deny (SEC-44). */
export function specialistSees(
  g: SpecialistGrant,
  e: { date: string; trackerKey?: string },
  today: string,
): boolean {
  if (e.trackerKey === undefined) return false;
  if (!(g.see_trackers as string[]).includes(e.trackerKey)) return false;
  return e.date >= specialistStart(g, today) && e.date <= today;
}
