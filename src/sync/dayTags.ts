// Day tags on the device (docs/spec/05): changed locally first, sent one change at a time.
import { withTag, type DayTag, type DayTags } from "../../shared/dayTags.ts";
import type { LocalDb } from "./db";

export async function setDayTag(
  db: LocalDb,
  where: { familyId: string; childId: string; day: string },
  tag: DayTag,
  on: boolean,
): Promise<void> {
  const { familyId, childId, day } = where;
  await db.transaction("rw", db.dayTags, db.tagQueue, async () => {
    const row = await db.dayTags.get([childId, day]);
    await db.dayTags.put({
      child_id: childId,
      family_id: familyId,
      day,
      tags: withTag(row?.tags ?? [], tag, on),
      updated_at: new Date().toISOString(),
    });
    await db.tagQueue.add({ family_id: familyId, child_id: childId, day, tag, on });
  });
}

/** What the server says, with the changes this device has not sent yet on top. Inside a transaction. */
export async function putServerTags(db: LocalDb, rows: DayTags[]): Promise<void> {
  for (const row of rows) {
    const queued = await db.tagQueue
      .where("[child_id+day]")
      .equals([row.child_id, row.day])
      .sortBy("seq");
    const tags = queued.reduce((t, c) => withTag(t, c.tag, c.on), row.tags);
    await db.dayTags.put({ ...row, tags });
  }
}

export async function dayTagsOf(db: LocalDb, childId: string, day: string): Promise<DayTag[]> {
  return (await db.dayTags.get([childId, day]))?.tags ?? [];
}
