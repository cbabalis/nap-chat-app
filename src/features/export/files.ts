// The Excel workbook's three sheets and the JSON backup (docs/spec/10).
import type { Child, Family, FamilyMember } from "../../../shared/api.ts";
import type { CustomTracker } from "../../../shared/custom.ts";
import type { DayTags } from "../../../shared/dayTags.ts";
import type { ServerEntry } from "../../../shared/entries.ts";
import type { MealSlot } from "../../../shared/trackers.ts";
import { entryTable, type ExportContext, type Table, type Value } from "./csv";
import { dayTable } from "./days";
import type { Sheet } from "./xlsx";

export interface WorkbookContext extends ExportContext {
  slotsOf: (childId: string) => MealSlot[];
  /** What was chosen, in words, for the "Πληροφορίες" sheet. */
  chosen: { period: string; children: string; trackers: string };
  exportedAt: { date: string; minutes: number };
}

/** Sheet "Πληροφορίες": when, what was chosen, and how to read the numbers. */
export function infoTable(ctx: WorkbookContext): Table {
  const { t } = ctx;
  const scale = (key: string) =>
    [4, 3, 2, 1, 0].map((n) => `${n} = ${t(`${key}.${n}`)}`).join(", ");
  const rows: Value[][] = [
    [t("export.info.exportedAt"), { at: ctx.exportedAt }],
    [t("export.info.timezone"), ctx.timezone],
    [t("export.period"), ctx.chosen.period],
    [t("export.child"), ctx.chosen.children],
    [t("export.trackers"), ctx.chosen.trackers],
    [null, null],
    [t("export.info.legend"), null],
    [t("export.info.sheetEntries"), t("export.info.sheetEntriesHelp")],
    [t("export.info.sheetDays"), t("export.info.sheetDaysHelp")],
    [t("export.info.minutes"), t("export.info.minutesHelp")],
    [t("export.info.mealAmount"), `${scale("fields.amount")}. ${t("export.info.ateNoAmount")}`],
    [t("export.days.mood"), scale("fields.moodScale")],
    [t("export.days.sleep"), t("export.info.sleepHelp")],
  ];
  return { header: [t("export.info.title"), ""], rows };
}

/** The workbook: entries, days, information. */
export function workbookSheets(entries: ServerEntry[], ctx: WorkbookContext): Sheet[] {
  const { t } = ctx;
  return [
    { name: t("export.sheets.entries"), filter: true, ...entryTable(entries, ctx) },
    { name: t("export.sheets.days"), filter: true, ...dayTable(entries, ctx) },
    { name: t("export.sheets.info"), ...infoTable(ctx) },
  ];
}

export const BACKUP_VERSION = 1;

/** Everything this member can see, as one file that can be read back later (Phase 3). */
export function backup(input: {
  family: Pick<Family, "id" | "name" | "timezone" | "places">;
  children: Child[];
  members: FamilyMember[];
  entries: ServerEntry[];
  dayTags: DayTags[];
  /** The family's own trackers, so a backup says what their entries mean. */
  customTrackers?: CustomTracker[];
  exportedAt: Date;
}) {
  return {
    version: BACKUP_VERSION,
    app: "nap-chat",
    exported_at: input.exportedAt.toISOString(),
    family: {
      id: input.family.id,
      name: input.family.name,
      timezone: input.family.timezone,
      places: input.family.places,
    },
    children: input.children.map((c) => ({
      id: c.id,
      name: c.name,
      birth_date: c.birthDate,
      color: c.color,
      school: c.school,
    })),
    custom_trackers: (input.customTrackers ?? []).map((x) => ({
      key: x.key,
      label: x.label,
      color: x.color,
      icon: x.icon,
      fields: x.fields,
      archived: x.archived,
    })),
    child_trackers: input.children.flatMap((c) =>
      c.trackers.map((x) => ({
        child_id: c.id,
        key: x.key,
        enabled: x.enabled,
        config: x.config,
      })),
    ),
    // Names only (docs/spec/10): no sign-in details, devices or contact.
    members: input.members.map((m) => ({
      id: m.userId,
      name: m.label ?? m.displayName,
      role: m.role,
    })),
    // The sync bookkeeping stays out: a backup is the facts, not how they travelled.
    entries: input.entries.map((e) => ({
      id: e.id,
      child_id: e.child_id,
      tracker_key: e.tracker_key,
      slot_key: e.slot_key,
      start_at: e.start_at,
      end_at: e.end_at,
      attrs: e.attrs,
      place: e.place,
      note: e.note,
      photo_id: e.photo_id,
      logged_by: e.logged_by,
      created_at: e.created_at,
      updated_at: e.updated_at,
    })),
    day_tags: input.dayTags.map((x) => ({ child_id: x.child_id, day: x.day, tags: x.tags })),
  };
}
