// The one write path for entries on the server (docs/spec/03, 06). Every change is merged field
// by field, checked against shared/policy.ts and recorded in entry_history.
import type { Context } from "hono";
import type postgres from "postgres";
import type { z } from "zod";
import el from "../src/i18n/el.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };
import { activityKey, activityLabel, customOf } from "../shared/activities.ts";
import type { PullResult, PushResult, Rejected, ServerEntry } from "../shared/entries.ts";
import { PRACTICE_KEY, practiceAttrsSchema } from "../shared/care.ts";
import { isCustomKey } from "../shared/custom.ts";
import { clampHlc, tickHlc } from "../shared/hlc.ts";
import { merge } from "../shared/merge.ts";
import {
  canCreateEntry,
  canEditEntry,
  canReadEntry,
  canSeeChild,
  historyStart,
} from "../shared/policy.ts";
import { addDays, instant, local } from "../shared/time.ts";
import { runsUntilStopped } from "../shared/timers.ts";
import { requireAction, todayIn } from "./access.ts";
import { audit } from "./audit.ts";
import { customAttrs, customDefsFor } from "./customTrackers.ts";
import { columns, mayReadDayTags, toDayTags } from "./dayTags.ts";
import { batchSchema, pushEntrySchema, renameSchema, type PushItem } from "./entrySchemas.ts";
import { body, HttpError, isUuid } from "./http.ts";
import type { AppEnv, Membership } from "./types.ts";

/** How much history a device keeps (docs/spec/06). */
const SYNC_DAYS = 120;
const OVERLAP_MS = 10_000;
const FUTURE_MS = 10 * 60_000;
/** The column allows 4096 bytes of jsonb text, which is a little longer than JSON.stringify's. */
const ATTRS_BYTES = 3800;

type Row = postgres.Row;

const iso = (d: unknown) => (d === null ? null : (d as Date).toISOString());

export function toEntry(r: Row): ServerEntry {
  return {
    id: r.id,
    family_id: r.family_id,
    child_id: r.child_id,
    tracker_key: r.tracker_key,
    slot_key: r.slot_key,
    start_at: iso(r.start_at)!,
    end_at: iso(r.end_at),
    attrs: r.attrs,
    place: r.place,
    note: r.note,
    photo_id: r.photo_id,
    logged_by: r.logged_by,
    source: r.source,
    field_clock: r.field_clock,
    created_at: iso(r.created_at)!,
    updated_at: iso(r.updated_at)!,
    deleted_at: iso(r.deleted_at),
  };
}

const ref = (
  e: {
    child_id: string;
    start_at: string;
    tracker_key: string;
    slot_key: string | null;
    attrs?: Record<string, unknown>;
  },
  timezone: string,
) => {
  const at = local(Date.parse(e.start_at), timezone);
  const exercise = e.attrs?.exercise_id;
  return {
    childId: e.child_id,
    date: at.date,
    minutes: at.minutes,
    trackerKey: e.tracker_key,
    slotKey: e.slot_key,
    ...(typeof exercise === "string" ? { exerciseId: exercise } : {}),
  };
};

/** SEC-15. */
function clamp(clock: Record<string, string>, now: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [field, value] of Object.entries(clock)) {
    const clamped = clampHlc(value, now);
    if (clamped) out[field] = clamped;
  }
  return out;
}

const tooBig = (attrs: object) => Buffer.byteLength(JSON.stringify(attrs)) > ATTRS_BYTES;

const endNotBeforeStart = <T extends { start_at: string; end_at: string | null }>(e: T): T =>
  e.end_at && e.end_at < e.start_at ? { ...e, end_at: e.start_at } : e;

/** Anyone who sees a running timer may stop it (file 05), even if they may not edit it. */
function isTimerStop(stored: ServerEntry, won: string[]): boolean {
  return (
    runsUntilStopped(stored) &&
    stored.end_at === null &&
    won.includes("end_at") &&
    won.every((f) => f === "end_at" || f === "attrs.duration_min")
  );
}

/** `stored` with just the named fields, and their clocks, taken from `next`. */
function onlyFields(stored: ServerEntry, next: ServerEntry, fields: string[]): ServerEntry {
  const out = { ...stored, attrs: { ...stored.attrs }, field_clock: { ...stored.field_clock } };
  for (const f of fields) {
    if (f.startsWith("attrs.")) out.attrs[f.slice(6)] = next.attrs[f.slice(6)];
    else Object.assign(out, { [f]: next[f as keyof ServerEntry] });
    out.field_clock[f] = next.field_clock[f]!;
  }
  return out;
}

type Outcome = { applied: ServerEntry; changed: boolean } | { rejected: Rejected };

async function write(
  tx: postgres.TransactionSql,
  m: Membership,
  item: PushItem,
  now: number,
): Promise<Outcome> {
  const today = todayIn(m.timezone);
  // A teacher logs only while the grant's hours are on (SEC-21).
  const nowMinutes = local(now, m.timezone).minutes;
  const no = (reason: Rejected["reason"], current?: ServerEntry): Outcome => ({
    rejected: { id: item.id, reason, ...(current ? { current } : {}) },
  });
  const field_clock = clamp(item.field_clock, now);
  // A device that says nothing about the photo must not clear it.
  if (item.photo_id === undefined) delete field_clock.photo_id;
  const incoming = { ...item, photo_id: item.photo_id ?? null, field_clock };
  // A photo belongs to one child of one family.
  if (incoming.photo_id) {
    const [photo] = await tx`
      select 1 from photos where id = ${incoming.photo_id} and family_id = ${m.familyId}
        and child_id = ${item.child_id}`;
    if (!photo) return no("invalid");
  }
  const [row] = await tx`select * from entries where id = ${item.id} for update`;

  if (!row) {
    // The child must be this family's: the composite key would refuse it too, but as a 500.
    const [child] = await tx`
      select 1 from children where id = ${item.child_id} and family_id = ${m.familyId}`;
    if (!child) return no("invalid");
    if (Date.parse(item.start_at) > now + FUTURE_MS) return no("future");
    if (!canCreateEntry(m, ref(item, m.timezone), today, nowMinutes)) return no("forbidden");
    if (tooBig(item.attrs)) return no("invalid");
    const e = endNotBeforeStart(incoming);
    if (e.photo_id) {
      const [own] = await tx`
        select 1 from photos where id = ${e.photo_id} and created_by = ${m.userId}`;
      if (!own) return no("forbidden");
    }
    const [made] = await tx`
      insert into entries (id, family_id, child_id, tracker_key, slot_key, start_at, end_at,
                           attrs, place, note, logged_by, field_clock, deleted_at, photo_id)
      values (${e.id}, ${m.familyId}, ${e.child_id}, ${e.tracker_key}, ${e.slot_key},
              ${e.start_at}, ${e.end_at}, ${tx.json(e.attrs as postgres.JSONValue)}, ${e.place},
              ${e.note}, ${m.userId}, ${tx.json(e.field_clock)}, ${e.deleted_at}, ${e.photo_id})
      returning *`;
    return { applied: toEntry(made!), changed: true };
  }

  if (row.family_id !== m.familyId) return no("forbidden");
  const stored = toEntry(row);
  const readable = canReadEntry(m, ref(stored, m.timezone), today);
  const current = readable ? stored : undefined;
  if (item.child_id !== stored.child_id || item.tracker_key !== stored.tracker_key) {
    return no("invalid", current);
  }

  const { result, won, ticked } = merge(stored, incoming);
  const next = endNotBeforeStart(result);
  const mayEdit =
    canEditEntry(
      m,
      m.userId,
      { ...ref(stored, m.timezone), loggedBy: stored.logged_by },
      today,
      nowMinutes,
    ) &&
    // nor move an entry out of one's own sight, or a teacher's out of the grant
    canCreateEntry(m, ref(next, m.timezone), today, nowMinutes);

  // Sending the same thing twice is harmless.
  if (won.length === 0 && !(ticked && mayEdit)) {
    return current ? { applied: current, changed: false } : no("forbidden");
  }
  if (won.length > 0 && !mayEdit && !(readable && isTimerStop(stored, won))) {
    return no("forbidden", current);
  }
  if (won.includes("start_at") && Date.parse(next.start_at) > now + FUTURE_MS) {
    return no("future", current);
  }
  if (tooBig(next.attrs)) return no("invalid", current);
  // Stopping somebody else's timer must not move the clocks of the fields left as they were.
  const saved = mayEdit ? next : onlyFields(stored, next, won);
  // A photo newly put on an entry is one's own upload.
  if (won.includes("photo_id") && saved.photo_id) {
    const [own] = await tx`
      select 1 from photos where id = ${saved.photo_id} and created_by = ${m.userId}`;
    if (!own) return no("forbidden", current);
  }

  const [updated] = await tx`
    update entries set
      slot_key = ${saved.slot_key}, start_at = ${saved.start_at}, end_at = ${saved.end_at},
      attrs = ${tx.json(saved.attrs as postgres.JSONValue)}, place = ${saved.place},
      note = ${saved.note}, deleted_at = ${saved.deleted_at}, photo_id = ${saved.photo_id},
      field_clock = ${tx.json(saved.field_clock)}, updated_at = now()
    where id = ${item.id} returning *`;
  if (won.length > 0) await history(tx, m.userId, stored, saved, won);
  return { applied: toEntry(updated!), changed: true };
}

/** The values that were overwritten, and what replaced them. */
async function history(
  tx: postgres.TransactionSql,
  userId: string,
  before: ServerEntry,
  after: ServerEntry,
  fields: string[],
) {
  const pick = (e: ServerEntry) =>
    Object.fromEntries(
      fields.map((f) => [
        f,
        (f.startsWith("attrs.") ? e.attrs[f.slice(6)] : e[f as keyof ServerEntry]) ?? null,
      ]),
    ) as postgres.JSONValue;
  await tx`
    insert into entry_history (entry_id, changed_by, before, after)
    values (${before.id}, ${userId}, ${tx.json(pick(before))}, ${tx.json(pick(after))})`;
}

/**
 * Which practice entries fit: strict attrs, an exercise of this family on this child, and a goal
 * id that, when sent, is that exercise's goal. A client never decides which exercise is whose.
 */
async function practiceOk(
  sql: postgres.Sql | postgres.TransactionSql,
  familyId: string,
  items: PushItem[],
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  const parsed = new Map<string, z.output<typeof practiceAttrsSchema>>();
  for (const item of items) {
    const attrs = practiceAttrsSchema.safeParse(item.attrs);
    if (attrs.success) parsed.set(item.id, attrs.data);
  }
  const ids = [...new Set([...parsed.values()].map((a) => a.exercise_id))];
  const rows =
    ids.length === 0
      ? []
      : await sql`
          select e.id, e.goal_id, g.child_id
          from care_exercises e join care_goals g on g.id = e.goal_id and g.family_id = e.family_id
          where e.family_id = ${familyId} and e.id in ${sql(ids)}`;
  const known = new Map(rows.map((r) => [r.id as string, r]));
  for (const item of items) {
    const attrs = parsed.get(item.id);
    const exercise = attrs && known.get(attrs.exercise_id);
    out.set(
      item.id,
      !!exercise &&
        exercise.child_id === item.child_id &&
        (attrs.goal_id === undefined || attrs.goal_id === exercise.goal_id),
    );
  }
  return out;
}

export async function pushEntries(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const { entries } = await body(c, batchSchema);
  const result: PushResult = { applied: [], rejected: [] };

  // One bad entry is turned down by itself, so it cannot hold up the rest of a device's queue.
  const items: PushItem[] = [];
  for (const raw of entries) {
    const parsed = pushEntrySchema.safeParse(raw);
    if (parsed.success) items.push(parsed.data);
    else {
      const id = (raw as { id?: unknown } | null)?.id;
      if (typeof id !== "string" || !isUuid(id)) throw new HttpError(400, "invalid");
      result.rejected.push({ id, reason: "invalid" });
    }
  }
  // A family's own trackers: the entry must fit the definition (M14). Archived ones still take
  // entries, because a device may have made them offline before it was put away.
  const defs = await customDefsFor(c.get("sql"), m.familyId, [
    ...new Set(items.map((i) => i.tracker_key).filter(isCustomKey)),
  ]);
  const fitted: PushItem[] = [];
  for (const item of items) {
    if (!isCustomKey(item.tracker_key)) {
      fitted.push(item);
      continue;
    }
    const attrs = customAttrs(defs.get(item.tracker_key), item.attrs);
    if (attrs) fitted.push({ ...item, attrs });
    else result.rejected.push({ id: item.id, reason: "invalid" });
  }
  items.length = 0;
  items.push(...fitted);
  // A home exercise done (M16): it must answer an exercise of this child's, in this family.
  const practice = items.filter((i) => i.tracker_key === PRACTICE_KEY);
  if (practice.length > 0) {
    const ok = await practiceOk(c.get("sql"), m.familyId, practice);
    for (const item of practice) {
      if (ok.get(item.id)) continue;
      result.rejected.push({ id: item.id, reason: "invalid" });
      items.splice(items.indexOf(item), 1);
    }
  }
  // Always the same lock order.
  items.sort((a, b) => a.id.localeCompare(b.id));

  let changed = false;
  const now = Date.now();
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    for (const item of items) {
      const outcome = await write(tx, m, item, now);
      if ("rejected" in outcome) result.rejected.push(outcome.rejected);
      else {
        result.applied.push(outcome.applied);
        changed ||= outcome.changed;
      }
    }
  });
  if (changed) c.get("events").notify(m.familyId, "entries");
  return c.json(result);
}

export async function pullEntries(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const since = c.req.query("since");
  if (since !== undefined && Number.isNaN(Date.parse(since))) throw new HttpError(400, "invalid");
  const sql = c.get("sql");
  const today = todayIn(m.timezone);
  const first = historyStart(m, today) ?? addDays(today, -SYNC_DAYS);
  const from = new Date(instant(first, 0, m.timezone));

  // Taken before the query: anything committed later is caught by the next pull's overlap.
  const [clock] = await sql`select now() as now`;
  const changedSince = since ? new Date(Date.parse(since) - OVERLAP_MS) : new Date(0);
  const rows = await sql`
    select * from entries
    where family_id = ${m.familyId} and start_at >= ${from} and updated_at > ${changedSince}
    order by updated_at`;

  const tags = await sql`
    select ${columns(sql)} from day_tags
    where family_id = ${m.familyId} and day >= ${first} and updated_at > ${changedSince}
    order by updated_at`;

  return c.json({
    entries: rows.map(toEntry).filter((e) => canReadEntry(m, ref(e, m.timezone), today)),
    day_tags: tags.map(toDayTags).filter((x) => mayReadDayTags(m, x, today)),
    cursor: iso(clock!.now)!,
    from: from.toISOString(),
  } satisfies PullResult);
}

/** Everything for an export: owners and parents only, any period, deleted entries left out. */
export async function exportEntries(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "export");
  const day = (name: "from" | "to") => {
    const value = c.req.query(name);
    if (value === undefined) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
      throw new HttpError(400, "invalid");
    }
    return value;
  };
  const from = day("from");
  const to = day("to");
  // Two days past the end: a child-day runs on into the next night.
  const start = from ? new Date(instant(from, 0, m.timezone)) : new Date(0);
  const end = to ? new Date(instant(addDays(to, 2), 0, m.timezone)) : new Date("9999-01-01");
  const rows = await c.get("sql")`
    select * from entries
    where family_id = ${m.familyId} and deleted_at is null
      and start_at >= ${start} and start_at < ${end}
    order by start_at, id`;
  const today = todayIn(m.timezone);
  const tags = await c.get("sql")`
    select ${columns(c.get("sql"))} from day_tags
    where family_id = ${m.familyId} and cardinality(tags) > 0
      and day >= ${from ?? "0001-01-01"} and day <= ${to ? addDays(to, 1) : "9999-12-31"}
    order by day, child_id`;
  return c.json({
    entries: rows.map(toEntry).filter((e) => canReadEntry(m, ref(e, m.timezone), today)),
    day_tags: tags.map(toDayTags).filter((x) => mayReadDayTags(m, x, today)),
  });
}

/** Built-in activity names in every language: an own activity cannot take one. */
const BUILT_INS = new Set(
  [el, en].flatMap((c) => Object.values(c.fields.activityType).map(activityKey)),
);

/** Renames an own activity everywhere, including entries too old for any device to hold. */
export async function renameActivity(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "renameActivity");
  const input = await body(c, renameSchema);
  const label = activityLabel(input.to);
  const key = activityKey(label);
  if (!key) throw new HttpError(400, "invalid");
  if (BUILT_INS.has(key)) throw new HttpError(400, "builtin");
  const fromKey = activityKey(input.from);
  const today = todayIn(m.timezone);
  const now = Date.now();

  const count = await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    const rows = await tx`
      select * from entries
      where family_id = ${m.familyId} and tracker_key = 'activity' and attrs->>'type' = 'custom'
      order by id for update`;
    let n = 0;
    for (const stored of rows.map(toEntry)) {
      const custom = customOf(stored.attrs);
      if (custom?.key !== fromKey || custom.label === label) continue;
      if (!canSeeChild(m, stored.child_id, today)) continue;
      const next = {
        ...stored,
        attrs: { ...stored.attrs, custom: { key, label } },
        field_clock: {
          ...stored.field_clock,
          "attrs.custom": tickHlc(stored.field_clock["attrs.custom"], now, "server"),
        },
      };
      await tx`
        update entries set attrs = ${tx.json(next.attrs as postgres.JSONValue)},
          field_clock = ${tx.json(next.field_clock)}, updated_at = now()
        where id = ${stored.id}`;
      await history(tx, m.userId, stored, next, ["attrs.custom"]);
      n++;
    }
    if (n > 0) {
      await audit(tx, {
        familyId: m.familyId,
        actor: m.userId,
        action: "activity.renamed",
        meta: { count: n },
      });
    }
    return n;
  });
  if (count > 0) c.get("events").notify(m.familyId, "entries");
  return c.json({ count });
}
