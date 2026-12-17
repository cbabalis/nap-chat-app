import { describe, expect, it } from "vitest";
import { clampHlc, compareHlc, formatHlc } from "./hlc.ts";
import { merge, type Mergeable } from "./merge.ts";

const at = (ms: number, device = "a") => formatHlc({ ms, counter: 0, device });

const base: Mergeable = {
  start_at: "2026-01-01T10:00:00.000Z",
  end_at: null,
  slot_key: "lunch",
  place: "home",
  note: null,
  photo_id: null,
  deleted_at: null,
  attrs: { amount: 3 },
  field_clock: { start_at: at(10), place: at(10), "attrs.amount": at(10), deleted_at: at(10) },
};
const edit = (over: Partial<Mergeable>, clock: Record<string, string>): Mergeable => ({
  ...base,
  ...over,
  field_clock: { ...base.field_clock, ...clock },
});

describe("merge", () => {
  it("ignores a clock for a name every object inherits", () => {
    const forged = edit({}, { "attrs.constructor": at(99), "attrs.to_string": at(99) });
    const { result, won } = merge(base, forged);
    expect(won).toEqual([]);
    expect(Object.hasOwn(result.attrs, "constructor")).toBe(false);
  });
  const time = edit({ start_at: "2026-01-01T09:00:00.000Z" }, { start_at: at(20) });
  const amount = edit({ attrs: { amount: 2 } }, { "attrs.amount": at(30, "b") });

  it("keeps concurrent edits of different fields, in either order", () => {
    for (const [x, y] of [
      [time, amount],
      [amount, time],
    ]) {
      const { result } = merge(merge(base, x!).result, y!);
      expect(result.start_at).toBe(time.start_at);
      expect(result.attrs.amount).toBe(2);
    }
  });
  it("takes the newer value of the same field, in either order", () => {
    const older = edit({ place: "school" }, { place: at(20) });
    const newer = edit({ place: "other" }, { place: at(21) });
    expect(merge(merge(base, older).result, newer).result.place).toBe("other");
    expect(merge(merge(base, newer).result, older).result.place).toBe("other");
  });
  it("lets the later of a delete and an edit win", () => {
    const removed = edit({ deleted_at: "2026-01-01T11:00:00.000Z" }, { deleted_at: at(40) });
    expect(merge(amount, removed).result.deleted_at).toBe(removed.deleted_at);
    const restored = edit({ deleted_at: null }, { deleted_at: at(50) });
    expect(merge(removed, restored).result.deleted_at).toBeNull();
  });
  it("changes nothing when applied twice", () => {
    const once = merge(base, amount);
    expect(once.won).toEqual(["attrs.amount"]);
    expect(merge(once.result, amount)).toMatchObject({ won: [], ticked: false });
  });
  it("ignores unknown fields and values without a newer clock", () => {
    const sneaky = { ...base, place: "school", field_clock: { logged_by: at(99) } };
    expect(merge(base, sneaky).result).toEqual(base);
  });
});

describe("clocks", () => {
  it("order by time, then counter, then device", () => {
    expect(compareHlc(at(2), at(1))).toBeGreaterThan(0);
    expect(compareHlc("5-1-a", "5-0-z")).toBeGreaterThan(0);
    expect(compareHlc(at(1, "b"), at(1, "a"))).toBeGreaterThan(0);
    expect(compareHlc(undefined, at(1))).toBeLessThan(0);
  });
  it("are pulled back from the far future", () => {
    expect(clampHlc(at(10 ** 13), 1000)).toBe(at(1000));
    expect(clampHlc(at(1000 + 60_000), 1000)).toBe(at(61_000));
    expect(clampHlc("nonsense", 1000)).toBeNull();
  });
});
