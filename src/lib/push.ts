// Web Push on this device (M13, docs/spec/11): whether it can, whether it does, and turning it
// on or off. The browser is asked only from a tap on "Ναι" or "Ενεργοποίηση".
import { api } from "./api";
import { isStandalone, platform } from "./platform";

export type PushState = "unsupported" | "install-first" | "denied" | "off" | "on";

/** Whose reminders this browser was turned on for: someone else signing in here starts off. */
const OWNER = "cm.push";

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The service worker, if one is there or comes within a few seconds. */
async function worker(): Promise<ServiceWorkerRegistration | undefined> {
  const now = await navigator.serviceWorker.getRegistration();
  if (now?.active) return now;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 5000)),
  ]);
}

async function current(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(userId: string): Promise<PushState> {
  // iPhone and iPad: only a web app on the Home Screen gets push.
  if (platform() !== "other" && !isStandalone()) return "install-first";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = await current();
  if (sub && localStorage.getItem(OWNER) !== userId) {
    await sub.unsubscribe();
    return "off";
  }
  return sub ? "on" : "off";
}

/** What the server needs to reach this browser, and nothing more. */
function sendable(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  return { endpoint: endpoint ?? "", keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" } };
}

function bytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Must run from a tap: iOS refuses to ask otherwise. Resolves to the state it ended in. */
export async function enablePush(userId: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";
  const reg = await worker();
  if (!reg) throw new Error("no service worker");
  const { publicKey } = await api<{ publicKey: string }>("GET", "/api/push/key");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes(publicKey),
    }));
  try {
    await api("POST", "/api/me/push", sendable(sub));
    localStorage.setItem(OWNER, userId);
  } catch (error) {
    await sub.unsubscribe();
    throw error;
  }
  return "on";
}

export async function disablePush(): Promise<void> {
  const sub = await current();
  if (!sub) return;
  await api("DELETE", "/api/me/push", { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/**
 * The server forgets a subscription with the session it came from, or when the push service
 * says it is gone; telling it again (same person, same session) puts it back.
 */
export async function refreshPush(userId: string): Promise<void> {
  if (!supported() || localStorage.getItem(OWNER) !== userId) return;
  const sub = await current();
  if (sub) await api("POST", "/api/me/push", sendable(sub));
}

/** Signed out: this browser stops getting anyone's reminders. The server already dropped it. */
export async function dropPush(): Promise<void> {
  localStorage.removeItem(OWNER);
  if (!supported()) return;
  await (await current())?.unsubscribe();
}
