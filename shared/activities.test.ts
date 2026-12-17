import { describe, expect, it } from "vitest";
import {
  activityKey,
  activityLabel,
  ownActivities,
  renamePlan,
  resolveActivity,
} from "./activities.ts";
import type { Entry } from "./entries.ts";

const BUILT_INS = [
  { type: "bike", label: "Ποδήλατο" },
  { type: "bike", label: "Bike" },
];

let n = 0;
function activity(label: string | null, over: Partial<Entry> = {}): Entry {
  n++;
  return {
    id: `e${n}`,
    tracker_key: "activity",
    attrs: label
      ? { type: "custom", custom: { key: activityKey(label), label } }
      : { type: "bike" },
    updated_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
    deleted_at: null,
    ...over,
  } as Entry;
}

describe("activity names", () => {
  it("ignore accents, case and extra spaces", () => {
    for (const same of ["Πατίνι", "πατινι", "ΠΑΤΙΝΙ", "  Πατίνι ", "Πατί­νι"]) {
      expect(activityKey(same)).toBe("πατινι");
    }
    expect(activityKey("Βόλτα  με   σκύλο")).toBe("βολτα με σκυλο");
  });
  it("are tidied and cut to 40 characters", () => {
    expect(activityLabel("  Πατίνι   στο πάρκο ")).toBe("Πατίνι στο πάρκο");
    expect(activityLabel("α".repeat(60))).toHaveLength(40);
    expect(activityLabel("   ")).toBe("");
  });
});

describe("own activities", () => {
  it("list two spellings once, most used first, with the newest spelling", () => {
    const entries = [activity("Ψάρεμα"), activity("πατινι"), activity("Πατίνι"), activity(null)];
    expect(ownActivities(entries)).toEqual([
      { key: "πατινι", label: "Πατίνι" },
      { key: "ψαρεμα", label: "Ψάρεμα" },
    ]);
  });
  it("forget a typo that was undone", () => {
    const entries = [activity("Παατίνι", { deleted_at: "2026-01-02T00:00:00.000Z" })];
    expect(ownActivities(entries)).toEqual([]);
  });
});

describe("resolveActivity", () => {
  const own = [{ key: "πατινι", label: "Πατίνι" }];
  it("reuses an own activity as it is already written", () => {
    expect(resolveActivity("πατινι", own, BUILT_INS)).toEqual({ type: "custom", custom: own[0] });
  });
  it("takes a built-in name, in any language, as the built-in", () => {
    for (const name of ["ποδήλατο", "BIKE"]) {
      expect(resolveActivity(name, own, BUILT_INS)).toEqual({ type: "bike", custom: null });
    }
  });
  it("makes a new one otherwise, and nothing of an empty name", () => {
    expect(resolveActivity(" Ψάρεμα ", own, BUILT_INS)).toEqual({
      type: "custom",
      custom: { key: "ψαρεμα", label: "Ψάρεμα" },
    });
    expect(resolveActivity("  ", own, BUILT_INS)).toBeNull();
  });
});

describe("renamePlan", () => {
  const a = activity("Πατίνι");
  const b = activity("Πατίνι", { deleted_at: "2026-01-02T00:00:00.000Z" });
  const c = activity("Σκέιτ");
  const all = [a, b, c, activity(null)];
  const plan = (name: string) => renamePlan(all, "πατινι", name, BUILT_INS);

  it("rewrites every entry with that name, deleted ones too", () => {
    expect(plan("Πατίνι με κράνος")).toEqual({
      kind: "rename",
      ids: [a.id, b.id],
      custom: { key: "πατινι με κρανος", label: "Πατίνι με κράνος" },
    });
  });
  it("allows fixing only the spelling", () => {
    expect(plan("ΠΑΤΙΝΙ")).toMatchObject({ kind: "rename", custom: { label: "ΠΑΤΙΝΙ" } });
  });
  it("offers to merge into an activity that exists, under its name", () => {
    expect(plan("σκειτ")).toEqual({
      kind: "merge",
      ids: [a.id, b.id],
      custom: { key: "σκειτ", label: "Σκέιτ" },
    });
  });
  it("refuses a built-in name, and ignores no change", () => {
    expect(plan("Ποδήλατο")).toEqual({ kind: "builtin" });
    expect(plan("Πατίνι")).toEqual({ kind: "none" });
    expect(plan(" ")).toEqual({ kind: "none" });
  });
});
