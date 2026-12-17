// The week at a glance (docs/spec/07, Εβδομάδα): meals, snacks and screen by day, then the nights.
import type { CSSProperties } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { can } from "../../../shared/policy.ts";
import { addDays, clock } from "../../../shared/time.ts";
import { currentDay, type DayContext } from "../../../shared/today.ts";
import { TRACKERS } from "../../../shared/trackers.ts";
import {
  daysOfWeek,
  isoWeekOf,
  mondayOf,
  nightSleep,
  shiftWeek,
  weekGrid,
  type Cell,
  type WeekRow,
} from "../../../shared/week.ts";
import { LoadError, Loading } from "../../components/Status";
import { weekFinding } from "../insights/weekFinding";
import { formatMinutes } from "../../lib/duration";
import { ChildHeader } from "../today/ChildHeader";
import { mealSlots, slotName } from "../today/tiles";
import { useToday } from "../today/useToday";
import { ViewToggle } from "../day/ViewToggle";
import "../today/today.css";
import "../day/day.css";
import "../insights/insights.css";
import "./week.css";

/** As far back as a device keeps entries. */
const DAYS_KEPT = 120;
/** A full bar: thirteen hours. */
const LONGEST_NIGHT = 13 * 60;

export function WeekScreen() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { week: asked } = useParams();
  const { db, family, children, child, pickChild, entries, now, nameOf } = useToday();
  // every tagged day of the child: a handful of rows
  const tags = useLiveQuery(
    async () =>
      db && child
        ? db.dayTags.where("[child_id+day]").between([child.id, ""], [child.id, "\uffff"]).toArray()
        : [],
    [db, child?.id],
  );

  if (family.isError || children.isError) {
    return (
      <LoadError
        retry={() => {
          void family.refetch();
          void children.refetch();
        }}
      />
    );
  }
  if (!db || !family.data || !child || !entries) return <Loading />;
  // The week view goes with insights: owners and parents (docs/spec/04).
  if (!can({ role: family.data.role, childIds: null, grant: null }, "viewInsights")) {
    return <Navigate to="/day" replace />;
  }

  const timezone = family.data.timezone;
  const ctx: DayContext = { entries, now, timezone };
  const today = currentDay(ctx);
  const last = isoWeekOf(today);
  const first = isoWeekOf(addDays(today, 1 - DAYS_KEPT));
  const week = asked && mondayOf(asked) && asked >= first && asked <= last ? asked : last;
  const days = daysOfWeek(mondayOf(week)!);
  const enabled = new Set(child.trackers.filter((x) => x.enabled).map((x) => x.key));
  const input = { entries, timezone, today, now, enabled, slots: mealSlots(child) };
  const rows = weekGrid(input, days);
  const nights = nightSleep(input, days);
  const tagsOf = (day: string) => tags?.find((x) => x.day === day)?.tags ?? [];
  const insight = weekFinding({
    t,
    lang: i18n.language,
    memberName: nameOf,
    slots: mealSlots(child),
    entries,
    tags: tags ?? [],
    timezone,
    now,
    enabled,
    until: days[6]! < today ? days[6]! : today,
  });

  const go = (to: string) => {
    if (to >= first && to <= last) void navigate(to === last ? "/week" : `/week/${to}`);
  };
  const short = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const heading = t("week.title", {
    from:
      days[0]!.slice(5, 7) === days[6]!.slice(5, 7) ? Number(days[0]!.slice(8)) : short(days[0]!),
    to: short(days[6]!),
  });

  const label = (row: WeekRow) =>
    row.slot
      ? slotName(t, row.slot).replaceAll("­", "")
      : row.id === "screen"
        ? t("day.screen")
        : row.id === "wake"
          ? t("trackers.wakeName")
          : t(TRACKERS[row.trackerKey as "snack"].labelKey);

  /** What the cell says: shown when it fits, always read out. */
  function cell(row: WeekRow, c: Cell): { shown: string; said: string } {
    switch (c.kind) {
      case "level":
        if (row.id === "wake") {
          const time = clock(c.value, timezone);
          return { shown: time, said: time };
        }
        if (row.id === "snack") {
          return { shown: String(c.value), said: t("week.snacks", { count: c.value }) };
        }
        if (row.id === "screen") {
          const text = c.value ? formatMinutes(t, c.value) : "";
          return { shown: c.value ? String(c.value) : "", said: text || t("week.none") };
        }
        return { shown: "", said: t(`fields.amount.${c.value}`) };
      case "missed":
        // not by colour alone: the meal colour is close to the warning one
        return { shown: "✕", said: t("week.missed") };
      case "na":
        return { shown: "", said: t("week.na") };
      case "future":
        return { shown: "", said: t("week.future") };
      case "open":
        return { shown: "", said: t("week.open") };
      case "none":
        return { shown: "", said: t("week.none") };
    }
  }

  const todayInWeek = days.includes(today) ? today : days[0]!;

  return (
    <div className="page day week">
      <ViewToggle view="week" day={todayInWeek} week={week} />
      <header className="day__header">
        <button
          type="button"
          className="btn btn--secondary"
          aria-label={t("week.prev")}
          disabled={week <= first}
          onClick={() => go(shiftWeek(week, -1))}
        >
          ‹
        </button>
        <h1>{heading}</h1>
        <button
          type="button"
          className="btn btn--secondary"
          aria-label={t("week.next")}
          disabled={week >= last}
          onClick={() => go(shiftWeek(week, 1))}
        >
          ›
        </button>
      </header>
      <ChildHeader child={child} childList={children.data!} now={now} onPick={pickChild} />

      <div className="week__scroll">
        <table className="week__grid">
          <thead>
            <tr>
              <td />
              {days.map((d) => {
                const tagged = tagsOf(d);
                const name = t(`week.days.${days.indexOf(d) + 1}`);
                const text = (
                  <>
                    {name}
                    <small>{Number(d.slice(8))}</small>
                    {tagged.length > 0 && (
                      <span className="week__tag">
                        <span aria-hidden="true">•</span>
                        <span className="visually-hidden">
                          {tagged.map((x) => t(`fields.dayTags.${x}`)).join(", ")}
                        </span>
                      </span>
                    )}
                  </>
                );
                return (
                  <th key={d} scope="col" className={d === today ? "week__today" : undefined}>
                    {d <= today ? <Link to={`/day/${d}`}>{text}</Link> : text}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{label(row)}</th>
                {row.cells.map((c, i) => {
                  const { shown, said } = cell(row, c);
                  const level = c.kind === "level" ? c.level : 0;
                  return (
                    <td
                      key={days[i]}
                      className={`week__cell week__cell--${c.kind}`}
                      style={
                        {
                          "--c": TRACKERS[row.trackerKey as "meal"].color,
                          "--mix": `${18 + level * 20}%`,
                        } as CSSProperties
                      }
                    >
                      <span aria-hidden="true">{shown}</span>
                      <span className="visually-hidden">{said}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta">{t("week.legend")}</p>
      {insight && <p className="insights__finding">{insight}</p>}

      <section className="stack" aria-labelledby="nights">
        <h2 id="nights">{t("week.nights")}</h2>
        <ul className="week__bars">
          {days.map((d, i) => {
            const minutes = nights[i];
            return (
              <li key={d}>
                <span>{t(`week.days.${i + 1}`)}</span>
                <span className="week__bar" aria-hidden="true">
                  <i
                    style={{ width: `${Math.min(100, ((minutes ?? 0) / LONGEST_NIGHT) * 100)}%` }}
                  />
                </span>
                <span>{minutes === null ? "–" : formatMinutes(t, minutes)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
