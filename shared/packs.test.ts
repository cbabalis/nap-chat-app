import { describe, expect, it } from "vitest";
import { attrsSchemaFor, customInputSchema } from "./custom.ts";
import { PACK_TRACKERS, PACKS } from "./packs.ts";
import { canReadEntry, type Member } from "./policy.ts";
import { sessionInputSchema } from "./sessions.ts";
import { defaultSpecialistGrant } from "./specialist.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("pack definitions", () => {
  const all = PACKS.flatMap((p) => PACK_TRACKERS[p].map((t) => ({ pack: p, ...t })));

  it("every tracker is a valid custom tracker, and fits its limits", () => {
    expect(all.length).toBe(10);
    for (const t of all) {
      const parsed = customInputSchema.safeParse({
        label: t.label,
        color: t.color,
        icon: t.icon,
        fields: t.fields,
      });
      expect(
        parsed.success,
        `${t.pack}/${t.packKey}: ${JSON.stringify(parsed.error?.issues)}`,
      ).toBe(true);
      expect(t.packKey).toMatch(/^[a-z]{3,12}$/);
    }
  });

  it("keys are unique within a pack, and the entries' attrs check against the fields", () => {
    for (const p of PACKS) {
      expect(new Set(PACK_TRACKERS[p].map((t) => t.packKey)).size).toBe(PACK_TRACKERS[p].length);
    }
    const abc = all.find((t) => t.packKey === "abc")!;
    const schema = attrsSchemaFor(abc);
    expect(schema.safeParse({ f_what: "o_cry", f_intens: 3 }).success).toBe(true);
    expect(schema.safeParse({ f_what: "o_nothing" }).success).toBe(false);
    expect(schema.safeParse({ f_other: 1 }).success).toBe(false);
  });
});

describe("who reads a pack's entries", () => {
  const packs = new Map([["x_abcdefgh", "speech"]]);
  const entry = (date: string) => ({ childId: id(1), date, trackerKey: "x_abcdefgh" });
  const base = { childIds: null, grant: null, packs };
  const today = "2026-12-15";
  const spec = (pack: "speech" | "ot"): Member => ({
    ...base,
    role: "specialist",
    grant: {
      ...defaultSpecialistGrant(pack, today),
      title: "x",
      packs: [pack],
      history_days: 30,
    },
  });

  it("parents all; a grandparent and a teacher never", () => {
    expect(canReadEntry({ ...base, role: "owner" }, entry(today), today)).toBe(true);
    expect(canReadEntry({ ...base, role: "parent" }, entry("2020-01-01"), today)).toBe(true);
    expect(canReadEntry({ ...base, role: "grandparent" }, entry(today), today)).toBe(false);
    expect(
      canReadEntry(
        { ...base, role: "teacher", grant: { trackers: ["x_abcdefgh"] } },
        entry(today),
        today,
      ),
    ).toBe(false);
  });

  it("a specialist only with that pack, inside the history window", () => {
    expect(canReadEntry(spec("speech"), entry(today), today)).toBe(true);
    expect(canReadEntry(spec("speech"), entry("2026-10-01"), today)).toBe(false);
    expect(canReadEntry(spec("ot"), entry(today), today)).toBe(false);
  });
});

describe("session notes", () => {
  const ok = {
    childId: id(1),
    sessionOn: "2026-12-10",
    attended: true,
    workedOn: [id(2)],
    progress: { [id(2)]: { line: "Καλά", help: 2 } },
    forHome: null,
    nextSessionOn: "2026-12-17",
  };
  it("accepts a note and refuses what does not add up", () => {
    expect(sessionInputSchema.safeParse(ok).success).toBe(true);
    expect(
      sessionInputSchema.safeParse({ ...ok, progress: { [id(3)]: { line: "x" } } }).success,
    ).toBe(false);
    expect(sessionInputSchema.safeParse({ ...ok, workedOn: [id(2), id(2)] }).success).toBe(false);
    expect(sessionInputSchema.safeParse({ ...ok, nextSessionOn: "2026-12-09" }).success).toBe(
      false,
    );
    expect(sessionInputSchema.safeParse({ ...ok, forHome: "x".repeat(1001) }).success).toBe(false);
    expect(sessionInputSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});
