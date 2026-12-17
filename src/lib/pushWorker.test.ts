// @vitest-environment node
// public/push-sw.js, run in a stand-in for the service worker: what a push shows, and where a
// tap on it goes (never another site).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

function worker(windows: { url: string }[] = []) {
  const handlers: Record<string, Handler> = {};
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const navigated: string[] = [];
  const waits: Promise<unknown>[] = [];
  const self = {
    location: { origin: "https://nap-chat.example" },
    addEventListener: (name: string, h: Handler) => (handlers[name] = h),
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) =>
        void shown.push({ title, options }),
    },
    clients: {
      matchAll: async () =>
        windows.map((w) => ({
          url: w.url,
          focus: async function () {
            return this;
          },
          navigate: async (path: string) => void navigated.push(path),
        })),
      openWindow: async (path: string) => void opened.push(path),
    },
  };
  runInNewContext(readFileSync("public/push-sw.js", "utf8"), { self, URL });
  const fire = async (name: string, event: Record<string, unknown>) => {
    handlers[name]!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  const push = (data: unknown) =>
    fire("push", {
      data:
        data === undefined
          ? null
          : {
              json: () => (typeof data === "string" ? JSON.parse(data) : data),
            },
    });
  const tap = (url: unknown) =>
    fire("notificationclick", { notification: { data: { url }, close: () => {} } });
  return { shown, opened, navigated, push, tap };
}

describe("the push service worker", () => {
  it("shows the reminder's text, with its tag, and remembers only a path", async () => {
    const w = worker();
    await w.push({ title: "Nap Chat", body: "Νίκος: ξύπνησε;", url: "/?x=1", tag: "sleep" });
    expect(w.shown).toEqual([
      {
        title: "Nap Chat",
        options: expect.objectContaining({
          body: "Νίκος: ξύπνησε;",
          tag: "sleep",
          data: { url: "/?x=1" },
        }),
      },
    ]);
  });

  it("still shows something for an empty or broken push (iOS requires it)", async () => {
    const w = worker();
    await w.push(undefined);
    await w.push("{not json");
    expect(w.shown.map((s) => s.title)).toEqual(["Nap Chat", "Nap Chat"]);
  });

  it("never sends a tap to another site", async () => {
    const w = worker();
    await w.push({ title: "x", body: "y", url: "https://evil.example/steal" });
    expect(w.shown[0]!.options.data).toEqual({ url: "/" });
    await w.tap("https://evil.example/steal");
    await w.tap("//evil.example/x");
    expect(w.opened).toEqual(["/", "/"]);
  });

  it("brings an open window forward instead of opening another", async () => {
    const w = worker([{ url: "https://nap-chat.example/day" }]);
    await w.tap("/");
    expect(w.opened).toEqual([]);
    expect(w.navigated).toEqual(["/"]);
  });
});
