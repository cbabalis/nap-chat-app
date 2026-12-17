// What is logged for this child, and in which order it appears on Today. Saved at once.
import { useTranslation } from "react-i18next";
import type { ChildTrackersInput } from "../../../../shared/schemas.ts";
import { trackerName, trackerOf } from "../../../../shared/trackers.ts";
import { MoveButtons } from "./MoveButtons";
import { move } from "./order";

export function TrackerSettings({
  trackers,
  disabled,
  onChange,
}: {
  trackers: { key: string; enabled: boolean }[];
  disabled: boolean;
  onChange: (next: ChildTrackersInput["trackers"]) => void;
}) {
  const { t } = useTranslation();
  const list = trackers;
  return (
    <section className="stack" aria-label={t("child.trackers")}>
      <h2>{t("child.trackers")}</h2>
      <ul className="list">
        {list.map((x, i) => {
          const name = trackerName(t, trackerOf(x.key)).replace(/­/g, "");
          return (
            <li key={x.key} className="card">
              <label className="check">
                <input
                  type="checkbox"
                  checked={x.enabled}
                  disabled={disabled}
                  onChange={() =>
                    onChange(list.map((y) => (y === x ? { ...y, enabled: !y.enabled } : y)))
                  }
                />
                {name}
              </label>
              <MoveButtons
                name={name}
                first={disabled || i === 0}
                last={disabled || i === list.length - 1}
                onMove={(by) => onChange(move(list, i, by))}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
