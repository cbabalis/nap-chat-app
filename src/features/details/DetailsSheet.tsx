// Every change to a saved entry is saved at once; an unsaved one (long-press) is only kept on
// "Έτοιμο" (docs/spec/05).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CustomActivity } from "../../../shared/activities.ts";
import type { Entry } from "../../../shared/entries.ts";
import { clock, instant, local, toMinutes } from "../../../shared/time.ts";
import { PLACES, TRACKERS, trackerOf, type FieldDef } from "../../../shared/trackers.ts";
import { frequentFoods, type DayContext } from "../../../shared/today.ts";
import { Chips } from "../../components/Chips";
import { ClockPicker } from "../../components/ClockPicker";
import { Sheet } from "../../components/Sheet";
import { ActivityPicker } from "../activity/ActivityPicker";
import type { EntryPatch, NewEntry } from "../../sync/entries";
import { DetailsHeader, type Renaming } from "./DetailsHeader";
import { FieldInput } from "./FieldInput";
import { WhenInput } from "./WhenInput";

const NOTE_DELAY_MS = 300;

interface Props {
  title: string;
  /** A saved entry, or what a new one would start as. */
  entry?: Entry;
  draft?: NewEntry;
  ctx: DayContext;
  people: { value: string; label: string }[];
  /** The family's own activities, for the activity tracker. */
  own: CustomActivity[];
  renaming?: Renaming;
  /** Set when this person may only look. */
  readOnlyNote?: string;
  /** The stopwatch of an activity. */
  stopwatch?: ReactNode;
  photo?: ReactNode;
  /** The day tags of the entry's child-day, under "Πρόσθεσε". */
  dayTags?: ReactNode;
  /** Offers under the details, such as "Νέα τροφή;" under a meal (M17). */
  offers?: ReactNode;
  /** Set for an entry added to a past day: the time is asked first. */
  pickTime?: boolean;
  /** The family's own places. */
  places?: string[];
  onSave: (patch: EntryPatch) => void;
  onCreate: (input: NewEntry) => void;
  onDelete: () => void;
  /** Set when the entry was saved by the tap that opened this sheet. */
  onUndo?: () => void;
  onClose: () => void;
}

export function DetailsSheet(props: Props) {
  const { entry, draft, ctx, people, own, renaming, title, readOnlyNote, stopwatch } = props;
  const { photo, dayTags, offers, places = [] } = props;
  const readOnly = !!readOnlyNote;
  const { onSave, onCreate, onDelete, onUndo, onClose } = props;
  const { t } = useTranslation();
  const [unsaved, setUnsaved] = useState(draft);
  const value = entry ?? unsaved!;
  // A tracker this version does not know is shown as a plain note.
  const tracker = trackerOf(value.tracker_key) ?? { ...TRACKERS.rest, key: value.tracker_key };
  const [startedAt] = useState(() => new Date().toISOString());
  const start = value.start_at ?? startedAt;
  const attrs = value.attrs ?? {};
  // A new activity cannot be saved without saying what it was, so then that comes first.
  const [needsType] = useState(() => tracker.key === "activity" && !attrs.type);

  function change(patch: EntryPatch) {
    if (entry) onSave(patch);
    else {
      setUnsaved((d) => ({
        ...d!,
        ...(patch as Partial<NewEntry>),
        attrs: { ...d!.attrs, ...patch.attrs },
      }));
    }
  }

  // The note is saved a moment after typing stops, and always on close.
  const [note, setNote] = useState(value.note ?? "");
  const pending = useRef<string | null>(null);
  const timer = useRef<number>(undefined);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });
  const flush = () => {
    window.clearTimeout(timer.current);
    if (pending.current !== null) save.current({ note: pending.current || null });
    pending.current = null;
  };
  // Also when the app is put away mid-sentence: phones may not let it run again.
  useEffect(() => {
    document.addEventListener("visibilitychange", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      flush();
    };
  }, []);
  function typeNote(text: string) {
    setNote(text);
    if (!entry) return change({ note: text || null });
    pending.current = text;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, NOTE_DELAY_MS);
  }

  function setStart(iso: string) {
    const end = value.end_at;
    change({ start_at: iso, ...(end && end < iso ? { end_at: iso } : {}) });
  }
  function setEnd(time: string) {
    if (!time) return change({ end_at: null });
    const startMs = Date.parse(start);
    let at = instant(local(startMs, ctx.timezone).date, toMinutes(time), ctx.timezone);
    if (at < startMs) at += 86_400_000; // ended after midnight
    change({ end_at: new Date(at).toISOString() });
  }

  function done() {
    flush();
    if (!entry) onCreate({ ...unsaved!, start_at: unsaved!.start_at ?? startedAt });
    onClose();
  }

  const shown = (f: FieldDef) =>
    !f.showIf || f.showIf.values.includes(String(attrs[f.showIf.field] ?? ""));
  const field = (f: FieldDef) =>
    tracker.key === "activity" && f.key === "type" ? (
      <ActivityPicker
        key={f.key}
        own={own}
        selected={attrs}
        onPick={(choice) => change({ attrs: { ...choice } })}
      />
    ) : (
      <FieldInput
        key={f.key}
        field={f}
        color={tracker.color}
        value={attrs[f.key]}
        onChange={(next) => change({ attrs: { [f.key]: next } })}
        people={people}
        frequent={f.type === "foods" ? frequentFoods(ctx, tracker.key, value.slot_key ?? null) : []}
      />
    );
  // The most-used field first, then the time, then the rest (docs/spec/05).
  const first = needsType ? "type" : tracker.lead;
  const lead = tracker.fields.find((f) => f.key === first);
  const rest = tracker.fields.filter((f) => f !== lead && shown(f));

  return (
    <Sheet
      title={title}
      header={
        <DetailsHeader
          title={title}
          time={clock(Date.parse(start), ctx.timezone)}
          saved={!!entry}
          onUndo={onUndo}
          renaming={renaming}
        />
      }
      onClose={() => {
        flush();
        onClose();
      }}
      footer={
        <div className="row">
          {entry && !onUndo && !readOnly && (
            <button type="button" className="btn btn--destructive" onClick={onDelete}>
              {t("app.delete")}
            </button>
          )}
          <button
            type="button"
            className="btn"
            // An activity without a type means nothing.
            disabled={tracker.key === "activity" && !attrs.type}
            onClick={done}
          >
            {t("app.done")}
          </button>
        </div>
      }
    >
      {readOnlyNote && <p className="muted">{readOnlyNote}</p>}
      {lead && (
        <fieldset className="plain" disabled={readOnly}>
          {field(lead)}
        </fieldset>
      )}
      {stopwatch}
      <fieldset className="plain" disabled={readOnly}>
        <WhenInput
          value={start}
          timezone={ctx.timezone}
          onChange={setStart}
          pickFirst={props.pickTime}
        />
        {(tracker.key === "sleep" || tracker.key === "rest") && (
          <ClockPicker
            label={t("fields.end")}
            value={value.end_at ? clock(Date.parse(value.end_at), ctx.timezone) : ""}
            onChange={setEnd}
            optional
          />
        )}
        {rest.map(field)}
        <Chips
          legend={t("fields.where")}
          value={value.place ?? ""}
          onChange={(place) => change({ place })}
          options={[...PLACES, ...places].map((p) => ({
            value: p,
            label: t(`fields.places.${p}`, { defaultValue: p }),
          }))}
        />
        {photo}
        {dayTags}
        {offers}
        <label className="field">
          {t("fields.noteField")}
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => typeNote(e.target.value)}
          />
        </label>
      </fieldset>
    </Sheet>
  );
}
