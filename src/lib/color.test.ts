import { describe, expect, it } from "vitest";
import { initialColor } from "./color";

describe("initialColor", () => {
  it("picks the ink that reads on each avatar colour", () => {
    for (const dark of ["#2747b8", "#6a5ae0"]) expect(initialColor(dark)).toBe("#fff");
    for (const light of ["#ffc531", "#ff7a45", "#2fa84f", "#2e96f0"]) {
      expect(initialColor(light)).toBe("var(--night)");
    }
  });
});
