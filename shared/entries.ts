// An entry as the device stores it: the server's columns (docs/spec/03) plus sync_state.
import type { DayTags } from "./dayTags.ts";
import type { FieldClock } from "./merge.ts";

export interface Food {
  /** Lower-cased, trimmed: what matching and grouping use. */
  key: string;
  label: string;
}

export interface Entry {
  id: string;
  family_id: string;
  child_id: string;
  tracker_key: string;
  slot_key: string | null;
  /** UTC ISO strings, so they sort as text. */
  start_at: string;
  end_at: string | null;
  attrs: Record<string, unknown>;
  place: string | null;
  note: string | null;
  photo_id: string | null;
  logged_by: string;
  source: "app";
  field_clock: FieldClock;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sync_state: "pending" | "synced" | "rejected";
}

export const foodKey = (label: string) => label.trim().replace(/\s+/g, " ").toLocaleLowerCase("el");

/** An entry as the server sends it. */
export type ServerEntry = Omit<Entry, "sync_state">;

/** What a device may send: never family_id, logged_by, created_at or source (SEC-03). */
export type PushEntry = Pick<
  Entry,
  | "id"
  | "child_id"
  | "tracker_key"
  | "slot_key"
  | "start_at"
  | "end_at"
  | "attrs"
  | "place"
  | "note"
  | "deleted_at"
  | "photo_id"
  | "field_clock"
>;

export interface Rejected {
  id: string;
  reason: "invalid" | "forbidden" | "future";
  /** What the server has, if the sender may see it: the device goes back to this. */
  current?: ServerEntry;
}
export interface PushResult {
  applied: ServerEntry[];
  rejected: Rejected[];
}
export interface PullResult {
  entries: ServerEntry[];
  /** The child-days whose tags changed. */
  day_tags: DayTags[];
  cursor: string;
  /** The device keeps nothing that started before this. */
  from: string;
}
