import { describe, expect, it } from "vitest";
import type { ServerEntry } from "../../../shared/entries.ts";
import i18n from "../../i18n";
import { cell, periodRange, toCsv, transliterate } from "./csv";

const entry = (over: Partial<ServerEntry>) =>
  ({
    child_id: "c",
    tracker_key: "meal",
    slot_key: "lunch",
    start_at: "2026-03-10T11:00:00.000Z",
    end_at: null,
    attrs: { amount: 2, foods: [{ key: "ρύζι", label: "Ρύζι" }] },
    place: "school",
    note: null,
    logged_by: "u",
    ...over,
  }) as ServerEntry;

describe("CSV export", () => {
  it("neutralises formulas and quotes what needs it (SEC-23)", () => {
    for (const bad of ["=1+1", "+1", "-1", "@x", "\tx"]) expect(cell(bad)).toBe(`'${bad}`);
    expect(cell('α, "β"')).toBe('"α, ""β"""');
    expect(cell(null)).toBe("");
    // Excel with another separator would split these into a cell that starts a formula
    expect(cell("a;=1+1")).toBe(`"a;'=1+1"`);
    expect(cell("a, =HYPERLINK(1)")).toBe(`"a, '=HYPERLINK(1)"`);
  });

  it("writes Greek words in family time, inside the chosen days only", () => {
    const csv = toCsv([entry({}), entry({ start_at: "2026-03-12T11:00:00.000Z" })], {
      t: i18n.getFixedT("el"),
      timezone: "Europe/Athens",
      childName: () => "Νίκος",
      memberName: () => "Μαρία",
      from: "2026-03-10",
      to: "2026-03-11",
    });
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Νίκος,2026-03-10,Τρίτη,,Γεύμα,Μεσημεριανό,2026-03-10 13:00");
    expect(lines[1]).toContain("Σχολείο,Μαρία,Μισό,Ρύζι");
  });

  it("uses the family's own names for meals and places", () => {
    const csv = toCsv([entry({ slot_key: "own_x", place: "Σπίτι μαμάς" })], {
      t: i18n.getFixedT("el"),
      timezone: "Europe/Athens",
      childName: () => "Νίκος",
      memberName: () => "Μαρία",
      mealName: () => "Δεύτερο πρωινό",
      from: "",
      to: "",
    });
    expect(csv).toContain("Γεύμα,Δεύτερο πρωινό,");
    expect(csv).toContain("Σπίτι μαμάς,Μαρία");
  });

  it("works out this week, this month and three months back", () => {
    expect(periodRange("week", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("month", "2026-12-12").from).toBe("2026-12-01");
    expect(periodRange("quarter", "2026-12-12").from).toBe("2026-09-13");
  });

  it("writes Greek names in Latin letters for file names", () => {
    expect(transliterate("Νίκος")).toBe("Nikos");
    expect(transliterate("Άννα Μαρία")).toBe("Anna-Maria");
    expect(transliterate("../Θοδωρής")).toBe("Thodoris");
    expect(transliterate("///")).toBe("child");
  });
});
