// The family's own activities (docs/spec/05, "Own activities"). There is no table for them: the
// list is worked out from the entries, so it works offline and travels with entry sync.
import type { Entry } from "./entries.ts";

export const ACTIVITY_NAME_MAX = 40;

export interface CustomActivity {
  /** Always activityKey(label), so one name typed twice is one activity. */
  key: string;
  label: string;
}

/** What an activity entry's attrs say it was. `custom` is set only when type is 'custom'. */
export interface ActivityChoice {
  type: string;
  custom: CustomActivity | null;
}

export interface BuiltInName {
  type: string;
  label: string;
}

/** A typed name as it will be shown. Empty if there is nothing to it. */
export const activityLabel = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/g, " ").slice(0, ACTIVITY_NAME_MAX).trim();

/** What two spellings of one name have in common: no accents, case, soft hyphens or extra spaces. */
export const activityKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\p{M}­]/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("el");

/** The entry's own activity, if it has one. The key is recomputed, never trusted. */
export function customOf(attrs: Record<string, unknown>): CustomActivity | null {
  if (attrs.type !== "custom") return null;
  const label = (attrs.custom as Partial<CustomActivity> | null | undefined)?.label;
  return label ? { key: activityKey(label), label } : null;
}

/** Most used first; the label is the most recently written one. */
export function ownActivities(entries: Entry[]): CustomActivity[] {
  const found = new Map<string, { label: string; count: number; at: string }>();
  for (const e of entries) {
    if (e.tracker_key !== "activity" || e.deleted_at) continue;
    const custom = customOf(e.attrs);
    if (!custom) continue;
    const seen = found.get(custom.key);
    const newer = !seen || e.updated_at >= seen.at;
    found.set(custom.key, {
      label: newer ? custom.label : seen.label,
      at: newer ? e.updated_at : seen.at,
      count: (seen?.count ?? 0) + 1,
    });
  }
  return [...found]
    .sort(([, a], [, b]) => b.count - a.count || a.label.localeCompare(b.label, "el"))
    .map(([key, v]) => ({ key, label: v.label }));
}

/** What typing `name` means: a built-in, one of the family's own, or a new one. */
export function resolveActivity(
  name: string,
  own: CustomActivity[],
  builtIns: BuiltInName[],
): ActivityChoice | null {
  const label = activityLabel(name);
  const key = activityKey(label);
  if (!key) return null;
  const builtIn = builtIns.find((b) => activityKey(b.label) === key);
  if (builtIn) return { type: builtIn.type, custom: null };
  return { type: "custom", custom: own.find((o) => o.key === key) ?? { key, label } };
}

export type RenamePlan =
  | { kind: "none" }
  /** The new name is a built-in activity: refused. */
  | { kind: "builtin" }
  /** `merge` means `custom` is another own activity that already exists. */
  | { kind: "rename" | "merge"; ids: string[]; custom: CustomActivity };

/**
 * Which entries a rename rewrites, and to what. Deleted entries are rewritten too, so that
 * undoing a delete does not bring the old name back.
 */
export function renamePlan(
  entries: Entry[],
  fromKey: string,
  newName: string,
  builtIns: BuiltInName[],
): RenamePlan {
  const label = activityLabel(newName);
  const key = activityKey(label);
  if (!key) return { kind: "none" };
  if (builtIns.some((b) => activityKey(b.label) === key)) return { kind: "builtin" };

  const matching = entries.filter(
    (e) => e.tracker_key === "activity" && customOf(e.attrs)?.key === fromKey,
  );
  if (matching.every((e) => customOf(e.attrs)!.label === label)) return { kind: "none" };
  const ids = matching.map((e) => e.id);
  const other = key !== fromKey && ownActivities(entries).find((o) => o.key === key);
  return other
    ? { kind: "merge", ids, custom: other }
    : { kind: "rename", ids, custom: { key, label } };
}
