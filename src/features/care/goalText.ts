import type { TFunction } from "i18next";
import type { PlanExercise } from "../../../shared/care.ts";

/** "5 per week", for a list. */
export const freqLine = (t: TFunction, e: Pick<PlanExercise, "freqPer" | "freqTimes">) =>
  t(`care.freqLine.${e.freqPer}`, { count: e.freqTimes });

/** The time an exercise is suggested for, if any. */
export const timeLine = (t: TFunction, e: Pick<PlanExercise, "suggestedTime" | "durationMin">) =>
  [
    e.suggestedTime
      ? /^\d/.test(e.suggestedTime)
        ? e.suggestedTime
        : t(`care.when.${e.suggestedTime}`)
      : "",
    e.durationMin ? t("care.minutes", { count: e.durationMin }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
