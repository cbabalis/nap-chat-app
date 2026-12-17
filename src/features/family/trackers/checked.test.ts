import { describe, expect, it } from "vitest";
import { newFieldKey, newOptionKey } from "../../../../shared/custom.ts";
import { checked, type Draft } from "./checked";

const draft = (over: Partial<Draft> = {}): Draft => ({
  label: " Λέξεις ",
  color: "mood",
  icon: "smile",
  fields: [],
  ...over,
});
const choice = (...labels: string[]) => ({
  key: newFieldKey(),
  type: "enum" as const,
  label: "Πού",
  options: labels.map((label) => ({ key: newOptionKey(), label })),
});

describe("what the editor sends", () => {
  it("needs a name, for the tracker and for each field", () => {
    expect(checked(draft({ label: "  " }))).toEqual({ problem: "needName" });
    const nameless = { key: newFieldKey(), type: "text" as const, label: " " };
    expect(checked(draft({ fields: [nameless] }))).toEqual({ problem: "needName" });
    const ok = checked(draft({ fields: [{ ...nameless, label: " Λέξη " }] }));
    expect(ok).toMatchObject({ input: { label: "Λέξεις", fields: [{ label: "Λέξη" }] } });
  });

  it("drops empty new choices, and needs two named ones", () => {
    const c = choice("Σπίτι", "", "Βόλτα", "  ");
    const ok = checked(draft({ fields: [c] }));
    expect("input" in ok && ok.input.fields[0]!.options!.map((o) => o.label)).toEqual([
      "Σπίτι",
      "Βόλτα",
    ]);
    expect(checked(draft({ fields: [choice("Σπίτι", "", " ")] }))).toEqual({
      problem: "needTwo",
    });
  });

  it("does not let a choice that was used lose its name", () => {
    const c = choice("Σπίτι", "Βόλτα", "Πάρκο");
    const used = new Set([c.options[2]!.key]);
    c.options[2]!.label = "";
    expect(checked(draft({ fields: [c] }), used)).toEqual({ problem: "needName" });
    expect(checked(draft({ fields: [c] }))).toMatchObject({ input: {} });
  });
});
