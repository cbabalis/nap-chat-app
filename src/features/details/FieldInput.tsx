import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { foodKey, type Food } from "../../../shared/entries.ts";
import { TEMP_RANGE, type FieldDef } from "../../../shared/trackers.ts";
import { Chips } from "../../components/Chips";
import { ClockPicker } from "../../components/ClockPicker";

const DURATIONS = [15, 30, 45, 60];

interface Props {
  field: FieldDef;
  value: unknown;
  onChange: (next: unknown) => void;
  color: string;
  people: { value: string; label: string }[];
  frequent: Food[];
}

export function FieldInput({ field, value, onChange, color, people, frequent }: Props) {
  const { t } = useTranslation();
  const legend = field.label ?? t(field.labelKey);
  const list = Array.isArray(value) ? (value as string[]) : [];
  const toggle = (x: string) =>
    onChange(list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const options = (field.options ?? []).map((o) => ({
    value: o,
    // a family's own field names its choices itself
    label: field.optionLabels?.[o] ?? t(`${field.optionKey}.${o}`),
  }));
  const persons = [
    ...people,
    ...(field.extra ?? []).map((x) => ({ value: x, label: t(`fields.with.${x}`) })),
  ];

  switch (field.type) {
    case "scale5":
      return <Seg5 field={field} value={value} onChange={onChange} color={color} />;
    case "enum":
      return (
        <Chips
          legend={legend}
          options={options}
          value={(value as string) ?? ""}
          onChange={onChange}
        />
      );
    case "multi":
      return <Chips legend={legend} options={options} value={list} onChange={toggle} />;
    case "people":
      return field.multiple ? (
        <Chips legend={legend} options={persons} value={list} onChange={toggle} />
      ) : (
        <Chips
          legend={legend}
          options={persons}
          value={(value as string) ?? ""}
          onChange={onChange}
        />
      );
    case "duration":
      return (
        <Chips
          legend={legend}
          options={DURATIONS.map((n) => ({
            value: String(n),
            label: t("fields.minutes", { n }),
          }))}
          value={String(value ?? "")}
          onChange={(v) => onChange(Number(v))}
        />
      );
    case "number": {
      const n = typeof value === "number" ? value : 0;
      const max = field.max ?? 20;
      // a count that starts at one (glasses of water) never goes to nothing; a family's own may
      const min = field.max && field.label === undefined ? 1 : 0;
      return (
        <fieldset className="stepper">
          <legend>{legend}</legend>
          <button type="button" className="chip" onClick={() => onChange(Math.max(min, n - 1))}>
            −
          </button>
          <output>{n}</output>
          <button type="button" className="chip" onClick={() => onChange(Math.min(max, n + 1))}>
            +
          </button>
        </fieldset>
      );
    }
    case "text":
      return (
        <TextField
          legend={legend}
          value={value}
          onChange={onChange}
          maxLength={field.maxLength ?? 40}
        />
      );
    case "yesno":
      return (
        <Chips
          legend={legend}
          options={[
            { value: "yes", label: t("app.yes") },
            { value: "no", label: t("app.no") },
          ]}
          value={value === true ? "yes" : value === false ? "no" : ""}
          // touching the chosen one again takes it back
          onChange={(v) =>
            onChange(v === "yes" ? (value === true ? null : true) : value === false ? null : false)
          }
        />
      );
    case "temp":
      return <Temperature legend={legend} value={value} onChange={onChange} />;
    case "time":
      return (
        <ClockPicker label={legend} value={(value as string) ?? ""} onChange={onChange} optional />
      );
    case "foods":
      return (
        <Foods
          legend={legend}
          value={(value as Food[]) ?? []}
          onChange={onChange}
          frequent={frequent}
        />
      );
  }
}

/** Saved when the field is left or Enter is pressed, not on every letter. */
function TextField({
  legend,
  value,
  onChange,
  maxLength,
}: {
  legend: string;
  value: unknown;
  onChange: (next: unknown) => void;
  maxLength: number;
}) {
  const [text, setText] = useState(typeof value === "string" ? value : "");
  const commit = () => {
    const tidy = text.trim().replace(/\s+/g, " ");
    if (tidy !== (value ?? "")) onChange(tidy || null);
  };
  return (
    <label className="field">
      {legend}
      <input
        maxLength={maxLength}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
    </label>
  );
}

/** °C with one decimal; a comma works as well as a point. */
function Temperature({
  legend,
  value,
  onChange,
}: {
  legend: string;
  value: unknown;
  onChange: (next: unknown) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  const [bad, setBad] = useState(false);
  const commit = () => {
    if (!text.trim()) {
      setBad(false);
      if (value !== undefined && value !== null) onChange(null);
      return;
    }
    const n = Math.round(Number(text.replace(",", ".")) * 10) / 10;
    const ok = Number.isFinite(n) && n >= TEMP_RANGE.min && n <= TEMP_RANGE.max;
    setBad(!ok);
    if (ok && n !== value) onChange(n);
  };
  return (
    <label className="field">
      {legend}
      <input
        inputMode="decimal"
        placeholder={t("fields.temperatureHint")}
        maxLength={5}
        value={text}
        aria-invalid={bad}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
      {bad && (
        <span className="error" role="alert">
          {t("fields.temperatureRange", TEMP_RANGE)}
        </span>
      )}
    </label>
  );
}

function Seg5({
  field,
  value,
  onChange,
  color,
}: Pick<Props, "field" | "value" | "onChange" | "color">) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <fieldset className="seg5">
      <legend>{field.label ?? t(field.labelKey)}</legend>
      {[4, 3, 2, 1, 0].map((n) => (
        <label key={n} style={value === n ? { background: color } : undefined}>
          <input type="radio" name={name} checked={value === n} onChange={() => onChange(n)} />
          {t(`${field.scaleKey}.${n}`)}
        </label>
      ))}
    </fieldset>
  );
}

function Foods({
  legend,
  value,
  onChange,
  frequent,
}: {
  legend: string;
  value: Food[];
  onChange: (next: Food[]) => void;
  frequent: Food[];
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [text, setText] = useState("");
  const all = [...frequent, ...value.filter((v) => !frequent.some((f) => f.key === v.key))];
  const has = (key: string) => value.some((v) => v.key === key);

  function add() {
    const label = text.trim().replace(/\s+/g, " ").slice(0, 40);
    const key = foodKey(label);
    if (key && !has(key) && value.length < 20) {
      onChange([...value, all.find((f) => f.key === key) ?? { key, label }]);
    }
    setText("");
  }

  return (
    <div className="stack">
      <Chips
        legend={legend}
        options={all.map((f) => ({ value: f.key, label: f.label }))}
        value={value.map((v) => v.key)}
        onChange={(key) =>
          onChange(
            has(key)
              ? value.filter((v) => v.key !== key)
              : [...value, all.find((f) => f.key === key)!],
          )
        }
      />
      <div className="addfood">
        <input
          aria-label={t("fields.addFood")}
          placeholder={t("fields.addFood")}
          list={listId}
          maxLength={40}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
        />
        <datalist id={listId}>
          {all.map((f) => (
            <option key={f.key} value={f.label} />
          ))}
        </datalist>
        <button type="button" className="btn btn--secondary" onClick={add}>
          {t("fields.add")}
        </button>
      </div>
    </div>
  );
}
