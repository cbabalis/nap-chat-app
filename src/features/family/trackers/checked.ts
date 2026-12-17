// What the editor may send (M14): named fields, and choice fields with at least two named choices.
import type { CustomField, CustomInput } from "../../../../shared/custom.ts";

export type Draft = CustomInput;

/** What can be saved, or the first thing wrong. */
export function checked(
  draft: Draft,
  /** The choices that exist on the server. */
  kept: ReadonlySet<string> = new Set(),
): { input: Draft } | { problem: "needName" | "needTwo" } {
  const label = draft.label.trim();
  if (!label) return { problem: "needName" };
  const fields: CustomField[] = [];
  for (const f of draft.fields) {
    const name = f.label.trim();
    if (!name) return { problem: "needName" };
    if (!f.options) {
      fields.push({ ...f, label: name });
      continue;
    }
    // a choice without a name is dropped, unless it was used before (then it needs one)
    const options = f.options.map((o) => ({ ...o, label: o.label.trim() }));
    if (options.some((o) => !o.label && kept.has(o.key))) return { problem: "needName" };
    const named = options.filter((o) => o.label);
    if (named.length < 2) return { problem: "needTwo" };
    fields.push({ ...f, label: name, options: named });
  }
  return { input: { ...draft, label, fields } };
}
