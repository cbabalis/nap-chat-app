import { describe, expect, it } from "vitest";
import { duplicateOf } from "./duplicates.ts";
import type { Entry } from "./entries.ts";

const now = Date.parse("2026-01-01T13:00:00Z");
const entry = (over: Partial<Entry>) =>
  ({
    tracker_key: "meal",
    slot_key: "lunch",
    logged_by: "mum",
    start_at: "2026-01-01T09:00:00.000Z",
    ...over,
  }) as Entry;

describe("duplicate guard", () => {
  const lunch = { trackerKey: "meal", slotKey: "lunch" };
  it("catches another person's meal in the same slot, however old", () => {
    const e = entry({});
    expect(duplicateOf([e], "dad", lunch, now)).toBe(e);
    expect(duplicateOf([e], "mum", lunch, now)).toBeUndefined();
    expect(duplicateOf([e], "dad", { trackerKey: "meal", slotKey: "dinner" }, now)).toBeUndefined();
  });
  it("catches other trackers for 20 minutes only, and never snacks", () => {
    const at = (min: number) => new Date(now - min * 60_000).toISOString();
    const recent = entry({ tracker_key: "activity", start_at: at(19) });
    const old = entry({ tracker_key: "activity", start_at: at(21) });
    expect(duplicateOf([recent], "dad", { trackerKey: "activity" }, now)).toBe(recent);
    expect(duplicateOf([old], "dad", { trackerKey: "activity" }, now)).toBeUndefined();
    const snack = entry({ tracker_key: "snack", start_at: at(1) });
    expect(duplicateOf([snack], "dad", { trackerKey: "snack" }, now)).toBeUndefined();
  });
});
