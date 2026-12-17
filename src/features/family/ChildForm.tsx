// Name, birth date and school hours: the same form in onboarding and in the child's settings.
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ChildInput } from "../../../shared/schemas.ts";
import { Chips } from "../../components/Chips";
import { TimeSelect } from "../../components/TimeSelect";

type SchoolType = "kindergarten" | "daycare" | "home";
type Day = "1" | "2" | "3" | "4" | "5" | "6" | "7";
const DAYS: Day[] = ["1", "2", "3", "4", "5", "6", "7"];

export function ChildForm({
  initial,
  submitLabel,
  onSubmit,
  disabled,
  children,
}: {
  initial?: ChildInput | null;
  submitLabel: string;
  onSubmit: (child: ChildInput) => void;
  disabled?: boolean;
  /** Messages to show above the button. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? "");
  const [birthDate, setBirthDate] = useState(initial?.birthDate ?? "");
  const [type, setType] = useState<SchoolType>(initial?.school?.type ?? "kindergarten");
  const [days, setDays] = useState<Day[]>(
    initial?.school?.days?.map((d) => String(d) as Day) ?? ["1", "2", "3", "4", "5"],
  );
  const [start, setStart] = useState(initial?.school?.start ?? "08:30");
  const [end, setEnd] = useState(initial?.school?.end ?? "13:00");

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      birthDate: birthDate || null,
      school: type === "home" ? { type } : { type, days: days.map(Number).sort(), start, end },
    });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("onboarding.childName")}
        <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        {t("onboarding.birthDate")}
        <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
      </label>
      <Chips<SchoolType>
        legend={t("onboarding.whereWeekdays")}
        value={type}
        onChange={setType}
        options={(["kindergarten", "daycare", "home"] as const).map((v) => ({
          value: v,
          label: t(`onboarding.${v}`),
        }))}
      />
      {type !== "home" && (
        <>
          <Chips<Day>
            className="chips--week"
            legend={t("onboarding.schoolDays")}
            value={days}
            onChange={(d) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
            options={DAYS.map((d) => ({ value: d, label: t(`onboarding.weekdays.${d}`) }))}
          />
          <div className="row">
            <TimeSelect label={t("onboarding.from")} value={start} onChange={setStart} />
            <TimeSelect label={t("onboarding.to")} value={end} onChange={setEnd} />
          </div>
          <p className="meta">{t("onboarding.schoolHoursHint")}</p>
        </>
      )}
      {children}
      <button className="btn" disabled={disabled || !name.trim()}>
        {submitLabel}
      </button>
    </form>
  );
}
