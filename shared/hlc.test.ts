import { describe, expect, it } from "vitest";
import { formatHlc, parseHlc } from "./hlc.ts";

describe("hlc format", () => {
  it("round-trips", () => {
    const h = { ms: 1_797_000_000_000, counter: 3, device: "d1" };
    expect(parseHlc(formatHlc(h))).toEqual(h);
  });
  it("rejects garbage", () => {
    expect(parseHlc("nope")).toBeNull();
    expect(parseHlc("1-2-")).toBeNull();
  });
});
