// A table to export: what the CSV file, the Excel sheets and the screen are made from.
import { hhmm } from "../../../shared/time.ts";

/** A cell: text, a number, a day, a moment in family time, or a time of day (minutes). */
export type Value =
  | string
  | number
  | null
  | { date: string }
  | { at: { date: string; minutes: number } }
  | { clock: number };

export interface Table {
  header: string[];
  rows: Value[][];
}

/** A cell as text, the way the CSV file and the screen write it. */
export function plain(value: Value | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if ("date" in value) return value.date;
  if ("at" in value) return `${value.at.date} ${hhmm(value.at.minutes)}`;
  return hhmm(value.clock);
}
