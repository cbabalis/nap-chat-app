// What this device prefers. Nothing here leaves it.
import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark";
interface Prefs {
  /** Open the details sheet after every tap (docs/spec/05). */
  autoDetails: boolean;
  theme: Theme;
}

const KEY = "cm.prefs";
const DEFAULTS: Prefs = { autoDetails: true, theme: "auto" };
const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}
let current = read();

export function setPrefs(change: Partial<Prefs>) {
  current = { ...current, ...change };
  localStorage.setItem(KEY, JSON.stringify(current));
  for (const l of listeners) l();
}

export const usePrefs = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );

/** docs/spec/08: dark by itself in the evening, unless the person chose light. */
export function themeAt(choice: Theme, hour: number): "light" | "dark" | null {
  if (choice !== "auto") return choice;
  return hour >= 20 || hour < 6 ? "dark" : null;
}
