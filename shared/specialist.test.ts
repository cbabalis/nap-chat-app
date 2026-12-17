import { describe, expect, it } from "vitest";
import {
  canCreateEntry,
  canEditEntry,
  canInviteRole,
  canReadEntry,
  can,
  historyStart,
  isActive,
  isGranted,
  isScoped,
  type Member,
} from "./policy.ts";
import {
  defaultSpecialistGrant,
  parseSpecialistGrant,
  specialistSees,
  widening,
  type SpecialistGrant,
} from "./specialist.ts";
import { grantSchema } from "./grant.ts";

const TODAY = "2026-12-15";
const grant = (over: Partial<SpecialistGrant> = {}): SpecialistGrant => ({
  ...defaultSpecialistGrant("psych", TODAY),
  title: "Ψυχολόγος",
  ...over,
});
const member = (g: unknown, childIds: string[] | null = ["a"]): Member => ({
  role: "specialist",
  childIds,
  grant: g as Member["grant"],
});
const entry = (over: Record<string, unknown> = {}) => ({
  childId: "a",
  date: TODAY,
  trackerKey: "sleep",
  minutes: 600,
  ...over,
});

describe("the specialist grant", () => {
  it("suggests what each discipline usually needs, for six months", () => {
    expect(defaultSpecialistGrant("psych", TODAY)).toMatchObject({
      see_trackers: ["sleep", "mood"],
      packs: ["behaviour"],
      history_days: 30,
      valid_until: "2027-06-15",
      care_team: false,
    });
    expect(defaultSpecialistGrant("speech", TODAY).see_trackers).toEqual([]);
    expect(defaultSpecialistGrant("other", TODAY).packs).toEqual([]);
  });

  it("is not a teacher's grant, and a teacher's is not a specialist's", () => {
    const teacher = { trackers: ["meal"], weekdays: [1], start: "08:00", end: "09:00" };
    expect(parseSpecialistGrant({ ...teacher, home_summary: false })).toBeNull();
    expect(grantSchema.safeParse(grant()).success).toBe(false);
    expect(parseSpecialistGrant(null)).toBeNull();
    expect(parseSpecialistGrant({ ...grant(), see_trackers: ["health"] })).toBeNull();
  });
});

describe("what a specialist may read (default deny)", () => {
  const m = member(grant({ see_trackers: ["sleep"], history_days: 7 }));
  it("a shared tracker, inside the window, for a named child", () => {
    expect(canReadEntry(m, entry(), TODAY)).toBe(true);
    expect(canReadEntry(m, entry({ date: "2026-12-09" }), TODAY)).toBe(true);
  });
  it("nothing else", () => {
    expect(canReadEntry(m, entry({ date: "2026-12-08" }), TODAY)).toBe(false);
    expect(canReadEntry(m, entry({ date: "2026-12-16" }), TODAY)).toBe(false);
    expect(canReadEntry(m, entry({ trackerKey: "meal" }), TODAY)).toBe(false);
    expect(canReadEntry(m, entry({ trackerKey: "health" }), TODAY)).toBe(false);
    expect(canReadEntry(m, entry({ trackerKey: undefined }), TODAY)).toBe(false);
    expect(canReadEntry(m, entry({ childId: "b" }), TODAY)).toBe(false);
  });
  it("not with no children, a broken grant or no grant", () => {
    expect(canReadEntry(member(grant(), []), entry(), TODAY)).toBe(false);
    expect(canReadEntry(member({ discipline: "ot" }), entry(), TODAY)).toBe(false);
    expect(canReadEntry(member(null), entry(), TODAY)).toBe(false);
  });
  it("logs and edits nothing", () => {
    expect(canCreateEntry(m, entry(), TODAY, 600)).toBe(false);
    expect(canEditEntry(m, "u", { ...entry(), loggedBy: "u" }, TODAY, 600)).toBe(false);
  });
  it("starts the window at today minus the days kept", () => {
    expect(historyStart(m, TODAY)).toBe("2026-12-09");
    expect(historyStart(member(null), TODAY)).toBe(TODAY);
    expect(
      specialistSees(grant({ see_trackers: ["sleep"], history_days: 7 }), entry(), TODAY),
    ).toBe(true);
  });
});

describe("when the access is live", () => {
  it("until the last day, and not when paused or broken", () => {
    const g = grant({ valid_until: TODAY });
    expect(isActive(member(g), TODAY)).toBe(true);
    expect(isActive(member(g), "2026-12-16")).toBe(false);
    expect(isActive(member({ ...g, paused: true }), TODAY)).toBe(false);
    expect(isActive(member({ discipline: "ot" }), TODAY)).toBe(false);
    expect(isActive(member(null), TODAY)).toBe(false);
  });
});

describe("what the role may do", () => {
  const s = member(grant());
  it("is granted but not scoped, and has no management actions", () => {
    expect(isGranted(s)).toBe(true);
    expect(isScoped(s)).toBe(false);
    for (const a of [
      "viewMembers",
      "viewCare",
      "invite",
      "manageChildren",
      "export",
      "viewInsights",
      "viewHistory",
      "manageTrackers",
      "renameActivity",
    ] as const) {
      expect(can(s, a), a).toBe(false);
    }
  });
  it("only owners and parents manage the care team or invite one", () => {
    const owner: Member = { role: "owner", childIds: null, grant: null };
    const parent: Member = { role: "parent", childIds: null, grant: null };
    const grandparent: Member = { role: "grandparent", childIds: null, grant: null };
    expect(can(owner, "viewCare") && can(parent, "viewCare")).toBe(true);
    expect(can(grandparent, "viewCare")).toBe(false);
    expect(canInviteRole(parent, "specialist")).toBe(true);
    expect(canInviteRole(s, "specialist")).toBe(false);
    expect(canInviteRole(grandparent, "specialist")).toBe(false);
  });
});

describe("what widens an access (SEC-45)", () => {
  const before = { grant: grant({ see_trackers: ["sleep"], history_days: 30 }), childIds: ["a"] };
  const after = (g: Partial<SpecialistGrant>, childIds: string[] | null = ["a"]) => ({
    grant: { ...before.grant, ...g },
    childIds,
  });
  it("keeping or narrowing widens nothing", () => {
    expect(widening(before, after({}))).toEqual([]);
    expect(
      widening(before, after({ see_trackers: [], history_days: 7, valid_until: "2026-12-16" })),
    ).toEqual([]);
    expect(widening(before, after({ care_team: false }))).toEqual([]);
  });
  it("names each way of giving more", () => {
    expect(widening(before, after({ see_trackers: ["sleep", "mood"] }))).toEqual(["trackers"]);
    expect(widening(before, after({ history_days: 90 }))).toEqual(["history"]);
    expect(widening(before, after({ packs: ["speech"] }))).toEqual(["packs"]);
    expect(widening(before, after({ care_team: true }))).toEqual(["care_team"]);
    expect(widening(before, after({ valid_until: "2099-01-01" }))).toEqual(["later"]);
    expect(widening(before, after({}, ["a", "b"]))).toEqual(["children"]);
    expect(widening(before, after({}, null))).toEqual(["children"]);
  });
  it("a new grant widens everything, and fewer children widen nothing", () => {
    expect(widening(null, after({})).length).toBe(6);
    const two = { ...before, childIds: ["a", "b"] };
    expect(widening(two, after({}, ["a"]))).toEqual([]);
    expect(widening({ ...before, childIds: null }, after({}, ["a"]))).toEqual([]);
  });
});
