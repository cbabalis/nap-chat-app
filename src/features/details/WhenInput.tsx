import { useState } from "react";
import { useTranslation } from "react-i18next";
import { clock, instant, local, toMinutes } from "../../../shared/time.ts";
import { Chips } from "../../components/Chips";
import { ClockPicker } from "../../components/ClockPicker";

type Preset = "0" | "10" | "30" | "60" | "other" | "";
const FUTURE_SLACK = 10 * 60_000;

/** When it happened. Times more than 10 minutes ahead are read as yesterday's. */
export function WhenInput({
  value,
  timezone,
  onChange,
  pickFirst = false,
}: {
  value: string;
  timezone: string;
  onChange: (iso: string) => void;
  /** An entry added afterwards starts with the time to set, not "now". */
  pickFirst?: boolean;
}) {
  const { t } = useTranslation();
  const [preset, setPreset] = useState<Preset>(pickFirst ? "other" : "");
  const [openedAt] = useState(() => Date.now());
  const ms = Date.parse(value);
  const date = local(ms, timezone).date;

  function pick(next: Preset) {
    setPreset(next);
    if (next !== "other") onChange(new Date(Date.now() - Number(next) * 60_000).toISOString());
  }
  function set(day: string, time: string) {
    const at = instant(day, toMinutes(time), timezone);
    const limit = Date.now() + FUTURE_SLACK;
    onChange(new Date(at > limit ? at - 86_400_000 : at).toISOString());
  }

  return (
    <div className="stack">
      <Chips<Preset>
        legend={`${t("fields.when")} · ${clock(ms, timezone)}`}
        value={preset}
        onChange={pick}
        options={[
          { value: "0", label: t("fields.now") },
          { value: "10", label: t("fields.minAgo", { n: 10 }) },
          { value: "30", label: t("fields.minAgo", { n: 30 }) },
          { value: "60", label: t("fields.hourAgo") },
          { value: "other", label: t("fields.pickTime") },
        ]}
      />
      {preset === "other" && (
        <div className="row">
          <ClockPicker
            label={t("fields.time")}
            value={clock(ms, timezone)}
            onChange={(time) => set(date, time)}
          />
          {openedAt - ms > 12 * 3_600_000 && (
            <label className="field">
              {t("fields.date")}
              <input
                type="date"
                value={date}
                max={local(openedAt, timezone).date}
                onChange={(e) => e.target.value && set(e.target.value, clock(ms, timezone))}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
