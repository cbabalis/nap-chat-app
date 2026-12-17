import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type {
  Entry,
  PullResult,
  PushEntry,
  PushResult,
  ServerEntry,
} from "../../shared/entries.ts";
import { ApiError } from "../lib/api";
import { dropCopies, localDb } from "./db";
import { setDayTag } from "./dayTags";
import {
  backoffMs,
  createSync,
  forgetFamily,
  pullFamily,
  pushDayTags,
  pushOutbox,
  type Send,
} from "./engine";
import { createEntry, updateEntry } from "./entries";

const input = {
  family_id: "f",
  child_id: "c",
  logged_by: "u",
  tracker_key: "meal",
  attrs: { amount: 3 },
};
const asServer = (e: PushEntry | Entry, over: Partial<ServerEntry> = {}): ServerEntry => {
  const { sync_state, ...rest } = e as Entry;
  void sync_state;
  return { ...rest, family_id: "f", logged_by: "u", ...over };
};
const sender = (handler: (path: string, payload?: unknown) => unknown) =>
  (async (_method: string, path: string, payload?: unknown) => handler(path, payload)) as Send;
const sent = (payload: unknown) => (payload as { entries: PushEntry[] }).entries;
const never = async () => {
  throw new Error("not gone");
};

describe("pushing the queue", () => {
  it("sends each entry once, without what only the server may set", async () => {
    const db = localDb("push");
    const e = await createEntry(db, input);
    await updateEntry(db, e.id, { attrs: { amount: 1 } });
    let body: PushEntry[] = [];
    await pushOutbox(
      db,
      sender((_path, payload) => {
        body = sent(payload);
        return { applied: body.map((x) => asServer(x)), rejected: [] } satisfies PushResult;
      }),
      never,
    );
    expect(body).toHaveLength(1);
    expect(body[0]).not.toHaveProperty("logged_by");
    expect(body[0]).not.toHaveProperty("family_id");
    expect(await db.outbox.count()).toBe(0);
    expect((await db.entries.get(e.id))!.sync_state).toBe("synced");
  });

  it("keeps a change made while the request was away", async () => {
    const db = localDb("meanwhile");
    const e = await createEntry(db, input);
    await pushOutbox(
      db,
      sender(async (_path, payload) => {
        await updateEntry(db, e.id, { note: "μετά" });
        return { applied: sent(payload).map((x) => asServer(x)), rejected: [] };
      }),
      never,
    );
    expect(await db.entries.get(e.id)).toMatchObject({ note: "μετά", sync_state: "pending" });
    expect(await db.outbox.count()).toBe(1);
  });

  it("goes back to the server's copy, or marks what it does not have", async () => {
    const db = localDb("rejected");
    const known = await createEntry(db, input);
    const unknown = await createEntry(db, input);
    await pushOutbox(
      db,
      sender(() => ({
        applied: [],
        rejected: [
          { id: known.id, reason: "forbidden", current: asServer(known, { note: "αλλού" }) },
          { id: unknown.id, reason: "invalid" },
        ],
      })),
      never,
    );
    expect(await db.entries.get(known.id)).toMatchObject({ note: "αλλού", sync_state: "synced" });
    expect((await db.entries.get(unknown.id))!.sync_state).toBe("rejected");
    expect(await db.outbox.count()).toBe(0);
  });

  it("keeps the queue when the server cannot be reached", async () => {
    const db = localDb("offline");
    await createEntry(db, input);
    const down = sender(() => {
      throw new TypeError("offline");
    });
    await expect(pushOutbox(db, down, never)).rejects.toThrow("offline");
    expect(await db.outbox.count()).toBe(1);
  });

  it("forgets a family it was removed from, counting what was never sent", async () => {
    const db = localDb("removed");
    await createEntry(db, input);
    await createEntry(db, input);
    await db.cache.put({ key: "f/children", value: [] });
    let lost = 0;
    const gone = sender(() => {
      throw new ApiError(404, "not_found");
    });
    await pushOutbox(db, gone, async (id) => {
      lost = await forgetFamily(db, id);
    });
    expect(lost).toBe(2);
    for (const table of [db.entries, db.outbox, db.cache]) expect(await table.count()).toBe(0);
  });

  it("deletes nothing when only the route is missing, as on an older server", async () => {
    const db = localDb("old-server");
    await createEntry(db, input);
    const old = sender((path) => {
      if (path.endsWith("/batch")) throw new ApiError(404, "not_found");
      return {};
    });
    await expect(pushOutbox(db, old, never)).rejects.toThrow("not_found");
    expect(await db.entries.count()).toBe(1);
  });

  it("backs off from one second to a minute", () => {
    expect([1, 2, 3, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 60_000]);
  });
});

describe("running", () => {
  it("sends the entries even when a photo will not go up", async () => {
    const db = localDb("stuck-photo");
    await createEntry(db, input);
    await db.uploads.add({
      family_id: "f",
      child_id: "c",
      entry_id: "none",
      blob: new Blob(["x"]),
    });
    const sync = createSync({
      db,
      families: ["f"],
      send: sender((path, payload) =>
        path.endsWith("/batch")
          ? { applied: sent(payload).map((x) => asServer(x)), rejected: [] }
          : { entries: [], cursor: "2026-01-01T00:00:00.000Z", from: "2025-01-01T00:00:00.000Z" },
      ),
      upload: async () => {
        throw new ApiError(429, "too_many");
      },
      onGone: () => {},
      onFamily: () => {},
      onSignedOut: () => {},
    });
    await sync.run();
    expect(await db.outbox.count()).toBe(0);
    expect(await db.uploads.count()).toBe(1);
  });

  it("tries again at once when asked during a run that then fails", async () => {
    let calls = 0;
    const send = sender(() => {
      if (++calls === 1) throw new TypeError("offline");
      return { entries: [], cursor: "2026-01-01T00:00:00.000Z", from: "2025-01-01T00:00:00.000Z" };
    });
    const sync = createSync({
      db: localDb("running"),
      families: ["f"],
      send,
      onGone: () => {},
      onFamily: () => {},
      onSignedOut: () => {},
    });
    const first = sync.run();
    void sync.run(); // "the connection is back"
    await first;
    expect(calls).toBe(2);
  });
});

describe("pulling", () => {
  it("takes the server's rows, keeps local edits and drops what is too old", async () => {
    const db = localDb("pull");
    const mine = await createEntry(db, input);
    await updateEntry(db, mine.id, { note: "δικό μου" });
    const stale = await createEntry(db, { ...input, start_at: "2000-01-01T00:00:00.000Z" });
    await db.entries.update(stale.id, { sync_state: "synced" });
    const theirs = asServer(mine, { id: "other", place: "school" });
    const paths: string[] = [];
    const send = sender((path) => {
      paths.push(path);
      const older = { ...asServer(mine), note: null, field_clock: {}, place: "school" };
      return {
        entries: [older, theirs],
        day_tags: [],
        cursor: "2026-01-01T00:00:00.000Z",
        from: "2025-01-01T00:00:00.000Z",
      } satisfies PullResult;
    });
    await pullFamily(db, "f", send);
    await pullFamily(db, "f", send);

    expect(await db.entries.get(mine.id)).toMatchObject({
      note: "δικό μου",
      sync_state: "pending",
    });
    expect(await db.entries.get("other")).toMatchObject({ sync_state: "synced", place: "school" });
    expect(await db.entries.get(stale.id)).toBeUndefined();
    expect(paths[1]).toContain("since=2026-01-01");
  });
});

describe("signed out from elsewhere", () => {
  it("keeps only what was never sent", async () => {
    const db = localDb("revoked");
    const sentAlready = await createEntry(db, input);
    await db.entries.update(sentAlready.id, { sync_state: "synced" });
    const waiting = await createEntry(db, input);
    await db.meta.put({ key: "cursor:f", value: "x" });
    await db.cache.put({ key: "family:f", value: {} });
    await dropCopies("revoked");
    expect((await db.entries.toArray()).map((e) => e.id)).toEqual([waiting.id]);
    expect(await db.meta.get("cursor:f")).toBeUndefined();
    expect(await db.cache.count()).toBe(0);
  });
});

describe("day tags", () => {
  const where = { familyId: "f", childId: "c", day: "2026-12-14" };
  const row = (tags: string[]) => ({
    child_id: "c",
    family_id: "f",
    day: "2026-12-14",
    tags,
    updated_at: "2026-12-14T10:00:00.000Z",
  });

  it("shows a tag at once and sends each change in order", async () => {
    const db = localDb("tags-push");
    await setDayTag(db, where, "sick", true);
    await setDayTag(db, where, "travel", true);
    expect((await db.dayTags.get(["c", "2026-12-14"]))!.tags).toEqual(["sick", "travel"]);
    const bodies: unknown[] = [];
    let tags: string[] = [];
    await pushDayTags(
      db,
      sender((path, payload) => {
        expect(path).toBe("/api/families/f/day-tags");
        bodies.push(payload);
        const p = payload as { tag: string };
        tags = [...tags, p.tag];
        return row(tags);
      }),
      never,
    );
    expect(bodies).toEqual([
      { child_id: "c", day: "2026-12-14", tag: "sick", on: true },
      { child_id: "c", day: "2026-12-14", tag: "travel", on: true },
    ]);
    expect(await db.tagQueue.count()).toBe(0);
    expect((await db.dayTags.get(["c", "2026-12-14"]))!.tags).toEqual(["sick", "travel"]);
  });

  it("takes back a change the server turns down", async () => {
    const db = localDb("tags-refused");
    await setDayTag(db, where, "holiday", true);
    await pushDayTags(
      db,
      sender(() => {
        throw new ApiError(403, "forbidden");
      }),
      never,
    );
    expect(await db.tagQueue.count()).toBe(0);
    expect((await db.dayTags.get(["c", "2026-12-14"]))!.tags).toEqual([]);
  });

  it("keeps what is not sent yet on top of what is pulled", async () => {
    const db = localDb("tags-pull");
    await setDayTag(db, where, "sick", false);
    await pullFamily(
      db,
      "f",
      sender(() => ({
        entries: [],
        day_tags: [row(["sick", "holiday"])],
        cursor: "2026-12-14T10:00:00.000Z",
        from: "2026-08-16T00:00:00.000Z",
      })),
    );
    expect((await db.dayTags.get(["c", "2026-12-14"]))!.tags).toEqual(["holiday"]);
    expect(await forgetFamily(db, "f")).toBe(0);
    expect(await db.dayTags.count()).toBe(0);
    expect(await db.tagQueue.count()).toBe(0);
  });
});
