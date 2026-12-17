// "After 3 days of use" (docs/spec/11): the distinct days Today was opened, the first few only.
export const ASK_AFTER_DAYS = 3;

export function withDay(seen: unknown, today: string): string[] {
  const days = Array.isArray(seen) ? seen.filter((d): d is string => typeof d === "string") : [];
  return days.includes(today) || days.length >= ASK_AFTER_DAYS
    ? days.slice(0, ASK_AFTER_DAYS)
    : [...days, today];
}

export const readyToAsk = (days: string[]) => days.length >= ASK_AFTER_DAYS;
