// Keeps the device and the server in step (docs/spec/06): send what is queued, then pull what
// changed. Everything is written locally first; this only ever runs afterwards.
import { liveQuery } from "dexie";
import type { Entry, PullResult, PushEntry, PushResult } from "../../shared/entries.ts";
import { merge } from "../../shared/merge.ts";
import { api, ApiError, uploadPhoto } from "../lib/api";
import type { LocalDb } from "./db";
import { withTag, type DayTags } from "../../shared/dayTags.ts";
import { putServerTags } from "./dayTags";
import { updateEntry } from "./entries";

export type Send = typeof api;

const BATCH = 50;
/** Under the server's 64 KB limit on a request body. */
const BATCH_BYTES = 48_000;
const POLL_MS = 30_000;
const SIGNAL_DELAY_MS = 100;

export const backoffMs = (failures: number) => Math.min(60_000, 1000 * 2 ** (failures - 1));

const isNotFound = (e: unknown) =>
  e instanceof ApiError && e.status === 404 && e.message === "not_found";

/**
 * The server no longer knows us as a member. Asked about the family itself before believing it:
 * forgetting deletes data, and an older server answers 404 just for not having the route.
 */
async function isGone(error: unknown, familyId: string, send: Send): Promise<boolean> {
  if (!isNotFound(error)) return false;
  try {
    await send("GET", `/api/families/${familyId}`);
    return false;
  } catch (again) {
    if (isNotFound(again)) return true;
    throw again;
  }
}

const cursorKey = (familyId: string) => `cursor:${familyId}`;
const RENAMES = "renames";

interface Cursor {
  cursor: string;
  from: string;
}
interface Rename {
  familyId: string;
  from: string;
  to: string;
}

const toPush = (e: Entry): PushEntry => ({
  id: e.id,
  child_id: e.child_id,
  tracker_key: e.tracker_key,
  slot_key: e.slot_key,
  start_at: e.start_at,
  end_at: e.end_at,
  attrs: e.attrs,
  place: e.place,
  note: e.note,
  deleted_at: e.deleted_at,
  photo_id: e.photo_id,
  field_clock: e.field_clock,
});

function batches(entries: Entry[]): Entry[][] {
  const out: Entry[][] = [];
  let size = 0;
  for (const e of entries) {
    const bytes = new TextEncoder().encode(JSON.stringify(toPush(e))).length + 1;
    if (!out.length || out.at(-1)!.length >= BATCH || size + bytes > BATCH_BYTES) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(e);
    size += bytes;
  }
  return out;
}

/** `upTo`: the last queued change of each entry that was part of what was sent. */
type Upload = typeof uploadPhoto;

/**
 * Once a photo is on the server, its entry is changed to name it, and that change
 * goes out with the queue. The server picks the photo's id, not the device.
 */
export async function pushUploads(
  db: LocalDb,
  upload: Upload,
  send: Send,
  gone: (familyId: string) => Promise<void>,
) {
  for (const row of await db.uploads.toArray()) {
    let photoId: string | undefined;
    try {
      photoId = await upload(row.family_id, row.child_id, row.blob);
    } catch (error) {
      if (await isGone(error, row.family_id, send)) {
        await gone(row.family_id);
        continue;
      }
      // Refused for good is dropped; anything else is tried again.
      if (!(error instanceof ApiError && [400, 403, 404, 413, 415].includes(error.status))) {
        throw error;
      }
    }
    await db.transaction("rw", db.uploads, db.entries, db.outbox, async () => {
      // Replaced or taken off while it was on its way: the newer choice stands.
      const now = await db.uploads.get(row.entry_id);
      if (!now || now.blob.size !== row.blob.size) return;
      await db.uploads.delete(row.entry_id);
      if (photoId) await updateEntry(db, row.entry_id, { photo_id: photoId });
    });
  }
}

async function applyPush(db: LocalDb, result: PushResult, upTo: Map<string, number>) {
  await db.transaction("rw", db.entries, db.outbox, async () => {
    /** Takes what was sent off the queue; true if it was changed again meanwhile. */
    const settle = async (id: string) => {
      await db.outbox
        .where("entry_id")
        .equals(id)
        .filter((r) => r.seq! <= upTo.get(id)!)
        .delete();
      return (await db.outbox.where("entry_id").equals(id).count()) > 0;
    };
    for (const server of result.applied) {
      const later = await settle(server.id);
      const local = await db.entries.get(server.id);
      await db.entries.put(
        later && local
          ? { ...merge<Entry>({ ...server, sync_state: "pending" }, local).result }
          : { ...server, sync_state: "synced" },
      );
    }
    for (const r of result.rejected) {
      if (await settle(r.id)) continue;
      // Go back to what the server has; with nothing there, mark it for the person to see.
      if (r.current) await db.entries.put({ ...r.current, sync_state: "synced" });
      else await db.entries.update(r.id, { sync_state: "rejected" });
    }
  });
}

export async function pushOutbox(
  db: LocalDb,
  send: Send,
  gone: (familyId: string) => Promise<void>,
) {
  const rows = await db.outbox.orderBy("seq").toArray();
  const upTo = new Map(rows.map((r) => [r.entry_id, r.seq!]));
  const found = await db.entries.bulkGet([...upTo.keys()]);
  const families = new Map<string, Entry[]>();
  for (const [i, id] of [...upTo.keys()].entries()) {
    const entry = found[i];
    if (!entry) await db.outbox.where("entry_id").equals(id).delete();
    else families.set(entry.family_id, [...(families.get(entry.family_id) ?? []), entry]);
  }
  for (const [familyId, entries] of families) {
    for (const batch of batches(entries)) {
      let result: PushResult;
      try {
        result = await send<PushResult>("POST", `/api/families/${familyId}/entries/batch`, {
          entries: batch.map(toPush),
        });
      } catch (error) {
        if (!(await isGone(error, familyId, send))) throw error;
        await gone(familyId);
        break;
      }
      await applyPush(db, result, upTo);
    }
  }
}

export async function pullFamily(db: LocalDb, familyId: string, send: Send) {
  const saved = (await db.meta.get(cursorKey(familyId)))?.value as Cursor | undefined;
  const get = (since?: string) =>
    send<PullResult>(
      "GET",
      `/api/families/${familyId}/entries${since ? `?since=${encodeURIComponent(since)}` : ""}`,
    );
  let result = await get(saved?.cursor);
  // The window now reaches further back than before: fetch it whole.
  if (saved && result.from < saved.from) result = await get();

  await db.transaction("rw", [db.entries, db.meta, db.dayTags, db.tagQueue], async () => {
    // An older server sends none.
    await putServerTags(db, result.day_tags ?? []);
    for (const server of result.entries) {
      const local = await db.entries.get(server.id);
      await db.entries.put(
        local?.sync_state === "pending"
          ? merge<Entry>({ ...server, sync_state: "pending" }, local).result
          : { ...server, sync_state: "synced" },
      );
    }
    await db.entries
      .where("family_id")
      .equals(familyId)
      .filter((e) => e.sync_state === "synced" && e.start_at < result.from)
      .delete();
    const value: Cursor = { cursor: result.cursor, from: result.from };
    await db.meta.put({ key: cursorKey(familyId), value });
  });
}

const renames = async (db: LocalDb) =>
  ((await db.meta.get(RENAMES))?.value as Rename[] | undefined) ?? [];

/** For the entries this device no longer holds; sent after the queue. */
export async function queueRename(db: LocalDb, rename: Rename) {
  await db.transaction("rw", db.meta, async () => {
    await db.meta.put({ key: RENAMES, value: [...(await renames(db)), rename] });
  });
}

async function pushRenames(db: LocalDb, send: Send) {
  for (const r of await renames(db)) {
    try {
      await send("POST", `/api/families/${r.familyId}/activities/rename`, {
        from: r.from,
        to: r.to,
      });
    } catch (error) {
      // Refused for good is done with; anything else is tried again.
      if (!(error instanceof ApiError && [400, 403, 404].includes(error.status))) throw error;
    }
    await db.transaction("rw", db.meta, async () => {
      const [, ...rest] = await renames(db);
      await db.meta.put({ key: RENAMES, value: rest });
    });
  }
}

/** Day tag changes, oldest first; each answer is what the server now has for that day. */
export async function pushDayTags(
  db: LocalDb,
  send: Send,
  gone: (familyId: string) => Promise<void>,
) {
  for (const row of await db.tagQueue.orderBy("seq").toArray()) {
    // Forgotten while this ran.
    if (!(await db.tagQueue.get(row.seq!))) continue;
    let server: DayTags | undefined;
    try {
      server = await send<DayTags>("POST", `/api/families/${row.family_id}/day-tags`, {
        child_id: row.child_id,
        day: row.day,
        tag: row.tag,
        on: row.on,
      });
    } catch (error) {
      if (await isGone(error, row.family_id, send)) {
        await gone(row.family_id);
        continue;
      }
      // Refused for good is dropped; anything else is tried again.
      if (!(error instanceof ApiError && [400, 403, 404].includes(error.status))) throw error;
    }
    await db.transaction("rw", [db.tagQueue, db.dayTags], async () => {
      await db.tagQueue.delete(row.seq!);
      if (server) return putServerTags(db, [server]);
      // Turned down: take the change back here too.
      const local = await db.dayTags.get([row.child_id, row.day]);
      if (local) await db.dayTags.put({ ...local, tags: withTag(local.tags, row.tag, !row.on) });
    });
  }
}

/** SEC-14: access taken away means this device's copy goes. Returns how many never got sent. */
export async function forgetFamily(db: LocalDb, familyId: string): Promise<number> {
  const tables = [db.entries, db.outbox, db.meta, db.cache, db.uploads, db.dayTags, db.tagQueue];
  return db.transaction("rw", tables, async () => {
    await db.uploads.where("family_id").equals(familyId).delete();
    await db.dayTags.where("family_id").equals(familyId).delete();
    await db.tagQueue.where("family_id").equals(familyId).delete();
    const ids = await db.entries.where("family_id").equals(familyId).primaryKeys();
    const queued = await db.outbox.where("entry_id").anyOf(ids).toArray();
    await db.outbox.where("entry_id").anyOf(ids).delete();
    await db.entries.bulkDelete(ids);
    await db.meta.delete(cursorKey(familyId));
    await db.meta.put({
      key: RENAMES,
      value: (await renames(db)).filter((r) => r.familyId !== familyId),
    });
    await db.cache.where("key").startsWith(`${familyId}/`).delete();
    return new Set(queued.map((r) => r.entry_id)).size;
  });
}

/** Those the person belongs to, and any this device still holds something of. */
async function knownFamilies(db: LocalDb, mine: string[]): Promise<string[]> {
  const cursors = await db.meta.where("key").startsWith("cursor:").primaryKeys();
  return [...new Set([...mine, ...cursors.map((k) => String(k).slice("cursor:".length))])];
}

export interface SyncOptions {
  db: LocalDb;
  families: string[];
  send?: Send;
  upload?: Upload;
  onGone: (familyId: string, lost: number) => void;
  /** Members, children or invites changed. */
  onFamily: (familyId: string) => void;
  /** Someone opened or closed the family (docs/spec/06): nothing to pull. */
  onPresence?: (familyId: string) => void;
  onSignedOut: () => void;
}

export function createSync(options: SyncOptions) {
  const { db, families, send = api, upload = uploadPhoto } = options;
  let running: Promise<void> | null = null;
  let again = false;
  let failures = 0;
  let retry: number | undefined;
  let stopped = false;

  const gone = async (familyId: string) => {
    options.onGone(familyId, await forgetFamily(db, familyId));
  };

  async function cycle() {
    await pushOutbox(db, send, gone);
    await pushRenames(db, send);
    await pushDayTags(db, send, gone);
    for (const familyId of await knownFamilies(db, families)) {
      try {
        await pullFamily(db, familyId, send);
      } catch (error) {
        if (!(await isGone(error, familyId, send))) throw error;
        await gone(familyId);
      }
    }
    // Last, so that a photo that will not go up never holds back the entries. Its entry's
    // change joins the queue, which starts another round.
    await pushUploads(db, upload, send, gone);
  }

  /**
   * One at a time: a call during a run makes it go round once more, also when that run failed,
   * since the call may be the news that the connection is back.
   */
  function run(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    window.clearTimeout(retry);
    running = (async () => {
      let failed: unknown;
      do {
        again = false;
        try {
          await cycle();
          failed = undefined;
          failures = 0;
        } catch (error) {
          failed = error;
        }
      } while (again && !stopped);
      running = null;
      if (failed instanceof ApiError && failed.status === 401) options.onSignedOut();
      else if (failed && !stopped) {
        retry = window.setTimeout(() => void run(), backoffMs(++failures));
      }
    })();
    return running;
  }

  /** Starts every trigger of docs/spec/06; returns how to stop them. */
  function start(): () => void {
    let stream: EventSource | undefined;
    let soon: number | undefined;
    let reconnect: number | undefined;
    const signal = () => {
      window.clearTimeout(soon);
      soon = window.setTimeout(() => void run(), SIGNAL_DELAY_MS);
    };
    const visible = () => document.visibilityState === "visible";
    const wake = () => {
      if (visible()) void run();
    };

    function listen() {
      stream = new EventSource("/api/events");
      stream.addEventListener("ready", signal);
      stream.onmessage = (e: MessageEvent<string>) => {
        const { f, k } = JSON.parse(e.data) as { f: string; k: string };
        if (k === "presence") return options.onPresence?.(f);
        if (k === "family") options.onFamily(f);
        signal();
      };
      stream.onerror = () => {
        // The browser retries by itself unless the server turned it down.
        if (stream?.readyState === EventSource.CLOSED) {
          window.clearTimeout(reconnect);
          reconnect = window.setTimeout(listen, POLL_MS);
        }
      };
    }

    const pending = async () =>
      (await db.outbox.count()) + (await db.uploads.count()) + (await db.tagQueue.count());
    const queue = liveQuery(pending).subscribe((n) => {
      if (n > 0) void run();
    });
    const poll = window.setInterval(async () => {
      if (!visible()) return;
      if (stream?.readyState !== EventSource.OPEN || (await pending()) > 0) void run();
    }, POLL_MS);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    listen();
    void run();

    return () => {
      stopped = true;
      stream?.close();
      queue.unsubscribe();
      window.clearInterval(poll);
      window.clearTimeout(retry);
      window.clearTimeout(soon);
      window.clearTimeout(reconnect);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }

  return { run, start };
}
