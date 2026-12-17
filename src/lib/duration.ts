import type { TFunction } from "i18next";

/** "9ώ 50′", "25′". */
export function formatMinutes(t: TFunction, minutes: number): string {
  const h = Math.floor(minutes / 60);
  return t(h ? "timer.hours" : "timer.minutes", { h, m: minutes % 60 });
}
