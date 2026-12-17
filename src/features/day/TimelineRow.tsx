// One entry of the day: time, what it was, the details and who logged it.
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { describeAttrs, isCustomKey } from "../../../shared/custom.ts";
import { durationMinutes } from "../../../shared/day.ts";
import type { Entry, Food } from "../../../shared/entries.ts";
import { clock } from "../../../shared/time.ts";
import { trackerOf } from "../../../shared/trackers.ts";
import { Icon } from "../../components/Icon";
import { formatMinutes } from "../../lib/duration";

export function TimelineRow({
  entry,
  title,
  who,
  timezone,
  duplicate,
  onOpen,
  onRemoveDuplicate,
}: {
  entry: Entry;
  title: string;
  who: string;
  timezone: string;
  duplicate: boolean;
  onOpen: () => void;
  /** Absent when this person may not delete it. */
  onRemoveDuplicate?: () => void;
}) {
  const { t } = useTranslation();
  const { attrs } = entry;
  // a tracker from a newer version of the app still gets a row
  const tracker = trackerOf(entry.tracker_key);
  const at = (iso: string) => clock(Date.parse(iso), timezone);
  const time = entry.end_at ? `${at(entry.start_at)}–${at(entry.end_at)}` : at(entry.start_at);

  const value = () => {
    switch (entry.tracker_key) {
      case "meal":
        return typeof attrs.amount === "number" ? t(`fields.amount.${attrs.amount}`) : "";
      case "snack":
        return attrs.kind ? t(`fields.snackKind.${String(attrs.kind)}`) : "";
      case "wake":
        return typeof attrs.mood_on_wake === "number"
          ? t(`fields.moodScale.${attrs.mood_on_wake}`)
          : "";
      case "mood":
        return typeof attrs.score === "number" ? t(`fields.moodScale.${attrs.score}`) : "";
      case "practice":
        return typeof attrs.help === "number" ? t(`care.help.${attrs.help}`) : "";
      case "toilet":
        return attrs.kind ? t(`fields.toiletKind.${String(attrs.kind)}`) : "";
      case "teeth":
        return attrs.when ? t(`fields.teethTime.${String(attrs.when)}`) : "";
      case "health":
        return [
          attrs.kind ? t(`fields.healthKind.${String(attrs.kind)}`) : "",
          typeof attrs.temp_c === "number" ? t("fields.degrees", { n: attrs.temp_c }) : "",
          [attrs.medicine, attrs.dose].filter(Boolean).join(" "),
        ]
          .filter(Boolean)
          .join(" · ");
      case "water":
        return t("fields.glassCount", { count: Number(attrs.glasses ?? 1) });
      default: {
        // a family's own tracker says what its fields hold
        if (tracker && isCustomKey(entry.tracker_key)) {
          return describeAttrs(tracker, attrs, {
            scale: (n) => t(`fields.customScale.${n}`),
            yes: t("app.yes"),
            no: t("app.no"),
          });
        }
        const minutes = durationMinutes(entry);
        return minutes === null ? "" : formatMinutes(t, minutes);
      }
    }
  };
  const details = [
    ((attrs.foods ?? []) as Food[]).map((f) => f.label).join(", "),
    entry.note,
    entry.place && entry.place !== "home"
      ? t(`fields.places.${entry.place}`, { defaultValue: entry.place })
      : "",
  ].filter(Boolean);

  return (
    <li
      className="timeline__item"
      style={{ "--c": tracker?.color ?? "var(--muted)" } as CSSProperties}
    >
      <button type="button" className="timeline__row" onClick={onOpen}>
        <span className="timeline__time">{time}</span>
        <span className="timeline__dot" aria-hidden="true">
          <Icon name={tracker?.icon ?? "timeline"} />
        </span>
        <span className="timeline__text">
          <strong>{[title, value()].filter(Boolean).join(" · ")}</strong>
          {details.length > 0 && <span>{details.join(" · ")}</span>}
          <span className="meta">{t("app.by", { name: who })}</span>
          {entry.sync_state === "rejected" && (
            <span className="timeline__warning">{t("day.rejected")}</span>
          )}
          {duplicate && <span className="timeline__warning">{t("day.duplicate")}</span>}
        </span>
      </button>
      {duplicate && onRemoveDuplicate && (
        <button type="button" className="btn btn--destructive" onClick={onRemoveDuplicate}>
          {t("day.removeDuplicate")}
        </button>
      )}
    </li>
  );
}
