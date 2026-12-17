// Response shapes, imported as types by both sides.
import type { Role } from "./policy.ts";

export interface FamilySummary {
  id: string;
  name: string;
  role: Role;
}
export interface Me {
  user: { id: string; displayName: string; color: string; simpleMode: boolean };
  families: FamilySummary[];
  lastFamilyId: string | null;
}
export interface Family {
  id: string;
  name: string;
  timezone: string;
  role: Role;
  childIds: string[] | null;
  /** My own grant, when I am a teacher. */
  grant: import("./grant.ts").TeacherGrant | null;
  /** My own grant, when I am a specialist. */
  care: import("./specialist.ts").SpecialistGrant | null;
  /** The family's own places, besides the built-in ones. */
  places: string[];
}
export interface Child {
  id: string;
  name: string;
  birthDate: string | null;
  color: string;
  photoId: string | null;
  school: School | null;
  trackers: ChildTracker[];
}
export interface School {
  type: "kindergarten" | "daycare" | "home";
  days?: number[];
  start?: string;
  end?: string;
}
export interface ChildTracker {
  key: string;
  enabled: boolean;
  config: { slots?: import("./trackers.ts").MealSlot[] };
}
export interface FamilyMember {
  userId: string;
  displayName: string;
  color: string;
  role: Role;
  label: string | null;
  historyDays: number | null;
  childIds: string[] | null;
}
export interface PendingInvite {
  id: string;
  role: Role;
  label: string | null;
  expiresAt: string;
}
export interface CreatedInvite {
  id: string;
  url: string;
  expiresAt: string;
}
export interface InvitePreview {
  kind: "family" | "new_family";
  role: Role;
  label: string | null;
  familyName: string | null;
  inviterName: string | null;
  childNames: string[];
}
export interface Accepted {
  familyId: string | null;
}
export interface MemberDetail extends FamilyMember {
  /** A teacher's grant, for those who manage it (docs/spec/09). */
  grant: import("./grant.ts").TeacherGrant | null;
  /** A specialist's grant, for those who manage it (docs/spec/16). */
  care: import("./specialist.ts").SpecialistGrant | null;
  joinedAt: string;
  invitedBy: string | null;
  entryCount: number;
}
export interface Device {
  id: string;
  device: string | null;
  lastSeenAt: string;
  current: boolean;
  /** Whose sign-in code opened it, if not the person's own. */
  codeFrom: string | null;
}
export interface AuditRow {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  target: string | null;
}
export interface ArchivedChild {
  id: string;
  name: string;
}

/** A teacher's one line about home today (docs/spec/09). */
export interface HomeSummary {
  childId: string;
  /** Minutes after midnight, family time. */
  wokeAt: number | null;
  sleepMinutes: number | null;
  meals: number;
}

/** A member's reminder settings for one family (docs/spec/11). Quiet hours in family time. */
export interface ReminderPrefs {
  missedMeal: boolean;
  longSleep: boolean;
  quietStart: string | null;
  quietEnd: string | null;
}

/** One specialist as the parents see them (docs/spec/16): what they see, until when, last look. */
export interface CareMember {
  userId: string;
  displayName: string;
  color: string;
  label: string | null;
  childIds: string[] | null;
  grant: import("./specialist.ts").SpecialistGrant;
  joinedAt: string;
  /** When they last opened a child's care page or report, or null if never. */
  lastViewed: string | null;
}
