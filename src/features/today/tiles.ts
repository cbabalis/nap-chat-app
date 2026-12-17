// Turns a child's entries into what each tile says.
import type { TFunction } from "i18next";
import { isCustomKey } from "../../../shared/custom.ts";
import type { Child } from "../../../shared/api.ts";
import type { Entry } from "../../../shared/entries.ts";
import { clock, instant, local, weekday } from "../../../shared/time.ts";
import { isRunning } from "../../../shared/timers.ts";
import {
  DEFAULT_MEAL_SLOTS,
  OPTIONAL_TRACKERS,
  TRACKERS,
  teethWhen,
  trackerOf,
  type MealSlot,
  type TrackerKey,
} from "../../../shared/trackers.ts";
import {
  currentDay,
  entriesOfDay,
  slotsFor,
  slotState,
  slotTime,
  suggest,
  type DayContext,
  type Suggestion,
} from "../../../shared/today.ts";
import type { TileModel } from "../../components/Tile";
import { activityName } from "../activity/names";

/** A sleep left open longer than this was forgotten, and must not block tonight's. */
const SLEEP_FORGOTTEN_MS = 18 * 3_600_000;

export interface TodayTile extends TileModel {
  trackerKey: string;
  slot?: MealSlot;
  /** The entry this tile stands for, if a tap should open it instead of logging another. */
  entry?: Entry;
}

export const slotName = (t: TFunction, slot: MealSlot) =>
  slot.label ?? t(`trackers.slots.${slot.key}`);

export const mealSlots = (child: Child) =>
  child.trackers.find((x) => x.key === "meal")?.config.slots ?? DEFAULT_MEAL_SLOTS;

export function inSchool(child: Child, day: string, minutes: number, t: DayContext): boolean {
  const s = child.school;
  if (!s || s.type === "home" || !s.days?.includes(weekday(day)) || !s.start || !s.end) {
    return false;
  }
  const at = instant(day, minutes, t.timezone);
  const from = instant(
    day,
    Number(s.start.slice(0, 2)) * 60 + Number(s.start.slice(3)),
    t.timezone,
  );
  const to = instant(day, Number(s.end.slice(0, 2)) * 60 + Number(s.end.slice(3)), t.timezone);
  return at >= from && at <= to;
}

export function buildTiles(
  t: TFunction,
  child: Child,
  ctx: DayContext,
  name: (userId: string) => string,
  sticky: ReadonlySet<string>,
) {
  const day = currentDay(ctx);
  const today = entriesOfDay(ctx, day);
  const enabled = new Set(child.trackers.filter((x) => x.enabled).map((x) => x.key));
  const slots = mealSlots(child);
  const suggested = suggest(ctx, enabled, slots) as string[];
  const time = (e: Entry) => clock(Date.parse(e.start_at), ctx.timezone);
  const stamp = (e: Entry) => `${time(e)} · ${name(e.logged_by)}`;
  const state = (s: TileModel["state"]) => ({
    state: s,
    stateLabel: s === "default" ? "" : t(`today.state.${s}`),
  });
  const base = (key: TrackerKey) => ({
    id: key,
    trackerKey: key,
    label: t(TRACKERS[key].labelKey),
    icon: TRACKERS[key].icon,
    color: TRACKERS[key].color,
  });
  const hint = (id: Suggestion) => (suggested.includes(id) ? "suggested" : "default");

  const meals: TodayTile[] = [];
  if (enabled.has("meal")) {
    for (const slot of slotsFor(day, slots)) {
      const entry = today.find((e) => e.tracker_key === "meal" && e.slot_key === slot.key);
      const due = slotTime(ctx, slot);
      const s = slotState(ctx, day, due, entry);
      const late = Math.max(1, Math.floor((ctx.now - instant(day, due, ctx.timezone)) / 3_600_000));
      const usual = clock(instant(day, due, ctx.timezone), ctx.timezone);
      meals.push({
        id: `meal:${slot.key}`,
        trackerKey: "meal",
        slot,
        entry,
        label: slotName(t, slot),
        icon: slot.icon,
        color: TRACKERS.meal.color,
        subtitle: entry
          ? stamp(entry)
          : s === "missed"
            ? t("today.overdue", { h: late })
            : inSchool(child, day, due, ctx)
              ? `${usual} · ${t("fields.places.school")}`
              : t("today.usually", { time: usual }),
        ...state(s === "waiting" ? "default" : s),
      });
    }
  }
  if (enabled.has("snack")) {
    const count = today.filter((e) => e.tracker_key === "snack").length;
    meals.push({
      ...base("snack"),
      subtitle: t("today.todayCount", { count }),
      ...state("default"),
    });
  }
  if (enabled.has("activity")) {
    const last = today.filter((e) => e.tracker_key === "activity").at(-1);
    meals.push({
      ...base("activity"),
      // with a soft hyphen, so the long Greek word can break inside a narrow tile
      label: t("today.activityTile"),
      subtitle: last ? `${time(last)} · ${activityName(t, last.attrs)}` : "",
      ...state("default"),
    });
  }

  const others: TodayTile[] = [];
  if (enabled.has("wake")) {
    const entry = today.find((e) => e.tracker_key === "wake");
    others.push({
      ...base("wake"),
      entry,
      subtitle: entry ? stamp(entry) : "",
      ...state(entry ? "done" : hint("wake")),
    });
  }
  if (enabled.has("sleep")) {
    const running = ctx.entries.find(
      (e) =>
        e.tracker_key === "sleep" &&
        !e.end_at &&
        ctx.now - Date.parse(e.start_at) < SLEEP_FORGOTTEN_MS,
    );
    const entry = running ?? today.find((e) => e.tracker_key === "sleep");
    others.push({
      ...base("sleep"),
      entry,
      subtitle: running ? t("today.since", { time: time(running) }) : entry ? stamp(entry) : "",
      ...state(entry ? "done" : hint("sleep")),
    });
  }

  for (const key of OPTIONAL_TRACKERS) {
    if (!enabled.has(key)) continue;
    const mine = today.filter((e) => e.tracker_key === key);
    const last = mine.at(-1);
    const tile = { ...base(key), subtitle: "", ...state("default") } as TodayTile;
    switch (key) {
      case "mood":
        if (last && typeof last.attrs.score === "number") {
          tile.subtitle = `${time(last)} · ${t(`fields.moodScale.${last.attrs.score}`)}`;
        }
        break;
      case "rest": {
        const running = ctx.entries.find((e) => e.tracker_key === "rest" && isRunning(e, ctx.now));
        // Only a rest going on now is opened by a tap; otherwise a tap starts another.
        if (running) {
          Object.assign(tile, {
            entry: running,
            subtitle: t("today.since", { time: time(running) }),
            ...state("done"),
          });
        } else if (last) {
          tile.subtitle = last.end_at
            ? `${time(last)}–${clock(Date.parse(last.end_at), ctx.timezone)}`
            : time(last);
        }
        break;
      }
      case "toilet":
        tile.subtitle = t("today.todayCount", { count: mine.length });
        break;
      case "teeth": {
        const now = teethWhen(local(ctx.now, ctx.timezone).minutes);
        tile.subtitle = mine.map((e) => t(`fields.teethTime.${String(e.attrs.when)}`)).join(" · ");
        Object.assign(tile, state(mine.some((e) => e.attrs.when === now) ? "done" : hint("teeth")));
        break;
      }
      case "health":
        if (last) {
          tile.subtitle = last.attrs.kind
            ? `${time(last)} · ${t(`fields.healthKind.${String(last.attrs.kind)}`)}`
            : stamp(last);
        }
        break;
      case "water": {
        const glasses = mine.reduce((n, e) => n + (Number(e.attrs.glasses) || 1), 0);
        tile.subtitle = t("today.glassesToday", { count: glasses });
        break;
      }
    }
    others.push(tile);
  }

  // The family's own trackers (M14): one tap saves, the count of today underneath.
  for (const key of enabled) {
    const def = trackerOf(key);
    if (!isCustomKey(key) || !def?.label || def.archived) continue;
    others.push({
      id: key,
      trackerKey: key,
      label: def.label,
      icon: def.icon,
      color: def.color,
      subtitle: t("today.todayCount", { count: today.filter((e) => e.tracker_key === key).length }),
      ...state("default"),
    });
  }

  // In the order chosen for this child; meals stay ahead of the rest.
  const order = child.trackers.map((x) => x.key);
  const rank = (x: TodayTile) => (x.slot ? -1 : order.indexOf(x.trackerKey));
  meals.sort((a, b) => rank(a) - rank(b));
  others.sort((a, b) => rank(a) - rank(b));

  // Tiles keep their place after a tap from the top row, so the next tap does not miss.
  const all = [...others, ...meals];
  const top = [...new Set([...sticky, ...suggested])]
    .flatMap((id) => all.find((x) => x.id === id) ?? [])
    .slice(0, 3);
  const rest = (list: TodayTile[]) => list.filter((x) => !top.includes(x));
  return { day, suggested: top, meals: rest(meals), others: rest(others) };
}
