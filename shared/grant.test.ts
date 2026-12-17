import { describe, expect, it } from "vitest";
import { coversTracker, defaultGrant, grantSchema } from "./grant.ts";

describe("grant", () => {
  it("defaults to the child's school days and hours, to the end of the school year", () => {
    const g = defaultGrant({ days: [5, 1, 3], start: "08:30", end: "13:00" }, "2026-12-14");
    expect(g).toMatchObject({ weekdays: [1, 3, 5], start: "08:30", end: "13:00" });
    expect(g.valid_until).toBe("2027-06-30");
    expect(defaultGrant(null, "2027-03-01").valid_until).toBe("2027-06-30");
    expect(defaultGrant(null, "2026-12-14").weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(grantSchema.safeParse(g).success).toBe(true);
  });

  it("refuses hours out of order, and wake, night sleep or health", () => {
    const g = defaultGrant(null, "2026-12-14");
    expect(grantSchema.safeParse({ ...g, start: "16:00", end: "08:00" }).success).toBe(false);
    for (const tracker of ["wake", "sleep", "health"]) {
      expect(grantSchema.safeParse({ ...g, trackers: [tracker] }).success).toBe(false);
    }
    expect(grantSchema.safeParse({ ...g, extra: 1 }).success).toBe(false);
  });

  it("limits meals to the granted slots", () => {
    const g = { trackers: ["meal", "snack"] as ("meal" | "snack")[], slots: ["lunch"] };
    expect(coversTracker(g, "meal", "lunch")).toBe(true);
    expect(coversTracker(g, "meal", "breakfast")).toBe(false);
    expect(coversTracker(g, "meal", null)).toBe(false);
    expect(coversTracker(g, "snack", null)).toBe(true);
    expect(coversTracker({ trackers: ["meal"] }, "meal", "breakfast")).toBe(true);
  });
});
