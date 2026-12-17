import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { localDb } from "./db";
import {
  activityEntries,
  createEntry,
  deleteEntry,
  recentEntries,
  restoreEntry,
  rewriteActivity,
  updateEntry,
} from "./entries";

const base = { family_id: "f", tracker_key: "meal", logged_by: "u" };

describe("local entries", () => {
  it("saves, stamps and queues in one step", async () => {
    const db = localDb("one");
    const e = await createEntry(db, { ...base, child_id: "c", attrs: { amount: 3 } });
    expect(e.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(e.sync_state).toBe("pending");
    expect(Object.keys(e.field_clock)).toContain("attrs.amount");
    expect(await db.outbox.count()).toBe(1);
  });

  it("advances only the clocks of what changed, and merges attrs", async () => {
    const db = localDb("two");
    const e = await createEntry(db, { ...base, child_id: "c", attrs: { amount: 3 } });
    await updateEntry(db, e.id, { attrs: { foods: [] } });
    const after = (await db.entries.get(e.id))!;
    expect(after.attrs).toEqual({ amount: 3, foods: [] });
    expect(after.field_clock["attrs.amount"]).toBe(e.field_clock["attrs.amount"]);
    expect(after.field_clock["attrs.foods"]).toBeDefined();
    expect(await db.outbox.count()).toBe(2);
  });

  it("moving a wake-up moves the end of the sleep it woke, and only that one", async () => {
    const db = localDb("wake");
    const bed = "2026-12-15T19:15:00.000Z";
    const woke = "2026-12-16T05:05:00.000Z";
    const sleep = await createEntry(db, {
      ...base,
      tracker_key: "sleep",
      child_id: "c",
      start_at: bed,
      end_at: woke,
    });
    const earlier = await createEntry(db, {
      ...base,
      tracker_key: "sleep",
      child_id: "c",
      start_at: "2026-12-14T19:00:00.000Z",
      end_at: "2026-12-15T05:00:00.000Z",
    });
    const other = await createEntry(db, {
      ...base,
      tracker_key: "sleep",
      child_id: "d",
      start_at: bed,
      end_at: woke,
    });
    const wake = await createEntry(db, {
      ...base,
      tracker_key: "wake",
      child_id: "c",
      start_at: woke,
    });
    const queued = await db.outbox.count();
    await updateEntry(db, wake.id, { start_at: "2026-12-16T05:20:00.000Z" });
    expect((await db.entries.get(sleep.id))!.end_at).toBe("2026-12-16T05:20:00.000Z");
    expect((await db.entries.get(sleep.id))!.field_clock.end_at).not.toBe(sleep.field_clock.end_at);
    expect((await db.entries.get(earlier.id))!.end_at).toBe("2026-12-15T05:00:00.000Z");
    expect((await db.entries.get(other.id))!.end_at).toBe(woke);
    expect(await db.outbox.count()).toBe(queued + 2);
    // changing anything else about the wake-up leaves the sleep alone
    await updateEntry(db, wake.id, { note: "ξύπνησε μόνος" });
    expect((await db.entries.get(sleep.id))!.end_at).toBe("2026-12-16T05:20:00.000Z");
  });

  it("hides deleted entries until restored, and keeps children apart", async () => {
    const db = localDb("three");
    const e = await createEntry(db, { ...base, child_id: "a" });
    await createEntry(db, { ...base, child_id: "b" });
    await deleteEntry(db, e.id);
    expect(await recentEntries(db, "a")).toEqual([]);
    await restoreEntry(db, e.id);
    expect((await recentEntries(db, "a")).map((x) => x.id)).toEqual([e.id]);
  });

  it("renames an activity across children, deleted entries too, and queues each", async () => {
    const db = localDb("four");
    const input = {
      ...base,
      tracker_key: "activity",
      attrs: { type: "custom", custom: { key: "a", label: "A" } },
    };
    const first = await createEntry(db, { ...input, child_id: "a" });
    const second = await createEntry(db, { ...input, child_id: "b" });
    await createEntry(db, { ...base, child_id: "a" });
    await deleteEntry(db, second.id);
    const all = await activityEntries(db, "f");
    expect(all.map((e) => e.id).sort()).toEqual([first.id, second.id].sort());

    const queued = await db.outbox.count();
    await rewriteActivity(db, [first.id, second.id], { key: "b", label: "B" });
    for (const e of await activityEntries(db, "f")) {
      expect(e.attrs.custom).toEqual({ key: "b", label: "B" });
      expect(e.field_clock["attrs.custom"]).toBeDefined();
    }
    expect(await db.outbox.count()).toBe(queued + 2);
  });
});
