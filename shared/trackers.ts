// Built-in trackers (docs/spec/05). Defined in code, not in the database: child_trackers only
// stores what each child has enabled, in which order, and config such as meal slots.

import { customDef } from "./custom.ts";

export const DEFAULT_TRACKERS = ["wake", "sleep", "meal", "snack", "activity"] as const;
export const OPTIONAL_TRACKERS = ["mood", "rest", "toilet", "teeth", "health", "water"] as const;
export const TRACKER_KEYS = [...DEFAULT_TRACKERS, ...OPTIONAL_TRACKERS] as const;
export type TrackerKey = (typeof TRACKER_KEYS)[number];

export const isTrackerKey = (key: string): key is TrackerKey =>
  (TRACKER_KEYS as readonly string[]).includes(key);

export interface FieldDef {
  key: string;
  type:
    | "enum"
    | "multi"
    | "scale5"
    | "duration"
    | "number"
    | "foods"
    | "time"
    | "people"
    | "text"
    | "temp"
    | "yesno";
  labelKey: string;
  /** A family's own field (M14): its name, written out instead of looked up. */
  label?: string;
  /** For a family's own enum and multi: each option's name. */
  optionLabels?: Record<string, string>;
  /** A family's own field that was put away. */
  hidden?: boolean;
  /** For text: the longest it may be (a built-in one is 40). */
  maxLength?: number;
  /** For enum and multi; the label is `<optionKey>.<option>`. */
  options?: string[];
  optionKey?: string;
  /** For scale5: the catalogue group holding labels 0–4. */
  scaleKey?: string;
  /** For people: non-member choices offered next to the members. */
  extra?: string[];
  multiple?: boolean;
  /** For number: the most it goes up to. */
  max?: number;
  /** Shown only while another field of the entry has one of these values. */
  showIf?: { field: string; values: string[] };
}

export interface TrackerDef {
  /** A built-in key, or a family's own (`x_…`, M14). */
  key: string;
  kind: "instant" | "range";
  /** A --t-* token from tokens.css. */
  color: string;
  icon: string;
  labelKey: string;
  /** A family's own tracker: its name, written out. */
  label?: string;
  /** A family's own tracker that was put away: no tile, but old entries still read. */
  archived?: boolean;
  fields: FieldDef[];
  /** The field most often filled, shown first in the details sheet; none for a bare range. */
  lead?: string;
  /** attrs a one-tap entry starts with. */
  defaults: Record<string, unknown>;
}

export const ACTIVITY_TYPES = [
  "playground",
  "bike",
  "swim",
  "drawing",
  "book",
  "blocks",
  "music",
  "walk",
  "screen",
  "other",
];

const foods: FieldDef = { key: "foods", type: "foods", labelKey: "fields.whatAte" };

export const TOILET_KINDS = ["pee", "poo", "accident", "dry_night"] as const;
export const TEETH_WHEN = ["morning", "evening"] as const;
export const HEALTH_KINDS = ["fever", "medicine", "symptom", "doctor"] as const;
/** Health entries of these kinds offer to mark the day as sick (docs/spec/05). */
export const SICK_KINDS: readonly string[] = ["fever", "symptom"];
/** Body temperature in °C, as a thermometer shows it. */
export const TEMP_RANGE = { min: 34, max: 43 } as const;

export const TRACKERS: Record<TrackerKey, TrackerDef> = {
  wake: {
    key: "wake",
    kind: "instant",
    color: "var(--t-wake)",
    icon: "sun",
    labelKey: "trackers.wake",
    lead: "mood_on_wake",
    fields: [
      {
        key: "mood_on_wake",
        type: "scale5",
        labelKey: "fields.moodOnWake",
        scaleKey: "fields.moodScale",
      },
    ],
    defaults: {},
  },
  sleep: {
    key: "sleep",
    kind: "range",
    color: "var(--t-sleep)",
    icon: "moon",
    labelKey: "trackers.sleep",
    lead: "fell_asleep_at",
    fields: [
      { key: "fell_asleep_at", type: "time", labelKey: "fields.fellAsleep" },
      { key: "night_wakings", type: "number", labelKey: "fields.nightWakings" },
      {
        key: "routine",
        type: "multi",
        labelKey: "sleep.beforeBed",
        options: ["bath", "teeth", "story", "screen"],
        optionKey: "sleep.routine",
      },
    ],
    defaults: { night_wakings: 0 },
  },
  meal: {
    key: "meal",
    kind: "instant",
    color: "var(--t-meal)",
    icon: "bowl",
    labelKey: "trackers.meal",
    lead: "amount",
    fields: [
      { key: "amount", type: "scale5", labelKey: "fields.howMuch", scaleKey: "fields.amount" },
      foods,
    ],
    defaults: { amount: 3 },
  },
  snack: {
    key: "snack",
    kind: "instant",
    color: "var(--t-snack)",
    icon: "cookie",
    labelKey: "trackers.snack",
    lead: "kind",
    fields: [
      {
        key: "kind",
        type: "enum",
        labelKey: "fields.kind",
        options: ["fruit", "sweet", "salty", "drink", "dairy"],
        optionKey: "fields.snackKind",
      },
      foods,
      {
        key: "quantity",
        type: "enum",
        labelKey: "fields.howMany",
        options: ["little", "normal", "lot"],
        optionKey: "fields.quantity",
      },
      { key: "given_by", type: "people", labelKey: "fields.givenBy", extra: ["school"] },
    ],
    defaults: { quantity: "normal" },
  },
  activity: {
    key: "activity",
    kind: "range",
    color: "var(--t-activity)",
    icon: "ball",
    labelKey: "trackers.activity",
    lead: "duration_min",
    fields: [
      {
        key: "type",
        type: "enum",
        labelKey: "fields.what",
        options: ACTIVITY_TYPES,
        optionKey: "fields.activityType",
      },
      { key: "duration_min", type: "duration", labelKey: "fields.duration" },
      {
        key: "with",
        type: "people",
        labelKey: "fields.withWhom",
        multiple: true,
        extra: ["friends", "alone", "school"],
      },
      {
        key: "where",
        type: "enum",
        labelKey: "fields.outIn",
        options: ["outdoor", "indoor"],
        optionKey: "fields",
      },
      { key: "how", type: "scale5", labelKey: "fields.howItWent", scaleKey: "fields.how" },
    ],
    defaults: {},
  },
  // Optional trackers (M8), off unless chosen for the child.
  mood: {
    key: "mood",
    kind: "instant",
    color: "var(--t-mood)",
    icon: "smile",
    labelKey: "trackers.mood",
    lead: "score",
    fields: [
      { key: "score", type: "scale5", labelKey: "fields.mood", scaleKey: "fields.moodScale" },
    ],
    // The tap opens the faces; the face chosen is the score.
    defaults: {},
  },
  rest: {
    key: "rest",
    kind: "range",
    color: "var(--t-rest)",
    icon: "nap",
    labelKey: "trackers.rest",
    fields: [],
    defaults: {},
  },
  toilet: {
    key: "toilet",
    kind: "instant",
    color: "var(--t-toilet)",
    icon: "drop",
    labelKey: "trackers.toilet",
    lead: "kind",
    fields: [
      {
        key: "kind",
        type: "enum",
        labelKey: "fields.kind",
        options: [...TOILET_KINDS],
        optionKey: "fields.toiletKind",
      },
    ],
    defaults: { kind: "pee" },
  },
  teeth: {
    key: "teeth",
    kind: "instant",
    color: "var(--t-teeth)",
    icon: "tooth",
    labelKey: "trackers.teeth",
    lead: "when",
    fields: [
      {
        key: "when",
        type: "enum",
        labelKey: "fields.teethWhen",
        options: [...TEETH_WHEN],
        optionKey: "fields.teethTime",
      },
    ],
    // `when` comes from the time of day (see teethWhen).
    defaults: {},
  },
  health: {
    key: "health",
    kind: "instant",
    color: "var(--t-health)",
    icon: "heart",
    labelKey: "trackers.health",
    lead: "kind",
    fields: [
      {
        key: "kind",
        type: "enum",
        labelKey: "fields.kind",
        options: [...HEALTH_KINDS],
        optionKey: "fields.healthKind",
      },
      {
        key: "temp_c",
        type: "temp",
        labelKey: "fields.temperature",
        showIf: { field: "kind", values: ["fever"] },
      },
      {
        key: "medicine",
        type: "text",
        labelKey: "fields.medicine",
        showIf: { field: "kind", values: ["medicine", "fever"] },
      },
      {
        key: "dose",
        type: "text",
        labelKey: "fields.dose",
        showIf: { field: "kind", values: ["medicine", "fever"] },
      },
    ],
    defaults: {},
  },
  water: {
    key: "water",
    kind: "instant",
    color: "var(--t-water)",
    icon: "glass",
    labelKey: "trackers.water",
    lead: "glasses",
    fields: [{ key: "glasses", type: "number", labelKey: "fields.glasses", max: 10 }],
    defaults: { glasses: 1 },
  },
};

/**
 * A home exercise done (docs/spec/16). Not one of a child's trackers: it has no tile of its own
 * but a section of Today, and an exercise's id in its attrs. Its entries read like any other.
 */
export const PRACTICE: TrackerDef = {
  key: "practice",
  kind: "instant",
  color: "var(--t-activity)",
  icon: "heart",
  labelKey: "care.practice",
  lead: "help",
  fields: [
    { key: "help", type: "scale5", labelKey: "care.helpLevel", scaleKey: "care.help" },
    { key: "count", type: "number", labelKey: "care.count", max: 999 },
    { key: "how", type: "scale5", labelKey: "fields.howItWent", scaleKey: "fields.how" },
  ],
  defaults: {},
};

/** The definition of a tracker key, or undefined for one this version does not know. */
export const trackerOf = (key: string): TrackerDef | undefined =>
  isTrackerKey(key) ? TRACKERS[key] : key === PRACTICE.key ? PRACTICE : customDef(key);

/** What a tracker is called. */
export const trackerName = (t: (key: string) => string, def: TrackerDef | undefined): string =>
  def?.label ?? t(def?.labelKey ?? "trackers.unknown");

/**
 * A child's trackers in their order, then every other built-in one and each of the family's own
 * (`own`: their keys), off: a child added later, or set up before M8, has rows only for some.
 */
export function withAllTrackers<T extends { key: string; enabled: boolean }>(
  rows: T[],
  own: string[] = [],
): { key: string; enabled: boolean }[] {
  // a key this version does not know is left out, not dropped from the database
  const known = rows.filter((x) => isTrackerKey(x.key) || own.includes(x.key));
  const missing = [...TRACKER_KEYS, ...own].filter((k) => !known.some((x) => x.key === k));
  return [
    ...known.map((x) => ({ key: x.key, enabled: x.enabled })),
    ...missing.map((key) => ({ key, enabled: false })),
  ];
}

/** Teeth in the morning until 15:00, in the evening after (`minutes` after local midnight). */
export const teethWhen = (minutes: number): (typeof TEETH_WHEN)[number] =>
  minutes >= 4 * 60 && minutes < 15 * 60 ? "morning" : "evening";

/** Trackers that run from a start until someone stops them. */
export const TIMED = ["sleep", "rest", "activity"] as const;

export interface MealSlot {
  key: string;
  /** Set only when a family renames a slot (M6); otherwise the catalogue names it. */
  label?: string;
  /** "HH:MM" */
  time: string;
  /** ISO weekdays, Monday = 1. */
  days: number[];
  icon: string;
  /** Put away without losing its settings. */
  hidden?: boolean;
}

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

export const DEFAULT_MEAL_SLOTS: MealSlot[] = [
  { key: "breakfast", time: "07:45", days: EVERY_DAY, icon: "cup" },
  { key: "morning_snack", time: "10:00", days: [1, 2, 3, 4, 5], icon: "apple" },
  { key: "lunch", time: "13:00", days: EVERY_DAY, icon: "bowl" },
  { key: "afternoon", time: "17:00", days: EVERY_DAY, icon: "plate" },
  { key: "dinner", time: "20:00", days: EVERY_DAY, icon: "bowl" },
];

export const PLACES = ["home", "school", "grandparents", "other"] as const;
