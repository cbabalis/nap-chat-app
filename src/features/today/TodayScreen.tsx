import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ActivityChoice } from "../../../shared/activities.ts";
import { duplicateOf } from "../../../shared/duplicates.ts";
import type { Entry } from "../../../shared/entries.ts";
import { activeFor, lastHelp, progressOf, type PlanExercise } from "../../../shared/care.ts";
import { clock, local } from "../../../shared/time.ts";
import { isRunning } from "../../../shared/timers.ts";
import { isCustomKey } from "../../../shared/custom.ts";
import { OPTIONAL_TRACKERS } from "../../../shared/trackers.ts";
import { entriesOfDay, slotsFor, type DayContext } from "../../../shared/today.ts";
import { Sheet } from "../../components/Sheet";
import { LoadError, Loading } from "../../components/Status";
import { Tile } from "../../components/Tile";
import { Toast } from "../../components/Toast";
import { restoreEntry, type NewEntry } from "../../sync/entries";
import { usePrefs } from "../../lib/prefs";
import { ActivityPicker } from "../activity/ActivityPicker";
import { seenBedtimes } from "../sleep/seen";
import { SyncStatus } from "../sync/SyncStatus";
import { InstallCard } from "../install/InstallCard";
import { Here } from "../reminders/Here";
import { PushCard } from "../reminders/PushCard";
import { LogShortcut } from "./LogShortcut";
import { MoodPicker } from "./MoodPicker";
import { ChildHero } from "./ChildHeader";
import { DuplicateSheet } from "./DuplicateSheet";
import { EntrySheet } from "./EntrySheet";
import { ExerciseSection } from "./ExerciseSection";
import { newEntry } from "./newEntry";
import { grantOpen } from "../school/grantView";
import { buildTiles, mealSlots, type TodayTile } from "./tiles";
import { entryTitle } from "./titles";
import { useEntryActions } from "./useEntryActions";
import { useToday } from "./useToday";
import "./today.css";

/** `created` marks an entry saved by the tap that opened its sheet. */
type Open =
  | { sheet: "activity" | "mood" }
  | { id: string; created?: Entry }
  | { draft: NewEntry }
  | { duplicate: Entry; tileId: string; input: NewEntry };

/** From this time on, opening the app during a sleep shows the night screen. */
const EVENING = 20 * 60;

export function TodayScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const today = useToday();
  const { me, db, family, children, child, pickChild, people, entries, own, now } = today;
  const { mayEdit, mayRename, nameOf } = today;
  // Coming from the night screen: the wake it saved opens here.
  const created0 = (useLocation().state as { created?: Entry } | null)?.created;
  const [open, setOpen] = useState<Open | undefined>(
    () => created0 && { id: created0.id, created: created0 },
  );
  /** The exercise whose instructions are open. */
  const [info, setInfo] = useState<PlanExercise>();
  const [sticky, setSticky] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(new Set<string>());
  const { autoDetails } = usePrefs();
  /** What was just saved, when the sheet does not open by itself. */
  const [saved, setSaved] = useState<Entry>();
  const { save, undo, remove, deleted, setDeleted } = useEntryActions(db, entries ?? [], mayEdit);

  const timezone = family.data?.timezone;
  // A shortcut says where to go; nothing else may move the screen first.
  const asked = useSearchParams()[0].has("log");
  const looked = useRef(false);
  useEffect(() => {
    // Once, when the screen opens: a sleep arriving later must not pull anyone away.
    if (looked.current || asked || !entries || !timezone) return;
    looked.current = true;
    const asleep = entries.find((e) => e.tracker_key === "sleep" && isRunning(e, Date.now()));
    if (asleep && !seenBedtimes.has(asleep.id) && local(Date.now(), timezone).minutes >= EVENING) {
      void navigate("/bedtime", { replace: true });
    }
  }, [entries, timezone, navigate, asked]);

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
  if (!me || !db || !family.data || !child || !entries) return <Loading />;

  const ctx: DayContext = { entries, now, timezone: family.data.timezone };
  const tiles = buildTiles(t, child, ctx, nameOf, sticky);
  // A teacher logs only during the grant's hours (docs/spec/09); the server says the same.
  const closed = !!today.grant && !grantOpen(today.grant, now, ctx.timezone);

  const titleOf = (e: Parameters<typeof entryTitle>[1]) => entryTitle(t, e, mealSlots(child));
  const who = { familyId: family.data.id, userId: me.user.id };
  const entryFor = (tile: TodayTile) => newEntry(tile, who, child, tiles.day, ctx);

  /** A tap saves first; then the details open on what was saved (docs/spec/05). */
  /** `quiet`: no sheet after it, whatever the setting (a glass of water is just counted). */
  async function log(key: string, input: NewEntry, quiet = false) {
    // Two quick taps must not make two entries.
    if (busy.current.has(key)) return;
    busy.current.add(key);
    // A small buzz where the phone has one: the tap was taken.
    navigator.vibrate?.(12);
    try {
      const entry = await save(input);
      // Going to bed has a screen of its own (file 07).
      if (entry.tracker_key === "sleep") {
        return void navigate("/bedtime", { state: { fresh: entry.id } });
      }
      setDeleted(undefined);
      if (!autoDetails || quiet) {
        setOpen(undefined);
        return setSaved(entry);
      }
      // The entry is handed over so the sheet does not wait for the list to refresh.
      setOpen({ id: entry.id, created: entry });
    } finally {
      busy.current.delete(key);
    }
  }

  const keepInPlace = (tile: TodayTile) => {
    if (tiles.suggested.includes(tile)) setSticky(new Set(tiles.suggested.map((x) => x.id)));
  };

  function tap(tile: TodayTile) {
    if (tile.entry && isRunning(tile.entry, now) && tile.entry.tracker_key === "sleep") {
      return void navigate("/bedtime");
    }
    if (tile.entry) {
      // Somebody else's meal in this slot: say so first.
      return tile.slot && tile.entry.logged_by !== who.userId
        ? setOpen({ duplicate: tile.entry, tileId: tile.id, input: entryFor(tile) })
        : setOpen({ id: tile.entry.id });
    }
    if (tile.trackerKey === "activity") return setOpen({ sheet: "activity" });
    if (tile.trackerKey === "mood") return setOpen({ sheet: "mood" });
    keepInPlace(tile);
    const input = entryFor(tile);
    // Somebody else logged the same a moment ago (docs/spec/05); water is meant to repeat.
    if (
      (OPTIONAL_TRACKERS as readonly string[]).includes(tile.trackerKey) ||
      isCustomKey(tile.trackerKey)
    ) {
      const today = entriesOfDay(ctx, tiles.day);
      const other = duplicateOf(today, who.userId, { trackerKey: tile.trackerKey }, Date.now());
      if (other) return setOpen({ duplicate: other, tileId: tile.id, input });
    }
    void log(tile.id, input, tile.trackerKey === "water");
  }

  // A home exercise done (docs/spec/16): the last help level, else "with a hint" (never "alone").
  const practiceFor = (e: PlanExercise): NewEntry => ({
    family_id: who.familyId,
    child_id: child.id,
    logged_by: who.userId,
    tracker_key: "practice",
    slot_key: null,
    start_at: new Date().toISOString(),
    place: "home",
    attrs: {
      exercise_id: e.id,
      ...(e.goalId ? { goal_id: e.goalId } : {}),
      help: lastHelp(entries, e.id),
    },
  });
  const exerciseRows =
    today.plan && !today.grant
      ? activeFor(today.plan, child.id).map((exercise) => ({
          exercise,
          progress: progressOf(exercise, entries, now, ctx.timezone),
        }))
      : [];

  function pickMood(tile: TodayTile, score: number) {
    const base = entryFor(tile);
    const input = { ...base, attrs: { ...base.attrs, score } };
    const today = entriesOfDay(ctx, tiles.day);
    const other = duplicateOf(today, who.userId, { trackerKey: "mood" }, Date.now());
    if (other) setOpen({ duplicate: other, tileId: tile.id, input });
    else void log(tile.id, input);
  }

  function hold(tile: TodayTile) {
    keepInPlace(tile);
    setOpen(tile.entry ? { id: tile.entry.id } : { draft: entryFor(tile) });
  }

  function pickActivity(tile: TodayTile, { type, custom }: ActivityChoice) {
    const base = entryFor(tile);
    const input = { ...base, attrs: { ...base.attrs, type, ...(custom ? { custom } : {}) } };
    const today = entriesOfDay(ctx, tiles.day);
    const other = duplicateOf(today, who.userId, { trackerKey: "activity" }, Date.now());
    if (other) setOpen({ duplicate: other, tileId: tile.id, input });
    else void log(tile.id, input);
  }

  const section = (title: string, list: TodayTile[]) =>
    list.length > 0 && (
      <section className="today__section" aria-label={title}>
        <h2>{title}</h2>
        <div className="tiles">
          {list.map((tile) => (
            <Tile key={tile.id} tile={tile} onTap={() => tap(tile)} onHold={() => hold(tile)} />
          ))}
        </div>
      </section>
    );

  const tileOf = (key: string) =>
    [...tiles.suggested, ...tiles.meals, ...tiles.others].find((x) => x.trackerKey === key);
  const activityTile = tileOf("activity");
  const moodTile = tileOf("mood");
  const created = open && "id" in open ? open.created : undefined;
  const editing =
    open && "id" in open ? (entries.find((e) => e.id === open.id) ?? created) : undefined;
  const draft = open && "draft" in open ? open.draft : undefined;
  const newHere = !entries.some((e) => now - Date.parse(e.start_at) > 3 * 86_400_000);

  const duplicate = open && "duplicate" in open ? open : undefined;

  const eaten = new Set(
    entriesOfDay(ctx, tiles.day)
      .filter((e) => e.tracker_key === "meal")
      .map((e) => e.slot_key),
  );
  const mealsEaten = child.trackers.some((x) => x.key === "meal" && x.enabled)
    ? slotsFor(tiles.day, mealSlots(child)).map((s) => eaten.has(s.key))
    : [];

  return (
    <div className="page today">
      <h1 className="visually-hidden">{t("app.tabs.today")}</h1>
      <ChildHero
        timezone={ctx.timezone}
        meals={mealsEaten}
        child={child}
        childList={children.data!}
        now={now}
        onPick={(id) => {
          pickChild(id);
          setSticky(new Set());
          setDeleted(undefined);
        }}
      />
      <Here familyId={family.data.id} userId={me.user.id} people={people} />
      <SyncStatus db={db} now={now} />
      {newHere && <p className="tip">{t("today.firstDays")}</p>}
      {closed ? (
        <p className="tip" role="status">
          {t("school.outsideHoursAt", {
            from: today.grant!.start,
            to: today.grant!.end,
          })}
        </p>
      ) : (
        <>
          <LogShortcut
            tiles={[...tiles.suggested, ...tiles.meals, ...tiles.others]}
            onLog={tap}
            onOpen={hold}
          />
          {section(t("today.suggested"), tiles.suggested)}
          {section(t("today.meals"), tiles.meals)}
          {section(t("today.others"), tiles.others)}
          <ExerciseSection
            rows={exerciseRows}
            onTap={(e) => void log(`exercise:${e.id}`, practiceFor(e))}
            onHold={(e) => setOpen({ draft: practiceFor(e) })}
            onInfo={setInfo}
          />
        </>
      )}
      <PushCard userId={me.user.id} today={local(now, ctx.timezone).date} />
      <InstallCard now={now} />

      {saved && !deleted && (
        <Toast
          key={saved.id}
          message={t("app.saved")}
          onExpire={() => setSaved(undefined)}
          actions={[
            {
              label: t("today.details"),
              run: () => {
                setOpen({ id: saved.id, created: saved });
                setSaved(undefined);
              },
            },
            {
              label: t("app.undo"),
              run: () => {
                void undo(saved.id);
                setSaved(undefined);
              },
            },
          ]}
        />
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

      {open && "sheet" in open && open.sheet === "activity" && activityTile && (
        <Sheet title={t("trackers.activity")} onClose={() => setOpen(undefined)}>
          <ActivityPicker own={own} onPick={(choice) => pickActivity(activityTile, choice)} />
        </Sheet>
      )}

      {open && "sheet" in open && open.sheet === "mood" && moodTile && (
        <Sheet title={t("trackers.mood")} onClose={() => setOpen(undefined)}>
          <MoodPicker onPick={(score) => pickMood(moodTile, score)} />
        </Sheet>
      )}

      {info && (
        <Sheet title={info.title} onClose={() => setInfo(undefined)}>
          <p className="exercise__text">{info.instructions}</p>
        </Sheet>
      )}

      {duplicate && (
        <DuplicateSheet
          entry={duplicate.duplicate}
          title={titleOf(duplicate.duplicate)}
          who={nameOf(duplicate.duplicate.logged_by)}
          time={clock(Date.parse(duplicate.duplicate.start_at), ctx.timezone)}
          editable={mayEdit(duplicate.duplicate)}
          onOpen={() => setOpen({ id: duplicate.duplicate.id })}
          onAnother={() => void log(duplicate.tileId, duplicate.input)}
          onClose={() => setOpen(undefined)}
        />
      )}

      {(editing || draft) && (
        <EntrySheet
          key={editing?.id ?? "draft"}
          db={db}
          title={titleOf(editing ?? draft!)}
          entry={editing}
          draft={draft}
          ctx={ctx}
          people={people}
          own={own}
          editable={!editing || mayEdit(editing)}
          mayRename={mayRename}
          loggedBy={editing ? nameOf(editing.logged_by) : ""}
          onCreate={(input) => void save(input)}
          onDelete={() => {
            setOpen(undefined);
            void remove(editing!.id);
          }}
          onUndo={
            created
              ? () => {
                  setOpen(undefined);
                  void undo(created.id);
                }
              : undefined
          }
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}
