import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { daySummary } from "../../../shared/day.ts";
import { formatMinutes } from "../../lib/duration";

export function DaySummary({ summary }: { summary: ReturnType<typeof daySummary> }) {
  const { t } = useTranslation();
  const rows = [
    [t("day.sleepTotal"), summary.sleep === null ? "–" : formatMinutes(t, summary.sleep), "sleep"],
    [t("day.mealsLabel"), `${summary.meals}/${summary.mealsDue}`, "meal"],
    [t("day.snacks"), String(summary.snacks), "snack"],
    [t("day.activity"), formatMinutes(t, summary.activity), "activity"],
    [t("day.screen"), formatMinutes(t, summary.screen), "toilet"],
  ];
  return (
    <section className="card" aria-label={t("day.summary")}>
      <h2>{t("day.summary")}</h2>
      <dl className="summary">
        {rows.map(([label, value, colour]) => (
          <div key={label} style={{ "--c": `var(--t-${colour})` } as CSSProperties}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
