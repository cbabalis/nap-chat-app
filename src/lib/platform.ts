// What the browser can do here. Platform differences stay in this file (docs/spec/11).
import { useSyncExternalStore } from "react";

export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export type Platform = "ios-safari" | "ios-other" | "other";

export function platformOf(userAgent: string, touchPoints: number): Platform {
  // iPadOS says it is a Mac, but Macs have no touch screen.
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (!ios) return "other";
  return /CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram/.test(userAgent)
    ? "ios-other"
    : "ios-safari";
}
export const platform = () => platformOf(navigator.userAgent, navigator.maxTouchPoints);

/** Android and desktop Chromium offer an install prompt, once, early: it is kept for later. */
interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}
let prompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  prompt = e as InstallPrompt;
  changed();
});
window.addEventListener("appinstalled", () => {
  prompt = null;
  changed();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useCanInstall = () => useSyncExternalStore(subscribe, () => prompt !== null);

export async function install() {
  const p = prompt;
  prompt = null;
  changed();
  await p?.prompt();
}

const connection = (l: () => void) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};
export const useOnline = () => useSyncExternalStore(connection, () => navigator.onLine);

/** SEC-27: only a home-screen shortcut, inside the installed app, may save without a tap. */
export const shortcutMayLog = (source: string | null, standalone: boolean) =>
  standalone && source === "shortcut";
