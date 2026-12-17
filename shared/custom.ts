// A family's own trackers (M14, docs/decisions.md). Instant trackers with typed fields, stored in
// `custom_trackers` and used like the built-in ones: a tile, a details sheet, entries that sync.
// Shared so the server can check an entry's attrs against the definition and the device can draw it.
import { z } from "zod";
import type { FieldDef, TrackerDef } from "./trackers.ts";

/** `x_` and letters only, because entry and field-clock keys allow nothing else (migration 0001). */
export const CUSTOM_KEY = /^x_[a-z]{4,12}$/;
export const isCustomKey = (key: string) => CUSTOM_KEY.test(key);

export const CUSTOM_LIMITS = {
  /** Active ones per family. */
  trackers: 10,
  fields: 8,
  options: 12,
  label: 30,
  option: 30,
  text: 120,
  numberMax: 100,
} as const;

/** The colours and icons a family picks from: the app's own, so nothing is out of place. */
export const CUSTOM_COLORS = [
  "activity",
  "meal",
  "snack",
  "mood",
  "toilet",
  "water",
  "teeth",
  "sleep",
  "health",
  "wake",
] as const;
export const CUSTOM_ICONS = [
  "ball",
  "smile",
  "heart",
  "drop",
  "cup",
  "apple",
  "cookie",
  "tooth",
  "people",
  "sun",
  "moon",
  "nap",
  "glass",
  "school",
] as const;

export const CUSTOM_FIELD_TYPES = ["enum", "multi", "scale5", "number", "yesno", "text"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

const letters = (prefix: string) => new RegExp(`^${prefix}_[a-z]{3,10}$`);
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .transform((s) => s.replace(/\s+/g, " "));

const optionSchema = z.strictObject({
  key: z.string().regex(letters("o")),
  label: text(CUSTOM_LIMITS.option),
  /** Put away: not offered any more, but entries that have it still say what it was. */
  hidden: z.boolean().optional(),
});

const fieldSchema = z
  .strictObject({
    key: z.string().regex(letters("f")),
    type: z.enum(CUSTOM_FIELD_TYPES),
    label: text(CUSTOM_LIMITS.label),
    options: z.array(optionSchema).max(CUSTOM_LIMITS.options).optional(),
    /** For a number: how high the stepper goes. */
    max: z.int().min(1).max(CUSTOM_LIMITS.numberMax).optional(),
    hidden: z.boolean().optional(),
  })
  .superRefine((f, ctx) => {
    const listed = f.type === "enum" || f.type === "multi";
    if (listed !== (f.options !== undefined)) ctx.addIssue({ code: "custom", path: ["options"] });
    if (listed && f.options && f.options.length < 2)
      ctx.addIssue({ code: "custom", path: ["options"] });
    if (f.type !== "number" && f.max !== undefined) ctx.addIssue({ code: "custom", path: ["max"] });
    if (f.options && new Set(f.options.map((o) => o.key)).size !== f.options.length) {
      ctx.addIssue({ code: "custom", path: ["options"] });
    }
  });

/** What a person writes: the tracker without its key and state, which the server gives it. */
export const customInputSchema = z
  .strictObject({
    label: text(CUSTOM_LIMITS.label),
    color: z.enum(CUSTOM_COLORS),
    icon: z.enum(CUSTOM_ICONS),
    fields: z.array(fieldSchema).max(CUSTOM_LIMITS.fields),
  })
  .refine((d) => new Set(d.fields.map((f) => f.key)).size === d.fields.length);
export type CustomInput = z.output<typeof customInputSchema>;
export type CustomField = z.output<typeof fieldSchema>;

export const customUpdateSchema = customInputSchema.safeExtend({
  archived: z.boolean().optional(),
});
export type CustomUpdate = z.output<typeof customUpdateSchema>;

export interface CustomTracker extends CustomInput {
  id: string;
  key: string;
  archived: boolean;
  /** Set for a tracker an observation pack brought (M17): which pack, and which of its trackers. */
  pack?: string | null;
  packKey?: string | null;
}

const randomLetters = (n: number) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );
export const newTrackerKey = () => `x_${randomLetters(8)}`;
export const newFieldKey = () => `f_${randomLetters(6)}`;
export const newOptionKey = () => `o_${randomLetters(6)}`;

/**
 * An edit may add fields and options, rename, put away and bring back; it may not remove one or
 * change a field's type, because entries already saved have values for them.
 */
export function editKeepsEntries(before: CustomInput, after: CustomInput): boolean {
  return before.fields.every((old) => {
    const next = after.fields.find((f) => f.key === old.key);
    if (!next || next.type !== old.type) return false;
    return (old.options ?? []).every((o) => next.options?.some((x) => x.key === o.key));
  });
}

/** Strict, like the built-in ones: only this tracker's fields, only values its fields allow. */
export function attrsSchemaFor(def: Pick<CustomInput, "fields">) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of def.fields) {
    const keys = (f.options ?? []).map((o) => o.key);
    const one =
      f.type === "enum"
        ? z.enum(keys as [string, ...string[]])
        : f.type === "multi"
          ? z.array(z.enum(keys as [string, ...string[]])).max(CUSTOM_LIMITS.options)
          : f.type === "scale5"
            ? z.int().min(0).max(4)
            : f.type === "number"
              ? z
                  .int()
                  .min(0)
                  .max(f.max ?? 20)
              : f.type === "yesno"
                ? z.boolean()
                : z.string().max(CUSTOM_LIMITS.text);
    shape[f.key] = one.nullable().optional();
  }
  return z.strictObject(shape);
}

/** The definition in the shape the tiles, the details sheet and the day list already use. */
export function trackerDefOf(def: CustomTracker): TrackerDef {
  const fields = def.fields.map((f): FieldDef => ({
    key: f.key,
    type: f.type,
    labelKey: "",
    label: f.label,
    // put away: not asked any more, but still named in entries and files
    ...(f.hidden ? { hidden: true } : {}),
    ...(f.options
      ? {
          options: f.options.filter((o) => !o.hidden).map((o) => o.key),
          optionLabels: Object.fromEntries(f.options.map((o) => [o.key, o.label])),
        }
      : {}),
    ...(f.type === "scale5" ? { scaleKey: "fields.customScale" } : {}),
    ...(f.type === "number" ? { max: f.max ?? 20 } : {}),
    ...(f.type === "text" ? { maxLength: CUSTOM_LIMITS.text } : {}),
  }));
  return {
    key: def.key,
    kind: "instant",
    color: `var(--t-${def.color})`,
    icon: def.icon,
    labelKey: "",
    label: def.label,
    ...(def.archived ? { archived: true } : {}),
    fields,
    lead: fields.find((f) => !f.hidden)?.key,
    defaults: {},
  };
}

/** What an entry says, in a line: the values of the fields it has. */
export function describeAttrs(
  def: Pick<TrackerDef, "fields">,
  attrs: Record<string, unknown>,
  words: { scale: (n: number) => string; yes: string; no: string },
): string {
  const parts: string[] = [];
  for (const f of def.fields) {
    const v = attrs[f.key];
    if (v === undefined || v === null || v === "") continue;
    const named = (o: unknown) => f.optionLabels?.[String(o)] ?? "";
    switch (f.type) {
      case "enum":
        parts.push(named(v));
        break;
      case "multi":
        if (Array.isArray(v)) parts.push(v.map(named).filter(Boolean).join(", "));
        break;
      case "scale5":
        if (typeof v === "number") parts.push(`${f.label}: ${words.scale(v)}`);
        break;
      case "number":
        parts.push(`${f.label}: ${String(v)}`);
        break;
      case "yesno":
        parts.push(v === true ? String(f.label) : `${f.label}: ${words.no}`);
        break;
      default:
        parts.push(String(v));
    }
  }
  return parts.filter(Boolean).join(" · ");
}

// What this device knows about, by key. Keys are random and never reused, so one map serves every
// family on the device; the screens fill it as the family's trackers arrive (src/lib/queries.ts).
const known = new Map<string, TrackerDef>();
export const rememberCustom = (defs: CustomTracker[]) => {
  for (const d of defs) known.set(d.key, trackerDefOf(d));
};
export const customDef = (key: string): TrackerDef | undefined => known.get(key);
