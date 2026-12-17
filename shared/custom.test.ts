import { describe, expect, it } from "vitest";
import {
  attrsSchemaFor,
  customDef,
  customInputSchema,
  describeAttrs,
  editKeepsEntries,
  isCustomKey,
  newFieldKey,
  newOptionKey,
  newTrackerKey,
  rememberCustom,
  trackerDefOf,
  type CustomInput,
  type CustomTracker,
} from "./custom.ts";
import { trackerName, trackerOf } from "./trackers.ts";

const opt = (label: string) => ({ key: newOptionKey(), label });
function input(): CustomInput {
  return {
    label: "Λέξεις",
    color: "mood",
    icon: "smile",
    fields: [
      { key: "f_where", type: "enum", label: "Πού", options: [opt("Σπίτι"), opt("Βόλτα")] },
      { key: "f_count", type: "number", label: "Πόσες", max: 10 },
      { key: "f_alone", type: "yesno", label: "Μόνος του" },
      { key: "f_how", type: "scale5", label: "Πώς" },
      { key: "f_word", type: "text", label: "Η λέξη" },
      { key: "f_many", type: "multi", label: "Με", options: [opt("Μαμά"), opt("Μπαμπάς")] },
    ],
  };
}
const tracker = (i = input()): CustomTracker => ({
  ...i,
  id: "00000000-0000-4000-8000-000000000000",
  key: newTrackerKey(),
  archived: false,
});

describe("keys", () => {
  it("are made of letters, so entries and their field clocks accept them", () => {
    for (let n = 0; n < 50; n++) {
      expect(newTrackerKey()).toMatch(/^x_[a-z]{8}$/);
      expect(isCustomKey(newTrackerKey())).toBe(true);
      expect(newFieldKey()).toMatch(/^f_[a-z]{6}$/);
      expect(newOptionKey()).toMatch(/^o_[a-z]{6}$/);
    }
    expect(isCustomKey("meal")).toBe(false);
    expect(isCustomKey("x_ab")).toBe(false);
    expect(isCustomKey("x_abcd1234")).toBe(false);
    expect(isCustomKey("X_ABCDEFGH")).toBe(false);
  });
});

describe("the definition", () => {
  it("takes a tidy one, and trims and collapses the names", () => {
    const ok = customInputSchema.parse({ ...input(), label: "  Νέες   λέξεις " });
    expect(ok.label).toBe("Νέες λέξεις");
  });

  it("refuses an untidy one", () => {
    const bad = (change: object) => customInputSchema.safeParse({ ...input(), ...change }).success;
    expect(bad({})).toBe(true);
    expect(bad({ label: "   " })).toBe(false);
    expect(bad({ label: "x".repeat(31) })).toBe(false);
    expect(bad({ color: "#ff0000" })).toBe(false);
    expect(bad({ icon: "star" })).toBe(false);
    expect(
      bad({
        fields: Array.from({ length: 9 }, () => ({ ...input().fields[4]!, key: newFieldKey() })),
      }),
    ).toBe(false);
    // a choice field needs a list of two or more, other fields none
    const [pick, count] = input().fields;
    expect(bad({ fields: [{ ...pick!, options: [opt("a")] }] })).toBe(false);
    expect(bad({ fields: [{ ...pick!, options: undefined }] })).toBe(false);
    expect(bad({ fields: [{ ...count!, options: [opt("a"), opt("b")] }] })).toBe(false);
    expect(
      bad({
        fields: [
          {
            ...pick!,
            options: [opt("a"), { key: "o_dup", label: "b" }, { key: "o_dup", label: "c" }],
          },
        ],
      }),
    ).toBe(false);
    expect(bad({ fields: [{ ...count!, max: 101 }] })).toBe(false);
    expect(bad({ fields: [{ ...pick!, max: 5 }] })).toBe(false);
  });
});

describe("what an entry may hold", () => {
  const withKeys = () => {
    const i = input();
    return { i, schema: attrsSchemaFor(i) };
  };

  it("is each field's own kind of value, or nothing", () => {
    const { i, schema } = withKeys();
    const attrs = {
      f_where: i.fields[0]!.options![1]!.key,
      f_count: 0,
      f_alone: true,
      f_how: 4,
      f_word: "",
      f_many: [i.fields[5]!.options![0]!.key],
    };
    expect(schema.safeParse(attrs).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ f_where: null, f_count: null, f_word: null }).success).toBe(true);
  });

  it("is nothing else", () => {
    const { i, schema } = withKeys();
    const where = i.fields[0]!.options![0]!.key;
    for (const bad of [
      { f_where: "o_nothere" },
      { f_where: 1 },
      { f_count: 11 },
      { f_count: -1 },
      { f_count: 1.5 },
      { f_count: "3" },
      { f_alone: "yes" },
      { f_how: 5 },
      { f_word: "x".repeat(121) },
      { f_many: ["o_nothere"] },
      { f_many: "o_abc" },
      { f_unknown: 1 },
      { __proto__: { f_count: 1 }, f_other: 1 },
    ]) {
      expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(schema.safeParse({ f_where: where }).success).toBe(true);
  });

  it("still knows a field or choice that was put away", () => {
    const i = input();
    i.fields[0] = {
      ...i.fields[0]!,
      hidden: true,
      options: [{ ...i.fields[0]!.options![0]!, hidden: true }, i.fields[0]!.options![1]!],
    };
    expect(attrsSchemaFor(i).safeParse({ f_where: i.fields[0]!.options![0]!.key }).success).toBe(
      true,
    );
  });
});

describe("changing one", () => {
  it("may add, rename and put away; never remove or retype", () => {
    const before = input();
    const next = (change: (i: CustomInput) => void) => {
      const i = JSON.parse(JSON.stringify(before)) as CustomInput;
      change(i);
      return editKeepsEntries(before, i);
    };
    expect(next(() => {})).toBe(true);
    expect(next((i) => void (i.label = "Άλλο"))).toBe(true);
    expect(next((i) => void (i.fields[1]!.label = "Άλλο"))).toBe(true);
    expect(
      next((i) => void i.fields.push({ key: newFieldKey(), type: "text", label: "Νέο" })),
    ).toBe(true);
    expect(next((i) => void i.fields[0]!.options!.push(opt("Νέο")))).toBe(true);
    expect(next((i) => void (i.fields[0]!.hidden = true))).toBe(true);
    expect(next((i) => void (i.fields[0]!.options![0]!.hidden = true))).toBe(true);
    expect(next((i) => void i.fields.pop())).toBe(false);
    expect(next((i) => void (i.fields[1]!.type = "text"))).toBe(false);
    expect(next((i) => void i.fields[0]!.options!.pop())).toBe(false);
    // a changed key is a removed field and a new one
    expect(next((i) => void (i.fields[1]!.key = newFieldKey()))).toBe(false);
  });
});

describe("on the device", () => {
  it("is found by trackerOf once remembered, with its fields' words", () => {
    const t = tracker();
    expect(trackerOf(t.key)).toBeUndefined();
    rememberCustom([t]);
    const def = trackerOf(t.key)!;
    expect(customDef(t.key)).toBe(def);
    expect(def.kind).toBe("instant");
    expect(def.color).toBe("var(--t-mood)");
    expect(def.lead).toBe("f_where");
    expect(trackerName((k) => `[${k}]`, def)).toBe("Λέξεις");
    expect(trackerName((k) => `[${k}]`, undefined)).toBe("[trackers.unknown]");
    expect(def.fields.find((f) => f.key === "f_how")!.scaleKey).toBe("fields.customScale");
    expect(def.fields.find((f) => f.key === "f_count")!.max).toBe(10);
    expect(def.fields.find((f) => f.key === "f_word")!.maxLength).toBe(120);
  });

  it("offers what is in use, and still names what was put away", () => {
    const i = input();
    i.fields[0] = {
      ...i.fields[0]!,
      options: [{ ...i.fields[0]!.options![0]!, hidden: true }, i.fields[0]!.options![1]!],
    };
    i.fields[2] = { ...i.fields[2]!, hidden: true };
    const def = trackerDefOf({ ...tracker(i), archived: true });
    expect(def.archived).toBe(true);
    const pick = def.fields[0]!;
    expect(pick.options).toEqual([i.fields[0]!.options![1]!.key]);
    expect(Object.values(pick.optionLabels!)).toEqual(["Σπίτι", "Βόλτα"]);
    expect(def.fields[2]!.hidden).toBe(true);
    expect(def.lead).toBe("f_where");
  });

  it("says what an entry holds, in a line", () => {
    const i = input();
    const def = trackerDefOf(tracker(i));
    const words = { scale: (n: number) => `s${n}`, yes: "Ναι", no: "Όχι" };
    const line = describeAttrs(
      def,
      {
        f_where: i.fields[0]!.options![1]!.key,
        f_count: 3,
        f_alone: false,
        f_how: 2,
        f_word: "νερό",
        f_many: [i.fields[5]!.options![0]!.key, i.fields[5]!.options![1]!.key],
      },
      words,
    );
    expect(line).toBe("Βόλτα · Πόσες: 3 · Μόνος του: Όχι · Πώς: s2 · νερό · Μαμά, Μπαμπάς");
    expect(describeAttrs(def, { f_alone: true }, words)).toBe("Μόνος του");
    expect(describeAttrs(def, {}, words)).toBe("");
    expect(describeAttrs(def, { f_where: "o_gone", f_word: "" }, words)).toBe("");
  });
});
