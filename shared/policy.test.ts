import { describe, expect, it } from "vitest";
import { defaultGrant, type TeacherGrant } from "./grant.ts";
import {
  canCreateEntry,
  canEditEntry,
  canReadEntry,
  can,
  canGrantChildren,
  canInviteRole,
  canSeeChild,
  type Member,
  type Role,
} from "./policy.ts";

const member = (role: Role, over: Partial<Member> = {}): Member => ({
  role,
  childIds: null,
  grant: null,
  ...over,
});
const today = "2026-12-12";

describe("policy", () => {
  it("lets only owners and parents invite and manage children", () => {
    for (const role of ["owner", "parent"] as const) {
      expect(can(member(role), "invite")).toBe(true);
      expect(canInviteRole(member(role), "grandparent")).toBe(true);
      expect(canInviteRole(member(role), "owner")).toBe(false);
      expect(canInviteRole(member(role), "teacher")).toBe(true);
    }
    for (const role of ["grandparent", "teacher"] as const) {
      expect(can(member(role), "invite")).toBe(false);
      expect(can(member(role), "manageChildren")).toBe(false);
    }
  });

  it("lets only owners and parents rename an activity", () => {
    expect(can(member("owner"), "renameActivity")).toBe(true);
    expect(can(member("parent"), "renameActivity")).toBe(true);
    expect(can(member("grandparent"), "renameActivity")).toBe(false);
    expect(can(member("teacher"), "renameActivity")).toBe(false);
    expect(can(member("parent"), "viewInsights")).toBe(true);
    expect(can(member("grandparent"), "viewInsights")).toBe(false);
    expect(can(member("teacher"), "viewInsights")).toBe(false);
  });

  it("limits children by childIds", () => {
    const m = member("grandparent", { childIds: ["a"] });
    expect(canSeeChild(m, "a", today)).toBe(true);
    expect(canSeeChild(m, "b", today)).toBe(false);
    expect(canSeeChild(member("parent"), "b", today)).toBe(true);
  });

  it("denies a scoped role without a live grant", () => {
    expect(canSeeChild(member("teacher"), "a", today)).toBe(false);
    const until = (valid_until: string) => member("teacher", { grant: { valid_until } });
    expect(canSeeChild(until("2026-12-11"), "a", today)).toBe(false);
    expect(canSeeChild(until(today), "a", today)).toBe(true);
    expect(canSeeChild(member("teacher", { grant: {} }), "a", today)).toBe(true);
  });

  it("never widens the inviter's own child access", () => {
    const m = member("parent", { childIds: ["a"] });
    expect(canGrantChildren(m, ["a"])).toBe(true);
    expect(canGrantChildren(m, ["a", "b"])).toBe(false);
    expect(canGrantChildren(m, null)).toBe(false);
  });
});

describe("entries", () => {
  const today = "2026-03-10";
  const entry = { childId: "c", date: today, loggedBy: "u" };
  const gran = { ...member("grandparent"), historyDays: 7 };

  it("lets a grandparent see only their window", () => {
    expect(canReadEntry(gran, { childId: "c", date: "2026-03-04" }, today)).toBe(true);
    expect(canReadEntry(gran, { childId: "c", date: "2026-03-03" }, today)).toBe(false);
  });
  it("lets a grandparent edit only their own", () => {
    expect(canEditEntry(gran, "u", entry, today)).toBe(true);
    expect(canEditEntry(gran, "other", entry, today)).toBe(false);
    expect(canEditEntry(member("parent"), "other", entry, today)).toBe(true);
  });
  it("gives a teacher nothing until grants are enforced", () => {
    const teacher = { ...member("teacher"), grant: {} };
    expect(canReadEntry(teacher, entry, today)).toBe(false);
  });

  describe("a teacher's grant (docs/spec/09, SEC-21)", () => {
    // Saturday 2026-12-12 is not a school day; Monday 2026-12-14 is.
    const monday = "2026-12-14";
    const grant: TeacherGrant = { ...defaultGrant(null, monday), valid_until: "2027-06-30" };
    const teacher = member("teacher", { childIds: ["a"], grant });
    const lunch = {
      childId: "a",
      date: monday,
      minutes: 12 * 60 + 30,
      trackerKey: "meal",
      slotKey: "lunch",
      loggedBy: "t",
    };
    const at = (h: number) => h * 60;

    it("logs a granted tracker for a granted child, during the hours", () => {
      expect(canCreateEntry(teacher, lunch, monday, at(13))).toBe(true);
      expect(canReadEntry(teacher, lunch, monday)).toBe(true);
    });
    it("not outside the hours, nor on a day off", () => {
      expect(canCreateEntry(teacher, lunch, monday, at(17))).toBe(false);
      expect(canCreateEntry(teacher, { ...lunch, minutes: at(7) }, monday, at(13))).toBe(false);
      const saturday = { ...lunch, date: "2026-12-12" };
      expect(canCreateEntry(teacher, saturday, "2026-12-12", at(13))).toBe(false);
    });
    it("not without knowing the time now", () => {
      expect(canCreateEntry(teacher, lunch, monday)).toBe(false);
    });
    it("no backdating, even into yesterday's hours", () => {
      const friday = { ...lunch, date: "2026-12-11" };
      expect(canCreateEntry(teacher, friday, monday, at(13))).toBe(false);
      expect(canReadEntry(teacher, friday, monday)).toBe(false);
    });
    it("not a tracker or meal outside the grant, nor another child", () => {
      expect(canCreateEntry(teacher, { ...lunch, trackerKey: "sleep" }, monday, at(13))).toBe(
        false,
      );
      expect(canCreateEntry(teacher, { ...lunch, slotKey: "breakfast" }, monday, at(13))).toBe(
        false,
      );
      expect(canCreateEntry(teacher, { ...lunch, childId: "b" }, monday, at(13))).toBe(false);
      // a day tag or photo says nothing of tracker or time: refused
      expect(canReadEntry(teacher, { childId: "a", date: monday }, monday)).toBe(false);
    });
    it("edits only their own, the same day, while the hours are on", () => {
      expect(canEditEntry(teacher, "t", lunch, monday, at(13))).toBe(true);
      expect(canEditEntry(teacher, "t", { ...lunch, loggedBy: "p" }, monday, at(13))).toBe(false);
      expect(canEditEntry(teacher, "t", lunch, monday, at(18))).toBe(false);
    });
    it("nothing once the grant has ended, or without one", () => {
      const ended = member("teacher", {
        childIds: ["a"],
        grant: { ...grant, valid_until: "2026-12-13" },
      });
      expect(canCreateEntry(ended, lunch, monday, at(13))).toBe(false);
      expect(canCreateEntry(member("teacher", { childIds: ["a"] }), lunch, monday, at(13))).toBe(
        false,
      );
      // a grant in some older shape grants nothing
      const odd = member("teacher", { childIds: ["a"], grant: { trackers: ["meal"] } });
      expect(canReadEntry(odd, lunch, monday)).toBe(false);
    });
    it("does not limit anyone else by hours", () => {
      expect(canCreateEntry(member("grandparent"), { ...lunch, minutes: at(3) }, monday)).toBe(
        true,
      );
    });
  });
});
