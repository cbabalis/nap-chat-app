// The night screen while a sleep is running (docs/spec/07). Dark, few things, big targets.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { clock, hhmm, toMinutes } from "../../../shared/time.ts";
import { isRunning } from "../../../shared/timers.ts";
import { bedtimeDelta, currentDay, type DayContext } from "../../../shared/today.ts";
import { Chips } from "../../components/Chips";
import { ClockPicker } from "../../components/ClockPicker";
import { Loading } from "../../components/Status";
import { updateEntry, type EntryPatch } from "../../sync/entries";
import { EntrySheet } from "../today/EntrySheet";
import { newEntry } from "../today/newEntry";
import { useEntryActions } from "../today/useEntryActions";
import { useToday } from "../today/useToday";
import { seenBedtimes } from "./seen";
import "./bedtime.css";

const ASLEEP_AFTER = [5, 15, 30];
/** Within this of the usual time is not worth mentioning. */
const USUAL_MINUTES = 5;

export function BedtimeScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const fresh = (useLocation().state as { fresh?: string } | null)?.fresh;
  const today = useToday();
  const { me, db, family, child, entries, people, own, now, mayEdit, mayRename, nameOf } = today;
  const { save, undo } = useEntryActions(db, entries ?? [], mayEdit);
  const [details, setDetails] = useState(false);
  const [other, setOther] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Two quick taps on "Ξύπνησε" must not make two wake-ups.
  const waking = useRef(false);

  if (!me || !db || !family.data || !child || !entries) return <Loading />;
  const sleep = entries.find((e) => e.tracker_key === "sleep" && isRunning(e, now));
  // Stopped from somewhere else, or nothing was running to begin with.
  if (!sleep) return leaving ? null : <Navigate to="/" replace />;
  seenBedtimes.add(sleep.id);

  const timezone = family.data.timezone;
  const ctx: DayContext = { entries, now, timezone };
  const start = Date.parse(sleep.start_at);
  const bed = toMinutes(clock(start, timezone));
  const delta = bedtimeDelta(ctx, start);
  const asleep = (sleep.attrs.fell_asleep_at as string) ?? "";
  const after = (n: number) => hhmm((bed + n) % (24 * 60));
  const wakings = (sleep.attrs.night_wakings as number) ?? 0;
  const routine = (sleep.attrs.routine as string[]) ?? [];
  const editable = mayEdit(sleep);
  const change = (patch: EntryPatch) => void updateEntry(db, sleep.id, patch);
  const picked = ASLEEP_AFTER.find((n) => after(n) === asleep);

  async function wakeUp() {
    if (waking.current) return;
    waking.current = true;
    setLeaving(true);
    // Somebody already logged the wake-up (on another device, say): end the sleep with it.
    const already = entries!.find(
      (e) => e.tracker_key === "wake" && !e.deleted_at && e.start_at >= sleep!.start_at,
    );
    if (already) {
      await updateEntry(db!, sleep!.id, { end_at: already.start_at });
      return void navigate("/");
    }
    const who = { familyId: family.data!.id, userId: me!.user.id };
    const tile = { trackerKey: "wake", state: "default" as const };
    const wake = await save(newEntry(tile, who, child!, currentDay(ctx), ctx));
    void navigate("/", { state: { created: wake } });
  }

  return (
    <div className="night">
      <div className="page night__page">
        <header className="night__header">
          <svg className="night__moon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
          </svg>
          <h1>{t("sleep.goodnight")}</h1>
          <p className="night__since">
            {t("sleep.inBedSince")} <strong>{clock(start, timezone)}</strong>
          </p>
          <p className="muted">
            {[
              child.name,
              nameOf(sleep.logged_by),
              delta === null
                ? ""
                : Math.abs(delta) < USUAL_MINUTES
                  ? t("sleep.usual")
                  : t(delta > 0 ? "sleep.laterThanUsual" : "sleep.earlierThanUsual", {
                      min: Math.abs(delta),
                    }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </header>

        <fieldset className="plain" disabled={!editable}>
          <Chips
            legend={t("sleep.fellAsleep")}
            value={!asleep ? "awake" : !other && picked ? String(picked) : "other"}
            onChange={(v) => {
              setOther(v === "other");
              if (v !== "other") {
                change({ attrs: { fell_asleep_at: v === "awake" ? "" : after(Number(v)) } });
              }
            }}
            options={[
              { value: "awake", label: t("sleep.stillAwake") },
              ...ASLEEP_AFTER.map((n) => ({
                value: String(n),
                label: t("sleep.inMinutes", { n }),
              })),
              { value: "other", label: t("fields.pickTime") },
            ]}
          />
          {(other || (asleep && !picked)) && (
            <ClockPicker
              label={t("fields.fellAsleep")}
              value={asleep}
              onChange={(v) => change({ attrs: { fell_asleep_at: v } })}
              optional
            />
          )}
          <Chips
            legend={t("sleep.beforeBed")}
            value={routine}
            onChange={(r) =>
              change({
                attrs: {
                  routine: routine.includes(r) ? routine.filter((x) => x !== r) : [...routine, r],
                },
              })
            }
            options={["bath", "teeth", "story", "screen"].map((r) => ({
              value: r,
              label: t(`sleep.routine.${r}`),
            }))}
          />
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => change({ attrs: { night_wakings: Math.min(20, wakings + 1) } })}
          >
            {t("sleep.nightWaking")}
          </button>
          {wakings > 0 && (
            <p className="muted" role="status">
              {t("sleep.wakings", { count: wakings })}
            </p>
          )}
        </fieldset>

        <button type="button" className="btn night__wake" onClick={() => void wakeUp()}>
          {t("sleep.wokeForDay")}
        </button>

        <div className="night__links">
          {fresh === sleep.id && (
            <button
              type="button"
              className="btn btn--text"
              onClick={async () => {
                setLeaving(true);
                await undo(sleep.id);
                void navigate("/", { replace: true });
              }}
            >
              {t("app.undo")}
            </button>
          )}
          <button type="button" className="btn btn--text" onClick={() => setDetails(true)}>
            {t("sleep.details")}
          </button>
          <button type="button" className="btn btn--text" onClick={() => void navigate("/")}>
            {t("app.close")}
          </button>
        </div>
      </div>

      {details && (
        <EntrySheet
          db={db}
          title={t("sleep.title")}
          entry={sleep}
          ctx={ctx}
          people={people}
          own={own}
          editable={editable}
          mayRename={mayRename}
          loggedBy={nameOf(sleep.logged_by)}
          onCreate={() => {}}
          onDelete={() => {
            setDetails(false);
            void undo(sleep.id);
          }}
          onClose={() => setDetails(false)}
        />
      )}
    </div>
  );
}
