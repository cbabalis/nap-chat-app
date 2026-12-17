// The meals of the day: their names, times, weekdays and order. Hidden ones keep their past.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MealSlot } from "../../../../shared/trackers.ts";
import { Chips } from "../../../components/Chips";
import { ClockPicker } from "../../../components/ClockPicker";
import { slotName } from "../../today/tiles";
import { MoveButtons } from "./MoveButtons";
import { move } from "./order";

type Day = "1" | "2" | "3" | "4" | "5" | "6" | "7";
const DAYS: Day[] = ["1", "2", "3", "4", "5", "6", "7"];

export function MealSettings({
  initial,
  busy,
  onSave,
}: {
  initial: MealSlot[];
  busy: boolean;
  onSave: (slots: MealSlot[]) => void;
}) {
  const { t } = useTranslation();
  const [slots, setSlots] = useState(initial);
  const set = (i: number, change: Partial<MealSlot>) =>
    setSlots((all) => all.map((s, j) => (i === j ? { ...s, ...change } : s)));
  const valid = slots.every((s) => s.label !== "" && s.time);

  return (
    <section className="stack" aria-label={t("child.meals")}>
      <h2>{t("child.meals")}</h2>
      <ul className="list">
        {slots.map((s, i) => {
          const name = slotName(t, s).replace(/­/g, "") || t("child.newMeal");
          return (
            <li key={s.key}>
              <fieldset className="card stack" aria-label={name}>
                <label className="field">
                  {t("child.mealName")}
                  <input
                    maxLength={40}
                    value={s.label ?? name}
                    onChange={(e) => set(i, { label: e.target.value })}
                  />
                </label>
                <ClockPicker
                  label={t("fields.time")}
                  value={s.time}
                  onChange={(time) => set(i, { time })}
                />
                <Chips<Day>
                  legend={t("onboarding.schoolDays")}
                  value={s.days.map((d) => String(d) as Day)}
                  onChange={(d) => {
                    const day = Number(d);
                    set(i, {
                      days: s.days.includes(day)
                        ? s.days.filter((x) => x !== day)
                        : [...s.days, day].sort(),
                    });
                  }}
                  options={DAYS.map((d) => ({ value: d, label: t(`onboarding.weekdays.${d}`) }))}
                  className="chips--week"
                />
                <div className="row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!s.hidden}
                      onChange={() => set(i, { hidden: !s.hidden })}
                    />
                    {t("child.shown")}
                  </label>
                  <MoveButtons
                    name={name}
                    first={i === 0}
                    last={i === slots.length - 1}
                    onMove={(by) => setSlots(move(slots, i, by))}
                  />
                </div>
              </fieldset>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="btn btn--secondary"
        disabled={slots.length >= 12}
        onClick={() =>
          setSlots([
            ...slots,
            {
              key: `own_${Date.now().toString(36)}`,
              label: "",
              time: "16:00",
              days: [1, 2, 3, 4, 5, 6, 7],
              icon: "plate",
            },
          ])
        }
      >
        {t("child.addMeal")}
      </button>
      <button type="button" className="btn" disabled={busy || !valid} onClick={() => onSave(slots)}>
        {t("child.saveMeals")}
      </button>
    </section>
  );
}
