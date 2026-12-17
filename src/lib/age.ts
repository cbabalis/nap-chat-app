import type { Child } from "../../shared/api.ts";

/** Whole years, or null without a birth date. */
export const ageOf = (child: Child, now: number) =>
  child.birthDate ? Math.floor((now - Date.parse(child.birthDate)) / (365.25 * 86_400_000)) : null;
