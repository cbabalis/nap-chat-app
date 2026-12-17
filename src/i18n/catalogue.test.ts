import { describe, expect, it } from "vitest";
import el from "./el.json";
import en from "./en.json";

type Catalogue = { [key: string]: Catalogue | string };

function flattenKeys(catalogue: Catalogue, prefix = ""): string[] {
  return Object.entries(catalogue).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : flattenKeys(value, path);
  });
}

describe("i18n catalogues", () => {
  it("has the same keys in el.json and en.json", () => {
    const elKeys = flattenKeys(el).sort();
    const enKeys = flattenKeys(en).sort();
    expect(enKeys).toEqual(elKeys);
  });
});
