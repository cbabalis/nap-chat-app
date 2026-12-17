// The native time input follows the device's locale and may show AM/PM; this is always 24-hour.
const TIMES = Array.from({ length: 24 * 4 }, (_, i) =>
  [Math.floor(i / 4), (i % 4) * 15].map((n) => String(n).padStart(2, "0")).join(":"),
);

export function TimeSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {TIMES.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
    </label>
  );
}
