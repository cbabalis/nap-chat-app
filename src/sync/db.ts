// The local database, one per user so people sharing a device never see each other's (SEC-29).
import Dexie, { type EntityTable, type Table } from "dexie";
import type { DayTagChange, DayTags } from "../../shared/dayTags.ts";
import type { Entry } from "../../shared/entries.ts";

export interface OutboxRow {
  seq?: number;
  entry_id: string;
  op: "upsert";
  created_at: string;
}

/** A photo taken for an entry, waiting to be sent. */
export interface UploadRow {
  entry_id: string;
  family_id: string;
  child_id: string;
  blob: Blob;
}

/** A day tag turned on or off here, waiting to be sent. */
export interface TagQueueRow extends DayTagChange {
  seq?: number;
  family_id: string;
}

export type LocalDb = Dexie & {
  dayTags: Table<DayTags, [string, string]>;
  tagQueue: EntityTable<TagQueueRow, "seq">;
  uploads: EntityTable<UploadRow, "entry_id">;
  entries: EntityTable<Entry, "id">;
  outbox: EntityTable<OutboxRow, "seq">;
  meta: EntityTable<{ key: string; value: unknown }, "key">;
  cache: EntityTable<{ key: string; value: unknown }, "key">;
};

const open = new Map<string, LocalDb>();

export function localDb(userId: string): LocalDb {
  let db = open.get(userId);
  if (!db) {
    db = new Dexie(`cm-${userId}`) as LocalDb;
    db.version(1).stores({
      entries: "id, child_id, family_id, [child_id+start_at], updated_at, sync_state",
      outbox: "++seq, entry_id, created_at",
      meta: "key",
      cache: "key",
    });
    db.version(2).stores({ uploads: "entry_id, family_id" });
    db.version(3).stores({
      dayTags: "[child_id+day], family_id",
      tagQueue: "++seq, family_id, [child_id+day]",
    });
    open.set(userId, db);
  }
  return db;
}

export async function dropDb(userId: string): Promise<void> {
  await localDb(userId).delete();
  open.delete(userId);
}

/**
 * The session ended from elsewhere (a lost phone, "sign out everywhere"). What the server already
 * has goes; what was never sent waits for the person to sign in again.
 */
export async function dropCopies(userId: string): Promise<void> {
  const db = localDb(userId);
  await db.transaction("rw", [db.entries, db.meta, db.cache, db.dayTags], async () => {
    await db.entries.where("sync_state").equals("synced").delete();
    // Rebuilt by the next pull, with what is still queued on top.
    await db.dayTags.clear();
    await db.meta.where("key").startsWith("cursor:").delete();
    await db.cache.clear();
  });
}
