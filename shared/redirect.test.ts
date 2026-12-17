import { describe, expect, it } from "vitest";
import { safeRedirect } from "./redirect.ts";

describe("safeRedirect (SEC-08)", () => {
  it("keeps same-origin paths", () => {
    for (const p of ["/", "/family", "/day/2026-12-12?x=1#y"]) expect(safeRedirect(p)).toBe(p);
  });
  it("sends everything else home", () => {
    for (const p of [
      null,
      "",
      "family",
      "//evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
    ]) {
      expect(safeRedirect(p)).toBe("/");
    }
  });
});
