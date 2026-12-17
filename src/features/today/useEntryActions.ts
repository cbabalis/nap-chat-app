// Saving, undoing and deleting from Today. All of it is local; sync follows by itself.
import { useState } from "react";
import type { Entry } from "../../../shared/entries.ts";
import { isRunning } from "../../../shared/timers.ts";
import type { LocalDb } from "../../sync/db";
import { createEntry, deleteEntry, updateEntry, type NewEntry } from "../../sync/entries";

/** Which sleep each wake ended, so that undoing the wake can resume it. */
const ended = new Map<string, string>();

export function useEntryActions(
  db: LocalDb | null,
  /** The child's entries. */
  entries: Entry[],
  mayEdit: (e: Entry) => boolean,
) {
  /** The id of a just-deleted entry, while it can be brought back. */
  const [deleted, setDeleted] = useState<string>();

  async function save(input: NewEntry): Promise<Entry> {
    const entry = await createEntry(db!, input);
    navigator.vibrate?.(10);
    if (entry.tracker_key === "wake") {
      const woke = Date.parse(entry.start_at);
      const sleep = entries.find(
        (e) => e.tracker_key === "sleep" && e.start_at <= entry.start_at && isRunning(e, woke),
      );
      if (sleep) {
        await updateEntry(db!, sleep.id, { end_at: entry.start_at });
        ended.set(entry.id, sleep.id);
      }
    }
    return entry;
  }

  async function undo(id: string) {
    await deleteEntry(db!, id);
    const sleepId = ended.get(id);
    const sleep = sleepId ? await db!.entries.get(sleepId) : undefined;
    if (sleep && mayEdit(sleep)) await updateEntry(db!, sleep.id, { end_at: null });
  }

  async function remove(id: string) {
    await deleteEntry(db!, id);
    setDeleted(id);
  }

  return { save, undo, remove, deleted, setDeleted };
}
