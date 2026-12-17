// One child-day from waking to the next waking (docs/spec/07, Ημέρα).
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { daySummary, possibleDuplicates } from "../../../shared/day.ts";
import { addDays } from "../../../shared/time.ts";
import { currentDay, entriesOfDay, slotsFor, type DayContext } from "../../../shared/today.ts";
import { LoadError, Loading } from "../../components/Status";
import { useCareNotes } from "../../lib/queries";
import { Toast } from "../../components/Toast";
import { restoreEntry, type NewEntry } from "../../sync/entries";
import { can } from "../../../shared/policy.ts";
import { isoWeekOf } from "../../../shared/week.ts";
import { DayTagChips } from "../details/DayTagChips";
import { ViewToggle } from "./ViewToggle";
import { ChildHeader } from "../today/ChildHeader";
import { EntrySheet } from "../today/EntrySheet";
import { mealSlots } from "../today/tiles";
import { entryTitle } from "../today/titles";
import { useEntryActions } from "../today/useEntryActions";
import { useToday } from "../today/useToday";
import { AddEntrySheet } from "./AddEntrySheet";
import { DaySummary } from "./DaySummary";
import { TimelineRow } from "./TimelineRow";
import "../today/today.css";
import "./day.css";

/** As far back as a device keeps entries. */
const DAYS_KEPT = 120;
const SWIPE_PX = 60;

export function DayScreen() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { date } = useParams();
  const today = useToday();
  const { db, family, children, child, pickChild, people, entries, own, now } = today;
  const { mayEdit, mayAdd, mayRename, nameOf, me } = today;
  const { save, remove, deleted, setDeleted } = useEntryActions(db, entries ?? [], mayEdit);
  const [openId, setOpenId] = useState<string>();
  const [adding, setAdding] = useState<"pick" | NewEntry>();
  // The specialists' notes sit in the parents' day (docs/spec/16, M17).
  const manager = family.data?.role === "owner" || family.data?.role === "parent";
  const care = useCareNotes(family.data?.id, manager);
  const swipe = useRef<{ x: number; y: number }>(undefined);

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

  const timezone = family.data.timezone;
  const ctx: DayContext = { entries, now, timezone };
  const last = currentDay(ctx);
  const first = addDays(last, 1 - DAYS_KEPT);
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= last ? date : last;
  const list = entriesOfDay(ctx, day).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const slots = mealSlots(child);
  const meals = child.trackers.some((x) => x.key === "meal" && x.enabled)
    ? slotsFor(day, slots).map((s) => s.key)
    : [];
  const duplicates = possibleDuplicates(list);
  const open = entries.find((e) => e.id === openId);

  const go = (to: string) => {
    if (to >= first && to <= last) void navigate(to === last ? "/day" : `/day/${to}`);
  };
  const heading = new Intl.DateTimeFormat(i18n.language, {
    weekday: "long",
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

  return (
    <div
      className="page day"
      onTouchStart={(e) => {
        swipe.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
      }}
      onTouchEnd={(e) => {
        if (!swipe.current || openId) return;
        const dx = e.changedTouches[0]!.clientX - swipe.current.x;
        const dy = e.changedTouches[0]!.clientY - swipe.current.y;
        // Mostly sideways: a scroll is not a swipe.
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) {
          go(addDays(day, dx > 0 ? -1 : 1));
        }
      }}
    >
      {can({ role: family.data.role, childIds: null, grant: null }, "viewInsights") && (
        <ViewToggle view="day" day={day} week={isoWeekOf(day)} />
      )}
      <header className="day__header">
        <button
          type="button"
          className="btn btn--secondary"
          aria-label={t("day.prev")}
          disabled={day <= first}
          onClick={() => go(addDays(day, -1))}
        >
          ‹
        </button>
        <h1>{heading}</h1>
        <button
          type="button"
          className="btn btn--secondary"
          aria-label={t("day.next")}
          disabled={day >= last}
          onClick={() => go(addDays(day, 1))}
        >
          ›
        </button>
      </header>
      {day !== last && (
        <button type="button" className="btn btn--text" onClick={() => go(last)}>
          {t("day.today")}
        </button>
      )}
      <ChildHeader child={child} childList={children.data!} now={now} onPick={pickChild} />
      <DayTagChips db={db} familyId={family.data.id} childId={child.id} day={day} />

      {(care.data?.sessions ?? [])
        .filter((s) => s.childId === child.id && s.sessionOn === day)
        .map((s) => (
          <article key={s.id} className="card day__note" aria-label={t("day.sessionNote")}>
            <strong>
              {t(s.attended ? "day.sessionNoteTitle" : "day.sessionCancelled", {
                field: t(`care.disciplines.${s.discipline}`),
                name: s.specialistName ?? t("care.aSpecialist"),
              })}
            </strong>
            {s.attended && s.forHome && <p className="muted">{s.forHome}</p>}
          </article>
        ))}
      {list.length === 0 && <p className="muted">{t("day.empty")}</p>}
      <ul className="list">
        {list.map((e) => (
          <TimelineRow
            key={e.id}
            entry={e}
            title={entryTitle(t, e, slots)}
            who={nameOf(e.logged_by)}
            timezone={timezone}
            duplicate={duplicates.has(e.id)}
            onOpen={() => setOpenId(e.id)}
            onRemoveDuplicate={mayEdit(e) ? () => void remove(e.id) : undefined}
          />
        ))}
      </ul>
      <DaySummary summary={daySummary(list, meals, timezone)} />
      {mayAdd(day) && (
        <button type="button" className="btn btn--secondary" onClick={() => setAdding("pick")}>
          {t("day.add")}
        </button>
      )}

      {deleted && (
        <Toast
          key={deleted}
          message={t("today.deleted")}
          onExpire={() => setDeleted(undefined)}
          actions={[
            {
              label: t("app.undo"),
              run: () => {
                void restoreEntry(db, deleted);
                setDeleted(undefined);
              },
            },
          ]}
        />
      )}

      {adding === "pick" && me && (
        <AddEntrySheet
          child={child}
          day={day}
          ctx={ctx}
          who={{ familyId: family.data.id, userId: me.user.id }}
          onPick={setAdding}
          onClose={() => setAdding(undefined)}
        />
      )}
      {adding && adding !== "pick" && (
        <EntrySheet
          key="added"
          db={db}
          title={entryTitle(t, adding, slots)}
          draft={adding}
          pickTime
          ctx={ctx}
          people={people}
          own={own}
          editable
          mayRename={false}
          loggedBy=""
          onCreate={(input) => void save(input)}
          onDelete={() => setAdding(undefined)}
          onClose={() => setAdding(undefined)}
        />
      )}
      {open && (
        <EntrySheet
          key={open.id}
          db={db}
          title={entryTitle(t, open, slots)}
          entry={open}
          ctx={ctx}
          people={people}
          own={own}
          editable={mayEdit(open)}
          mayRename={mayRename}
          loggedBy={nameOf(open.logged_by)}
          onCreate={() => {}}
          onDelete={() => {
            setOpenId(undefined);
            void remove(open.id);
          }}
          onClose={() => setOpenId(undefined)}
        />
      )}
    </div>
  );
}
