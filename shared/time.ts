// Wall-clock time in the family's time zone. Everything stored is UTC; only display and day
// boundaries go through here.
import { TZDate } from "@date-fns/tz";

export interface LocalTime {
  /** "YYYY-MM-DD" */
  date: string;
  /** Minutes after local midnight. */
  minutes: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function local(ms: number, timezone: string): LocalTime {
  const d = new TZDate(ms, timezone);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    minutes: d.getHours() * 60 + d.getMinutes(),
  };
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
export const clock = (ms: number, timezone: string) => hhmm(local(ms, timezone).minutes);

/** The instant of a local date and time. */
export function instant(date: string, minutes: number, timezone: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, timezone).getTime();
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** ISO weekday, Monday = 1. */
export const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
