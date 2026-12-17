// The insights query (docs/spec/10): what the sentence builder makes and saved_queries stores.
// Shared so the server can check a saved question's shape; the engine itself runs on the device.
import { z } from "zod";
import { CUSTOM_KEY } from "./custom.ts";
import { DAY_TAGS } from "./dayTags.ts";

/** What is counted: a tracker, narrowed to a meal slot or by attribute values. */
export const SUBJECTS = [
  "night",
  "wake",
  "meal",
  "snack",
  "sweets",
  "activity",
  "screen",
  "outdoor",
  "mood",
  "rest",
  "toilet",
  "teeth",
  "water",
  "health",
  /** One of the family's own trackers or a pack's (M17), named by `query.custom`. */
  "custom",
] as const;
export type SubjectKey = (typeof SUBJECTS)[number];

/** The tracker behind a subject, and the filter that narrows it. */
export const SUBJECT_DEFS: Record<
  SubjectKey,
  { tracker: string; where?: { field: string; values: string[] } }
> = {
  night: { tracker: "sleep" },
  wake: { tracker: "wake" },
  meal: { tracker: "meal" },
  snack: { tracker: "snack" },
  sweets: { tracker: "snack", where: { field: "kind", values: ["sweet"] } },
  activity: { tracker: "activity" },
  screen: { tracker: "activity", where: { field: "type", values: ["screen"] } },
  outdoor: { tracker: "activity", where: { field: "where", values: ["outdoor"] } },
  mood: { tracker: "mood" },
  rest: { tracker: "rest" },
  toilet: { tracker: "toilet" },
  teeth: { tracker: "teeth" },
  water: { tracker: "water" },
  health: { tracker: "health" },
  custom: { tracker: "custom" },
};

/** How a value is shown: minutes, a clock time, a 0–4 scale, a share, or a plain number. */
export type Unit = "minutes" | "clock" | "amount" | "mood" | "share" | "number";

/** A measure the builder offers for a subject. */
export const METRICS = {
  duration: { unit: "minutes", perDay: false },
  bedtime: { unit: "clock", perDay: false },
  wakings: { unit: "number", perDay: false },
  wakeTime: { unit: "clock", perDay: false },
  amount: { unit: "amount", perDay: false },
  ateWell: { unit: "share", perDay: false },
  perDay: { unit: "number", perDay: true },
  minutesPerDay: { unit: "minutes", perDay: true },
  glassesPerDay: { unit: "number", perDay: true },
  score: { unit: "mood", perDay: false },
  goodMood: { unit: "share", perDay: false },
  count: { unit: "number", perDay: false },
} as const satisfies Record<string, { unit: Unit; perDay: boolean }>;
export type MetricKey = keyof typeof METRICS;

/** The measures each subject offers, the first one being the default. */
export const SUBJECT_METRICS: Record<SubjectKey, MetricKey[]> = {
  night: ["duration", "bedtime", "wakings"],
  wake: ["wakeTime"],
  meal: ["amount", "ateWell", "count"],
  snack: ["perDay", "count"],
  sweets: ["perDay", "count"],
  activity: ["minutesPerDay", "duration", "perDay"],
  screen: ["minutesPerDay", "perDay"],
  outdoor: ["minutesPerDay", "perDay"],
  mood: ["score", "goodMood"],
  rest: ["duration", "perDay"],
  toilet: ["perDay", "count"],
  teeth: ["perDay"],
  water: ["glassesPerDay"],
  health: ["count"],
  custom: ["perDay", "count"],
};

/** Attributes of the day: every entry of that child-day falls in the same group. */
export const DAY_GROUPS = [
  "weekday",
  "daytype",
  "week",
  "month",
  "day_tag",
  "night_before",
  "had_rest",
  "screen_day",
  "sweets_day",
  "mood_day",
] as const;
/** Attributes of each entry. */
export const ENTRY_GROUPS = [
  "time_bucket",
  "place",
  "logged_by",
  "slot",
  "food",
  "amount",
  "snack_kind",
  "activity_type",
  "where",
  "with",
] as const;
export type GroupKey = (typeof DAY_GROUPS)[number] | (typeof ENTRY_GROUPS)[number];

/** Entry attributes that only some trackers have. */
export const GROUP_TRACKERS: Partial<Record<GroupKey, string[]>> = {
  slot: ["meal"],
  food: ["meal", "snack"],
  amount: ["meal"],
  snack_kind: ["snack"],
  activity_type: ["activity"],
  where: ["activity"],
  with: ["activity"],
};

export const groupsFor = (subject: SubjectKey): GroupKey[] => {
  const tracker = SUBJECT_DEFS[subject].tracker;
  return [...DAY_GROUPS, ...ENTRY_GROUPS].filter((g) => {
    const only = GROUP_TRACKERS[g];
    return !only || only.includes(tracker);
  });
};

/** Periods offered: they fit in what a device keeps (120 days), with the previous one too. */
export const PERIOD_DAYS = [7, 14, 28, 56, 90] as const;

const day = z.iso.date();
export const querySchema = z
  .strictObject({
    subject: z.enum(SUBJECTS),
    /** The tracker key when the subject is `custom`. */
    custom: z.string().regex(CUSTOM_KEY).nullable().optional(),
    slot: z
      .string()
      .regex(/^[a-z0-9_]{1,40}$/)
      .nullable(),
    metric: z.enum(Object.keys(METRICS) as [MetricKey, ...MetricKey[]]),
    groupBy: z.enum([...DAY_GROUPS, ...ENTRY_GROUPS]).nullable(),
    period: z.union([
      z.strictObject({ last: z.union(PERIOD_DAYS.map((n) => z.literal(n))) }),
      z.strictObject({ month: z.literal("this") }),
      z.strictObject({ from: day, to: day }),
    ]),
    compare: z.boolean(),
    /** Day tags whose days are left out (spec 10's `day_tag not_in`). */
    skipTags: z.array(z.enum(DAY_TAGS)).max(DAY_TAGS.length),
    dayMode: z.enum(["child", "calendar"]),
  })
  .refine((q) => (q.subject === "custom") === !!q.custom);
export type InsightQuery = z.infer<typeof querySchema>;

export const savedQuerySchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  query: querySchema,
});

export interface SavedQuery {
  id: string;
  name: string;
  query: InsightQuery;
  createdBy: string | null;
  createdAt: string;
}

const base = {
  slot: null,
  compare: false,
  skipTags: ["sick"],
  dayMode: "child",
} as const satisfies Partial<InsightQuery>;

/** The questions every family starts with (docs/spec/10); `needs`: the tracker they need. */
export const DEFAULT_QUESTIONS: { key: string; needs: string[]; query: InsightQuery }[] = [
  {
    key: "sleepByWeekday",
    needs: ["sleep"],
    query: {
      ...base,
      subject: "night",
      metric: "duration",
      groupBy: "weekday",
      period: { last: 56 },
    },
  },
  {
    key: "lunchPlace",
    needs: ["meal"],
    query: {
      ...base,
      subject: "meal",
      slot: "lunch",
      metric: "amount",
      groupBy: "place",
      period: { last: 56 },
    },
  },
  {
    key: "sweetsByWeek",
    needs: ["snack"],
    query: { ...base, subject: "sweets", metric: "perDay", groupBy: "week", period: { last: 56 } },
  },
  {
    key: "screenBedtime",
    needs: ["sleep", "activity"],
    query: {
      ...base,
      subject: "night",
      metric: "bedtime",
      groupBy: "screen_day",
      period: { last: 56 },
    },
  },
  {
    key: "sleepMood",
    needs: ["mood", "sleep"],
    query: {
      ...base,
      subject: "mood",
      metric: "score",
      groupBy: "night_before",
      period: { last: 56 },
    },
  },
  {
    key: "foodsFinished",
    needs: ["meal"],
    query: { ...base, subject: "meal", metric: "ateWell", groupBy: "food", period: { last: 90 } },
  },
];
