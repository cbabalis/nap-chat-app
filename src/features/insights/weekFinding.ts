// The one line under the week grid (docs/spec/07): the first default question that shows a clear
// difference over the eight weeks up to that week. Nothing when none does. The printable summary
// lists the findings of its own period the same way.
import type { Entry } from "../../../shared/entries.ts";
import { DEFAULT_QUESTIONS } from "../../../shared/insights.ts";
import { addDays } from "../../../shared/time.ts";
import { finding, runQuery } from "./engine";
import { findingText, type LabelContext } from "./format";

const WEEKS = ["sleepByWeekday", "screenBedtime", "sleepMood", "lunchPlace"];

export type FindingContext = LabelContext & {
  entries: Entry[];
  tags: { day: string; tags: string[] }[];
  timezone: string;
  now: number;
  enabled: ReadonlySet<string>;
};

/** The clear differences that the default questions find between two days, at most `max`. */
export function findings(
  c: FindingContext,
  period: { from: string; to: string },
  keys = DEFAULT_QUESTIONS.map((d) => d.key),
  max = keys.length,
): string[] {
  const found: string[] = [];
  for (const key of keys) {
    if (found.length >= max) break;
    const question = DEFAULT_QUESTIONS.find((d) => d.key === key)!;
    if (!question.needs.every((k) => c.enabled.has(k))) continue;
    const query = { ...question.query, period };
    const result = runQuery({
      query,
      entries: c.entries,
      dayTags: c.tags,
      timezone: c.timezone,
      now: c.now,
    });
    const f = finding(result);
    if (f?.kind === "diff") found.push(findingText(f, result, query.groupBy!, c));
  }
  return found;
}

/** `until`: the last day of the week shown, or today. */
export const weekFinding = (c: FindingContext & { until: string }): string | null =>
  findings(c, { from: addDays(c.until, -55), to: c.until }, WEEKS, 1)[0] ?? null;
