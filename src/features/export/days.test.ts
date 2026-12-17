import { describe, expect, it } from "vitest";
import type { ServerEntry } from "../../../shared/entries.ts";
import { DEFAULT_MEAL_SLOTS } from "../../../shared/trackers.ts";
import i18n from "../../i18n";
import { averages, dayRows, dayTable } from "./days";
import { backup } from "./files";

let n = 0;
const entry = (tracker_key: string, start_at: string, over: Partial<ServerEntry> = {}) =>
  ({
    id: `e${n++}`,
    family_id: "f",
    child_id: "c",
    tracker_key,
    slot_key: null,
    start_at,
    end_at: null,
    attrs: {},
    place: null,
    note: null,
    photo_id: null,
    logged_by: "u",
    source: "app",
    field_clock: {},
    created_at: start_at,
    updated_at: start_at,
    deleted_at: null,
    ...over,
  }) as ServerEntry;

// Athens is UTC+2 in December.
const entries = [
  entry("wake", "2026-12-07T05:10:00Z"), // 07:10
  entry("meal", "2026-12-07T05:45:00Z", { slot_key: "breakfast", attrs: { amount: 2 } }),
  entry("meal", "2026-12-07T06:00:00Z", { slot_key: "breakfast", attrs: { amount: 4 } }),
  entry("meal", "2026-12-07T11:00:00Z", { slot_key: "lunch", attrs: {} }),
  entry("snack", "2026-12-07T08:00:00Z", { attrs: { kind: "sweet" } }),
  entry("snack", "2026-12-07T13:00:00Z", { attrs: { kind: "fruit" } }),
  entry("activity", "2026-12-07T14:00:00Z", {
    end_at: "2026-12-07T15:00:00Z",
    attrs: { type: "play", where: "outdoor" },
  }),
  entry("activity", "2026-12-07T16:00:00Z", { attrs: { type: "screen", duration_min: 30 } }),
  entry("mood", "2026-12-07T09:00:00Z", { attrs: { score: 4 } }),
  entry("mood", "2026-12-07T15:00:00Z", { attrs: { score: 1 } }),
  // a short sleep, then the night: 21:00 to 07:00
  entry("sleep", "2026-12-07T12:00:00Z", { end_at: "2026-12-07T12:20:00Z" }),
  entry("sleep", "2026-12-07T19:00:00Z", { end_at: "2026-12-08T05:00:00Z" }),
  entry("wake", "2026-12-08T05:00:00Z"),
];
const ctx = { timezone: "Europe/Athens", from: "", to: "" };

describe("days", () => {
  it("adds up each child-day", () => {
    const rows = dayRows(entries, {
      ...ctx,
      dayTags: [{ child_id: "c", day: "2026-12-09", tags: ["sick"] }],
    } as never);
    expect(rows.map((r) => r.day)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    const [d] = rows;
    expect(d).toMatchObject({
      wake: 7 * 60 + 10,
      bedtime: 21 * 60,
      sleep: 600,
      snacks: 2,
      sweets: 1,
      activity: 60,
      outdoor: 60,
      screen: 30,
      mood: 2.5,
    });
    expect([...d!.meals]).toEqual([
      ["breakfast", 4],
      ["lunch", null],
    ]);
    expect(rows[2]!.tags).toEqual(["sick"]);
    expect(rows[2]!.logged.size).toBe(0);
  });

  it("keeps to the chosen days", () => {
    expect(
      dayRows(entries, { ...ctx, from: "2026-12-08", to: "2026-12-08" }).map((r) => r.day),
    ).toEqual(["2026-12-08"]);
  });

  it("averages over the days with something logged", () => {
    const a = averages(dayRows(entries, ctx));
    expect(a.days).toBe(2);
    expect(a.sleep).toBe(600);
    expect(a.bedtime).toBe(21 * 60);
    expect(a.wake).toBe(7 * 60 + 5);
    expect(a.meals.get("breakfast")).toEqual({ days: 1, amount: 4 });
    expect(a.meals.get("lunch")).toEqual({ days: 1, amount: null });
    expect(a.snacksPerWeek).toBe(7);
    expect(a.screenPerDay).toBe(15);
    expect(a.restPerDay).toBeNull();
  });

  it("is a sheet with a column per meal and only the optional trackers in use", () => {
    const table = dayTable(entries, {
      ...ctx,
      t: i18n.getFixedT("el"),
      childName: () => "Νίκος",
      memberName: () => "",
      slotsOf: () => DEFAULT_MEAL_SLOTS,
    });
    expect(table.header).toContain("Πρωινό");
    expect(table.header).toContain("Διάθεση (0–4)");
    expect(table.header).not.toContain("Νερό (ποτήρια)");
    const first = table.rows[0]!;
    const at = (name: string) => first[table.header.indexOf(name)];
    expect(at("Ημέρα")).toEqual({ date: "2026-12-07" });
    expect(at("Ξύπνημα")).toEqual({ clock: 430 });
    expect(at("Πρωινό")).toBe(4);
    expect(at("Μεσημεριανό")).toBe("✓");
    expect(at("Γεύματα")).toBe(2);
  });
});

describe("JSON backup", () => {
  it("holds the facts and names, not sync bookkeeping or sign-in details", () => {
    const file = backup({
      family: { id: "f", name: "Οικογένεια", timezone: "Europe/Athens", places: [] },
      children: [
        {
          id: "c",
          name: "Νίκος",
          birthDate: null,
          color: "#000",
          photoId: null,
          school: null,
          trackers: [{ key: "mood", enabled: true, config: {} }],
        },
      ],
      members: [
        {
          userId: "u",
          displayName: "Μαρία",
          label: "Μαμά",
          color: "#000",
          role: "owner",
          historyDays: null,
          childIds: null,
        },
      ],
      entries: entries.slice(0, 1),
      dayTags: [],
      exportedAt: new Date("2026-12-14T10:00:00Z"),
    });
    expect(file.version).toBe(1);
    expect(file.child_trackers).toEqual([
      { child_id: "c", key: "mood", enabled: true, config: {} },
    ]);
    expect(file.members).toEqual([{ id: "u", name: "Μαμά", role: "owner" }]);
    expect(file.entries[0]).not.toHaveProperty("field_clock");
    expect(file.entries[0]).not.toHaveProperty("family_id");
    expect(JSON.stringify(file)).not.toContain("historyDays");
  });
});
