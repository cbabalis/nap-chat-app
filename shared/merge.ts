// Per-field last-writer-wins merge of entries (docs/spec/06), shared by server and browser.
import { compareHlc } from "./hlc.ts";

/** field name (or `attrs.<key>`) → hybrid logical clock string (see hlc.ts). */
export type FieldClock = Record<string, string>;

export const PLAIN_FIELDS = [
  "start_at",
  "end_at",
  "slot_key",
  "place",
  "note",
  "photo_id",
  "deleted_at",
] as const;
type PlainField = (typeof PLAIN_FIELDS)[number];

export type Mergeable = Record<PlainField, string | null> & {
  attrs: Record<string, unknown>;
  field_clock: FieldClock;
};

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k]));
}

/**
 * `base` with every field of `other` that has a strictly newer clock. `won` lists the fields whose
 * value changed by it; `ticked` says whether any clock moved, changed value or not.
 */
export function merge<T extends Mergeable>(
  base: T,
  other: Mergeable,
): { result: T; won: string[]; ticked: boolean } {
  const result = { ...base, attrs: { ...base.attrs }, field_clock: { ...base.field_clock } };
  const won: string[] = [];
  let ticked = false;
  for (const [field, clock] of Object.entries(other.field_clock)) {
    if (compareHlc(clock, base.field_clock[field]) <= 0) continue;
    if (field.startsWith("attrs.")) {
      const key = field.slice("attrs.".length);
      // never a name inherited by every object, such as "constructor"
      if (!Object.hasOwn(other.attrs, key)) continue;
      const value = other.attrs[key];
      if (value === undefined) continue;
      if (!same(base.attrs[key], value)) won.push(field);
      result.attrs[key] = value;
    } else if ((PLAIN_FIELDS as readonly string[]).includes(field)) {
      const key = field as PlainField;
      if (!same(base[key], other[key])) won.push(field);
      (result as Mergeable)[key] = other[key];
    } else continue;
    result.field_clock[field] = clock;
    ticked = true;
  }
  return { result, won, ticked };
}
