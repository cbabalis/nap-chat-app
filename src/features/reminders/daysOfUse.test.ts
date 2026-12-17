import { describe, expect, it } from "vitest";
import { readyToAsk, withDay } from "./daysOfUse";

describe("days of use", () => {
  it("counts each day once", () => {
    let days = withDay(null, "2026-12-01");
    days = withDay(days, "2026-12-01");
    expect(days).toEqual(["2026-12-01"]);
    expect(readyToAsk(days)).toBe(false);
  });

  it("is ready on the third day, and stops counting there", () => {
    let days: string[] = [];
    for (const d of ["2026-12-01", "2026-12-03", "2026-12-07", "2026-12-08"]) {
      days = withDay(days, d);
    }
    expect(days).toEqual(["2026-12-01", "2026-12-03", "2026-12-07"]);
    expect(readyToAsk(days)).toBe(true);
  });

  it("ignores whatever else is stored", () => {
    expect(withDay({ x: 1 }, "2026-12-01")).toEqual(["2026-12-01"]);
    expect(withDay(["2026-12-01", 4], "2026-12-02")).toEqual(["2026-12-01", "2026-12-02"]);
  });
});
