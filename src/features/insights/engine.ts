// The insights engine (docs/spec/10): filter → child-day → day features → explode → group →
// aggregate. Pure functions over one child's entries on the device; run in a Web Worker by
// useInsight, and directly by the week view and the tests.
import { childDayOf } from "../../../shared/childDay.ts";
import { sleepMinutes } from "../../../shared/day.ts";
import type { Entry, Food } from "../../../shared/entries.ts";
import {
  DAY_GROUPS,
  METRICS,
  SUBJECT_DEFS,
  type GroupKey,
  type InsightQuery,
  type MetricKey,
  type Unit,
} from "../../../shared/insights.ts";
import { addDays, local, weekday } from "../../../shared/time.ts";
import { isoWeekOf } from "../../../shared/week.ts";

export interface EngineInput {
  query: InsightQuery;
  /** One child's live entries (not deleted). */
  entries: Entry[];
  dayTags: { day: string; tags: string[] }[];
  timezone: string;
  now: number;
}

export interface Group {
  key: string;
  /** For values that come from the data itself: a food, an own activity. */
  label?: string;
  value: number;
  n: number;
}
export interface Summary {
  value: number | null;
  n: number;
}
export interface InsightResult {
  unit: Unit;
  /** What n counts. */
  nKind: "days" | "entries";
  groups: Group[];
  overall: Summary;
  previous?: Summary;
  from: string;
  to: string;
}

const DAY = 1440;
const MAX_GROUPS = 15;

/** Fixed orders, for the groups that have a natural one. */
const ORDER: Partial<Record<GroupKey, string[]>> = {
  weekday: ["1", "2", "3", "4", "5", "6", "7"],
  daytype: ["weekday", "weekend"],
  time_bucket: ["morning", "noon", "afternoon", "evening"],
  night_before: ["short", "mid", "long"],
  had_rest: ["yes", "no"],
  screen_day: ["none", "under1h", "over1h"],
  sweets_day: ["0", "1", "2plus"],
  mood_day: ["good", "ok", "hard"],
  amount: ["4", "3", "2", "1", "0"],
};
const CHRONOLOGICAL: ReadonlySet<GroupKey> = new Set(["week", "month"]);

/** Average of clock times, around midnight: 23:30 and 00:30 average to 00:00, not 12:00. */
export function clockMean(minutes: number[]): number {
  const a = minutes.map((m) => (m / DAY) * 2 * Math.PI);
  const x = a.reduce((s, v) => s + Math.cos(v), 0);
  const y = a.reduce((s, v) => s + Math.sin(v), 0);
  const mean = (Math.atan2(y, x) / (2 * Math.PI)) * DAY;
  return Math.round((mean + DAY) % DAY);
}

/** How far `m` is from `from` on the clock, between −12h and +12h. */
export const clockDelta = (m: number, from: number) => ((m - from + DAY * 1.5) % DAY) - DAY / 2;

const minutesOf = (e: Entry, timezone: string): number | null => {
  if (e.tracker_key === "sleep") return sleepMinutes(e, timezone);
  if (e.end_at)
    return Math.max(0, Math.round((Date.parse(e.end_at) - Date.parse(e.start_at)) / 60_000));
  return typeof e.attrs.duration_min === "number" ? e.attrs.duration_min : null;
};
const num = (v: unknown, fallback: number | null = null) => (typeof v === "number" ? v : fallback);

/** One entry's value for a metric; null leaves it out. */
function valueOf(metric: MetricKey, e: Entry, timezone: string): number | null {
  switch (metric) {
    case "duration":
    case "minutesPerDay":
      return minutesOf(e, timezone);
    case "bedtime":
    case "wakeTime":
      return local(Date.parse(e.start_at), timezone).minutes;
    case "wakings":
      return num(e.attrs.night_wakings, 0);
    case "amount":
      return num(e.attrs.amount, 3);
    case "ateWell":
      return num(e.attrs.amount, 3)! >= 3 ? 1 : 0;
    case "score":
      return num(e.attrs.score);
    case "goodMood": {
      const s = num(e.attrs.score);
      return s === null ? null : s >= 3 ? 1 : 0;
    }
    case "glassesPerDay":
      return num(e.attrs.glasses, 1);
    case "perDay":
    case "count":
      return 1;
  }
}

function aggregate(metric: MetricKey, values: number[]): number | null {
  if (!values.length) return null;
  if (metric === "count") return values.length;
  if (METRICS[metric].unit === "clock") return clockMean(values);
  return values.reduce((a, b) => a + b, 0) / values.length;
}

interface DayInfo {
  entries: Entry[];
  tags: string[];
}

export function runQuery(input: EngineInput): InsightResult {
  const { query, timezone } = input;
  const wakes = input.entries
    .filter((e) => e.tracker_key === "wake")
    .map((e) => Date.parse(e.start_at));
  const dayOf = (ms: number) =>
    query.dayMode === "child" ? childDayOf(ms, wakes, timezone) : local(ms, timezone).date;

  // Every entry onto its day, once.
  const days = new Map<string, DayInfo>();
  const info = (d: string) => {
    let x = days.get(d);
    if (!x) days.set(d, (x = { entries: [], tags: [] }));
    return x;
  };
  for (const e of input.entries) info(dayOf(Date.parse(e.start_at))).entries.push(e);
  for (const t of input.dayTags) info(t.day).tags = t.tags;

  const today = dayOf(input.now);
  const { from, to } = range(query, today);
  const metric = METRICS[query.metric];
  const result = (f: string, t: string, grouped: boolean) =>
    compute(input, days, f, t, grouped ? query.groupBy : null);
  const current = result(from, to, true);
  const out: InsightResult = {
    unit: metric.unit,
    nKind: metric.perDay ? "days" : "entries",
    groups: current.groups,
    overall: current.overall,
    from,
    to,
  };
  if (query.compare) {
    const length = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    out.previous = result(addDays(from, -length), addDays(from, -1), false).overall;
  }
  return out;
}

export function range(query: InsightQuery, today: string): { from: string; to: string } {
  const p = query.period;
  if ("last" in p) return { from: addDays(today, 1 - p.last), to: today };
  if ("month" in p) return { from: `${today.slice(0, 8)}01`, to: today };
  return p.from <= p.to ? p : { from: p.to, to: p.from };
}

function compute(
  input: EngineInput,
  days: Map<string, DayInfo>,
  from: string,
  to: string,
  groupBy: GroupKey | null,
): { groups: Group[]; overall: Summary } {
  const { query, timezone } = input;
  const subject = SUBJECT_DEFS[query.subject];
  const skip = new Set<string>(query.skipTags);
  const inRange = [...days.keys()]
    .filter((d) => d >= from && d <= to)
    .filter((d) => !days.get(d)!.tags.some((t) => skip.has(t)))
    .sort();
  // Days with anything logged at all: a day with no snack counts as none, a day before the
  // app was used does not count.
  const active = inRange.filter((d) => days.get(d)!.entries.length > 0);
  const tracker = query.subject === "custom" ? query.custom : subject.tracker;
  const matches = (e: Entry) =>
    e.tracker_key === tracker &&
    (!query.slot || e.slot_key === query.slot) &&
    (!subject.where || subject.where.values.includes(String(e.attrs[subject.where.field])));

  const features = (d: string) => dayFeatures(d, days, timezone);
  const dayGroup = (DAY_GROUPS as readonly string[]).includes(groupBy ?? "");
  const keysOfDay = (d: string): string[] =>
    groupBy && dayGroup ? dayKeys(groupBy, d, days, features) : ["*"];
  const labels = new Map<string, string>();
  const keysOfEntry = (e: Entry, d: string): string[] =>
    !groupBy ? ["*"] : dayGroup ? keysOfDay(d) : entryKeys(groupBy, e, timezone, labels);

  const buckets = new Map<string, number[]>();
  const add = (key: string, v: number) => buckets.set(key, [...(buckets.get(key) ?? []), v]);
  const overall: number[] = [];

  if (METRICS[query.metric].perDay) {
    if (!groupBy || dayGroup) {
      for (const d of active) {
        const total = days
          .get(d)!
          .entries.filter(matches)
          .reduce((s, e) => s + (valueOf(query.metric, e, timezone) ?? 0), 0);
        overall.push(total);
        for (const k of keysOfDay(d)) add(k, total);
      }
    } else {
      // Per day, spread over every day of the period: "minutes at school per day".
      const totals = new Map<string, number>();
      let all = 0;
      for (const d of active) {
        for (const e of days.get(d)!.entries.filter(matches)) {
          const v = valueOf(query.metric, e, timezone) ?? 0;
          all += v;
          for (const k of keysOfEntry(e, d)) totals.set(k, (totals.get(k) ?? 0) + v);
        }
      }
      const n = active.length;
      const groups = [...totals].map(([key, sum]) => ({
        key,
        ...(labels.has(key) ? { label: labels.get(key) } : {}),
        value: n ? sum / n : 0,
        n,
      }));
      return {
        groups: order(groupBy, groups),
        overall: { value: n ? all / n : null, n },
      };
    }
  } else {
    for (const d of active) {
      for (const e of days.get(d)!.entries.filter(matches)) {
        const v = valueOf(query.metric, e, timezone);
        if (v === null) continue;
        overall.push(v);
        for (const k of keysOfEntry(e, d)) add(k, v);
      }
    }
  }

  const groups: Group[] = groupBy
    ? [...buckets].map(([key, values]) => ({
        key,
        ...(labels.has(key) ? { label: labels.get(key) } : {}),
        value: aggregate(query.metric, values)!,
        n: values.length,
      }))
    : [];
  return {
    groups: groupBy ? order(groupBy, groups) : [],
    overall: { value: aggregate(query.metric, overall), n: overall.length },
  };
}

function order(groupBy: GroupKey, groups: Group[]): Group[] {
  const fixed = ORDER[groupBy];
  if (fixed) return groups.sort((a, b) => fixed.indexOf(a.key) - fixed.indexOf(b.key));
  if (CHRONOLOGICAL.has(groupBy)) return groups.sort((a, b) => a.key.localeCompare(b.key));
  return groups.sort((a, b) => b.value - a.value || b.n - a.n).slice(0, MAX_GROUPS);
}

interface Features {
  nightBefore: number | null;
  rest: boolean;
  screen: number;
  sweets: number;
  mood: number | null;
}

function dayFeatures(d: string, days: Map<string, DayInfo>, timezone: string): Features {
  const list = days.get(d)?.entries ?? [];
  const night = (days.get(addDays(d, -1))?.entries ?? [])
    .filter((e) => e.tracker_key === "sleep")
    .map((e) => sleepMinutes(e, timezone))
    .filter((m): m is number => m !== null);
  const moods = list
    .map((e) => (e.tracker_key === "mood" ? num(e.attrs.score) : null))
    .filter((m) => m !== null);
  return {
    nightBefore: night.length ? Math.max(...night) : null,
    rest: list.some((e) => e.tracker_key === "rest"),
    screen: list
      .filter((e) => e.tracker_key === "activity" && e.attrs.type === "screen")
      .reduce((s, e) => s + (minutesOf(e, timezone) ?? 0), 0),
    sweets: list.filter((e) => e.tracker_key === "snack" && e.attrs.kind === "sweet").length,
    mood: moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
  };
}

function dayKeys(
  groupBy: GroupKey,
  d: string,
  days: Map<string, DayInfo>,
  features: (d: string) => Features,
): string[] {
  switch (groupBy) {
    case "weekday":
      return [String(weekday(d))];
    case "daytype":
      return [weekday(d) <= 5 ? "weekday" : "weekend"];
    case "week":
      return [isoWeekOf(d)];
    case "month":
      return [d.slice(0, 7)];
    case "day_tag": {
      const tags = days.get(d)?.tags ?? [];
      return tags.length ? tags : ["none"];
    }
    case "night_before": {
      const m = features(d).nightBefore;
      return m === null ? [] : [m < 570 ? "short" : m <= 630 ? "mid" : "long"];
    }
    case "had_rest":
      return [features(d).rest ? "yes" : "no"];
    case "screen_day": {
      const m = features(d).screen;
      return [m === 0 ? "none" : m < 60 ? "under1h" : "over1h"];
    }
    case "sweets_day": {
      const n = features(d).sweets;
      return [n === 0 ? "0" : n === 1 ? "1" : "2plus"];
    }
    case "mood_day": {
      const m = features(d).mood;
      return m === null ? [] : [m >= 3 ? "good" : m >= 2 ? "ok" : "hard"];
    }
    default:
      return [];
  }
}

function entryKeys(
  groupBy: GroupKey,
  e: Entry,
  timezone: string,
  labels: Map<string, string>,
): string[] {
  const a = e.attrs;
  switch (groupBy) {
    case "time_bucket": {
      const m = local(Date.parse(e.start_at), timezone).minutes;
      return [
        m >= 5 * 60 && m < 12 * 60
          ? "morning"
          : m >= 12 * 60 && m < 15 * 60
            ? "noon"
            : m >= 15 * 60 && m < 19 * 60
              ? "afternoon"
              : "evening",
      ];
    }
    case "place":
      return [e.place ?? "home"];
    case "logged_by":
      return [e.logged_by];
    case "slot":
      return e.slot_key ? [e.slot_key] : [];
    case "food":
      return ((a.foods ?? []) as Food[]).map((f) => {
        labels.set(`food:${f.key}`, f.label);
        return `food:${f.key}`;
      });
    case "amount":
      return [String(num(a.amount, 3))];
    case "snack_kind":
      return [typeof a.kind === "string" ? a.kind : "none"];
    case "activity_type": {
      const custom = a.custom as { key: string; label: string } | null | undefined;
      if (a.type === "custom" && custom) {
        labels.set(`custom:${custom.key}`, custom.label);
        return [`custom:${custom.key}`];
      }
      return [String(a.type)];
    }
    case "where":
      return [typeof a.where === "string" ? a.where : "none"];
    case "with":
      return Array.isArray(a.with) ? (a.with as string[]) : [];
    default:
      return [];
  }
}

export type Finding =
  { kind: "few" } | { kind: "flat" } | { kind: "diff"; low: Group; high: Group };

/** Groups with fewer entries or days than this say nothing (docs/spec/10). */
export const MIN_N = 4;

/**
 * One plain finding: the lowest and highest groups, when they differ by more than 15% of the
 * overall value (30 minutes for a clock time, 15 points for a share). Never a cause.
 */
export function finding(result: InsightResult): Finding | null {
  if (result.groups.length < 2) return null;
  const enough = result.groups.filter((g) => g.n >= MIN_N);
  if (enough.length < 2) return { kind: "few" };
  const overall = result.overall.value ?? 0;
  const at = (g: Group) => (result.unit === "clock" ? clockDelta(g.value, overall) : g.value);
  const sorted = [...enough].sort((a, b) => at(a) - at(b));
  const low = sorted[0]!;
  const high = sorted.at(-1)!;
  const diff = at(high) - at(low);
  const big =
    result.unit === "clock"
      ? diff >= 30
      : result.unit === "share"
        ? diff > 0.15
        : diff > 0.15 * Math.abs(overall);
  return big ? { kind: "diff", low, high } : { kind: "flat" };
}
