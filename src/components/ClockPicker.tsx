// Hour and minute lists: always 24-hour, unlike the native time input.
import { useTranslation } from "react-i18next";
import { hhmm, toMinutes } from "../../shared/time.ts";

const range = (n: number) => Array.from({ length: n }, (_, i) => String(i).padStart(2, "0"));

export function ClockPicker({
  label,
  value,
  onChange,
  optional = false,
}: {
  label: string;
  /** "HH:MM", or "" when not set (only if optional). */
  value: string;
  onChange: (next: string) => void;
  optional?: boolean;
}) {
  const { t } = useTranslation();
  const [h, m] = value ? value.split(":") : ["", ""];
  const set = (hour: string, minute: string) =>
    onChange(hour === "" ? "" : hhmm(toMinutes(`${hour}:${minute || "00"}`)));
  return (
    <fieldset className="clock">
      <legend>{label}</legend>
      <select
        aria-label={`${label}: ${t("fields.hour")}`}
        value={h}
        onChange={(e) => set(e.target.value, m!)}
      >
        {optional && <option value="">–</option>}
        {range(24).map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      :
      <select
        aria-label={`${label}: ${t("fields.minute")}`}
        value={m}
        disabled={h === ""}
        onChange={(e) => set(h!, e.target.value)}
      >
        {optional && <option value="">–</option>}
        {range(60).map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </fieldset>
  );
}
