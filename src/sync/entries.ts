// The one write path for entries on the device (docs/spec/06): save locally, stamp the changed
// fields, queue for sync. Nothing here touches the network.
import type { CustomActivity } from "../../shared/activities.ts";
import type { Entry } from "../../shared/entries.ts";
import { tickHlc } from "../../shared/hlc.ts";
import { deviceId, uuidv7 } from "../lib/ids";
import type { LocalDb } from "./db";

export type NewEntry = Pick<Entry, "family_id" | "child_id" | "tracker_key" | "logged_by"> &
  Partial<
    Pick<Entry, "slot_key" | "start_at" | "end_at" | "attrs" | "place" | "note" | "photo_id">
  >;

/** What can change after creation. `attrs` is merged key by key. */
export type EntryPatch = Partial<
  Pick<Entry, "start_at" | "end_at" | "place" | "note" | "photo_id" | "deleted_at" | "attrs">
>;

const PLAIN = ["start_at", "end_at", "slot_key", "place", "note", "photo_id", "deleted_at"];

function stamp(entry: Entry, fields: string[]): void {
  const now = Date.now();
  for (const f of fields) {
    entry.field_clock[f] = tickHlc(entry.field_clock[f], now, deviceId());
  }
  entry.updated_at = new Date(now).toISOString();
  entry.sync_state = "pending";
}

const queue = (db: LocalDb, entry: Entry) =>
  db.outbox.add({ entry_id: entry.id, op: "upsert", created_at: entry.updated_at });

export async function createEntry(db: LocalDb, input: NewEntry): Promise<Entry> {
  const now = new Date().toISOString();
  const entry: Entry = {
    id: uuidv7(),
    slot_key: null,
    start_at: now,
    end_at: null,
    attrs: {},
    place: null,
    note: null,
    photo_id: null,
    ...input,
    source: "app",
    field_clock: {},
    created_at: now,
    updated_at: now,
    deleted_at: null,
    sync_state: "pending",
  };
  stamp(entry, [...PLAIN, ...Object.keys(entry.attrs).map((k) => `attrs.${k}`)]);
  await db.transaction("rw", db.entries, db.outbox, async () => {
    await db.entries.add(entry);
    await queue(db, entry);
  });
  return entry;
}

export async function updateEntry(db: LocalDb, id: string, patch: EntryPatch): Promise<void> {
  await db.transaction("rw", db.entries, db.outbox, async () => {
    const entry = await db.entries.get(id);
    if (!entry) return;
    const { attrs, ...plain } = patch;
    const was = entry.start_at;
    Object.assign(entry, plain);
    const changed = Object.keys(plain);
    if (attrs) {
      entry.attrs = { ...entry.attrs, ...attrs };
      changed.push(...Object.keys(attrs).map((k) => `attrs.${k}`));
    }
    stamp(entry, changed);
    await db.entries.put(entry);
    await queue(db, entry);
    // A wake-up ends the sleep it woke: moving the wake-up moves that end (docs/spec/05).
    if (entry.tracker_key === "wake" && plain.start_at && plain.start_at !== was) {
      const slept = await db.entries
        .where("child_id")
        .equals(entry.child_id)
        .filter((e) => e.tracker_key === "sleep" && !e.deleted_at && e.end_at === was)
        .toArray();
      for (const sleep of slept) {
        sleep.end_at = entry.start_at;
        stamp(sleep, ["end_at"]);
        await db.entries.put(sleep);
        await queue(db, sleep);
      }
    }
  });
}

/** Soft delete, so it can be undone and, later, synced. */
export const deleteEntry = (db: LocalDb, id: string) =>
  updateEntry(db, id, { deleted_at: new Date().toISOString() });
export const restoreEntry = (db: LocalDb, id: string) => updateEntry(db, id, { deleted_at: null });

/** One child's live entries from the last 120 days (all a device keeps), oldest first. */
export async function recentEntries(db: LocalDb, childId: string): Promise<Entry[]> {
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const rows = await db.entries
    .where("[child_id+start_at]")
    .between([childId, since], [childId, "￿"])
    .toArray();
  return rows.filter((e) => !e.deleted_at);
}

/** Every activity entry of the family on this device, deleted ones included. */
export const activityEntries = (db: LocalDb, familyId: string): Promise<Entry[]> =>
  db.entries
    .where("family_id")
    .equals(familyId)
    .filter((e) => e.tracker_key === "activity")
    .toArray();

/** Renames an own activity on the given entries, all or nothing. */
export async function rewriteActivity(db: LocalDb, ids: string[], custom: CustomActivity) {
  await db.transaction("rw", db.entries, db.outbox, async () => {
    for (const id of ids) await updateEntry(db, id, { attrs: { custom } });
  });
}

/** Kept on the device until sent; see pushUploads in engine.ts. */
export async function addPhoto(db: LocalDb, entry: Entry, blob: Blob) {
  await db.uploads.put({
    entry_id: entry.id,
    family_id: entry.family_id,
    child_id: entry.child_id,
    blob,
  });
}

export async function removeEntryPhoto(db: LocalDb, id: string) {
  await db.uploads.delete(id);
  if ((await db.entries.get(id))?.photo_id) await updateEntry(db, id, { photo_id: null });
}
