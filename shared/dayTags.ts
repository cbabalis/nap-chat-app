// Day tags (docs/spec/03, 05): marks on a whole child-day, such as "sick", so insights can leave
// those days out. One row per child and day; each change says one tag on or off, so two people
// tagging the same day at once never undo each other.
import { z } from "zod";

export const DAY_TAGS = ["sick", "holiday", "travel"] as const;
export type DayTag = (typeof DAY_TAGS)[number];

/** A child-day's tags, as the server sends them. */
export interface DayTags {
  child_id: string;
  family_id: string;
  /** The child-day's date, "YYYY-MM-DD". */
  day: string;
  tags: DayTag[];
  updated_at: string;
}

/** One change, as the device queues it and sends it. */
export interface DayTagChange {
  child_id: string;
  day: string;
  tag: DayTag;
  on: boolean;
}

export const dayTagChangeSchema = z.strictObject({
  child_id: z.uuid().toLowerCase(),
  day: z.iso.date(),
  tag: z.enum(DAY_TAGS),
  on: z.boolean(),
});

/** `tags` with one tag turned on or off, always in the order of DAY_TAGS. */
export function withTag(tags: readonly string[], tag: DayTag, on: boolean): DayTag[] {
  const next = new Set(
    tags.filter((x): x is DayTag => (DAY_TAGS as readonly string[]).includes(x)),
  );
  if (on) next.add(tag);
  else next.delete(tag);
  return DAY_TAGS.filter((x) => next.has(x));
}
