// The role matrix and the forgery tests for entries (docs/spec/15 §4, M4).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PullResult, PushEntry, PushResult } from "../shared/entries.ts";
import { formatHlc, parseHlc } from "../shared/hlc.ts";
import { addDays, instant } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, gran: Client, stranger: Client;
let familyId: string, childId: string, otherChild: string;

const TZ = "Europe/Athens";
const daysAgo = (n: number, minutes = 12 * 60) =>
  new Date(instant(addDays(todayIn(TZ), -n), minutes, TZ)).toISOString();
const clockAt = (ms: number, device = "dev") => formatHlc({ ms, counter: 0, device });
const userId = async (c: Client) => (await c.me()).user.id;

/** What a device would queue for a new entry. */
function entry(over: Partial<PushEntry> = {}): PushEntry {
  const e: PushEntry = {
    id: crypto.randomUUID(),
    child_id: childId,
    tracker_key: "meal",
    slot_key: "lunch",
    start_at: new Date(Date.now() - 60_000).toISOString(),
    end_at: null,
    attrs: { amount: 3 },
    place: "home",
    note: null,
    deleted_at: null,
    photo_id: null,
    field_clock: {},
    ...over,
  };
  const now = clockAt(Date.now() - 1000);
  const fields = ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"];
  for (const f of [...fields, ...Object.keys(e.attrs).map((k) => `attrs.${k}`)]) {
    e.field_clock[f] ??= now;
  }
  return e;
}

/** The same entry, later, with some fields changed. */
function edit(e: PushEntry, change: Partial<PushEntry>, at = Date.now()): PushEntry {
  const next = { ...e, ...change, attrs: { ...e.attrs, ...change.attrs } };
  const fields = [
    ...Object.keys(change).filter((k) => k !== "attrs"),
    ...Object.keys(change.attrs ?? {}).map((k) => `attrs.${k}`),
  ];
  next.field_clock = { ...e.field_clock };
  for (const f of fields) next.field_clock[f] = clockAt(at);
  return next;
}

async function push(c: Client, ...entries: unknown[]): Promise<PushResult> {
  const res = await c.post(`/api/families/${familyId}/entries/batch`, { entries });
  expect(res.status).toBe(200);
  return (await res.json()) as PushResult;
}
async function pull(c: Client, since?: string): Promise<PullResult> {
  const res = await c.get(
    `/api/families/${familyId}/entries${since ? `?since=${encodeURIComponent(since)}` : ""}`,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as PullResult;
}
const ids = (r: PullResult) => r.entries.map((e) => e.id);

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  const children = (await (await owner.get(`/api/families/${familyId}/children`)).json()) as {
    id: string;
  }[];
  childId = children[0]!.id;
  const [second] = await h.sql`
    insert into children (family_id, name) values (${familyId}, 'Άννα') returning id`;
  otherChild = second!.id as string;
  parent = await h.join((await h.invite(owner, familyId)).token, "Μαρία");
  const invite = await h.invite(owner, familyId, {
    role: "grandparent",
    historyDays: 7,
    childIds: [childId],
  });
  gran = await h.join(invite.token, "Γιαγιά");
  stranger = await h.newOwner("Ξένος");
});
afterAll(async () => {
  await h.drop();
});

describe("push and pull", () => {
  it("shows one member's entry to another, merged field by field", async () => {
    const mine = entry();
    const first = await push(owner, mine);
    expect(first.applied[0]).toMatchObject({ family_id: familyId, source: "app" });
    expect(first.applied[0]!.logged_by).toBe(await userId(owner));
    expect(ids(await pull(parent))).toContain(mine.id);

    // two people edit different fields without having seen each other's change
    await push(owner, edit(mine, { start_at: daysAgo(0, 1) }, Date.now() - 500));
    const both = await push(parent, edit(mine, { attrs: { amount: 2 } }));
    expect(both.applied[0]).toMatchObject({ start_at: daysAgo(0, 1), attrs: { amount: 2 } });
    expect(both.applied[0]!.logged_by).toBe(await userId(owner));

    const [n] = await h.sql`
      select count(*)::int as n from entry_history where entry_id = ${mine.id}`;
    expect(n!.n).toBe(2);
  });

  it("is harmless to send twice", async () => {
    const e = entry();
    const first = await push(owner, e);
    const again = await push(owner, e);
    expect(again.applied[0]!.updated_at).toBe(first.applied[0]!.updated_at);
  });

  it("returns only what changed since the cursor, deletes included", async () => {
    const old = entry();
    await push(owner, old);
    const { cursor } = await pull(owner);
    await h.sql`update entries set updated_at = now() - interval '1 minute'`;
    await push(owner, edit(old, { deleted_at: new Date().toISOString() }));
    const delta = await pull(owner, cursor);
    expect(ids(delta)).toEqual([old.id]);
    expect(delta.entries[0]!.deleted_at).not.toBeNull();
  });
});

describe("forgery (SEC-03, SEC-04, SEC-15)", () => {
  it("refuses fields only the server sets", async () => {
    const e = entry();
    for (const extra of [
      { logged_by: await userId(parent) },
      { family_id: familyId },
      { created_at: daysAgo(3) },
      { source: "import" },
    ]) {
      const res = await push(owner, { ...e, ...extra });
      expect(res.rejected).toEqual([{ id: e.id, reason: "invalid" }]);
    }
    expect(ids(await pull(owner))).not.toContain(e.id);
  });

  it("never moves an entry to another child or tracker", async () => {
    const e = entry();
    await push(owner, e);
    const moved = await push(owner, { ...e, child_id: otherChild });
    expect(moved.rejected[0]).toMatchObject({ reason: "invalid", current: { child_id: childId } });
    const retyped = await push(owner, { ...e, tracker_key: "snack", attrs: {}, slot_key: null });
    expect(retyped.rejected[0]!.reason).toBe("invalid");
  });

  it("refuses a child of another family and another family's entry id", async () => {
    const theirs = await h.newFamily(stranger, "Ξένο");
    const [kid] = await h.sql`select id from children where family_id = ${theirs}`;
    const res = await push(owner, entry({ child_id: kid!.id as string }));
    expect(res.rejected[0]!.reason).toBe("invalid");

    const foreign = entry({ child_id: kid!.id as string });
    await stranger.post(`/api/families/${theirs}/entries/batch`, { entries: [foreign] });
    const steal = await push(owner, { ...foreign, child_id: childId });
    expect(steal.rejected).toEqual([{ id: foreign.id, reason: "forbidden" }]);
  });

  it("does not let a far-future clock win for ever", async () => {
    const e = entry();
    const year = Date.now() + 365 * 86_400_000;
    const res = await push(owner, edit(e, { note: "για πάντα" }, year));
    const stored = parseHlc(res.applied[0]!.field_clock.note!)!;
    expect(stored.ms).toBeLessThanOrEqual(Date.now() + 120_000);

    await new Promise((r) => setTimeout(r, 5));
    const later = await push(parent, edit(e, { note: "νεότερο" }));
    expect(later.applied[0]!.note).toBe("νεότερο");
  });

  it("refuses a start more than ten minutes ahead, and unbounded values", async () => {
    const future = entry({ start_at: new Date(Date.now() + 11 * 60_000).toISOString() });
    expect((await push(owner, future)).rejected[0]!.reason).toBe("future");
    for (const bad of [
      entry({ attrs: { amount: 9 } }),
      entry({ attrs: { secret: 1 } }),
      entry({ note: "α".repeat(1001) }),
      entry({ tracker_key: "nope" }),
    ]) {
      expect((await push(owner, bad)).rejected[0]!.reason).toBe("invalid");
    }
  });

  it("turns down one bad entry without holding up the others", async () => {
    const good = entry();
    const res = await push(owner, entry({ attrs: { amount: 9 } }), good);
    expect(res.applied.map((e) => e.id)).toEqual([good.id]);
    expect(res.rejected).toHaveLength(1);
  });

  it("works out an own activity's key itself", async () => {
    const e = entry({
      tracker_key: "activity",
      slot_key: null,
      attrs: { type: "custom", custom: { key: "ψέμα", label: "  Πατίνι " } },
    });
    const res = await push(owner, e);
    expect(res.applied[0]!.attrs.custom).toEqual({ key: "πατινι", label: "Πατίνι" });
  });
});

describe("who sees and changes what", () => {
  it("keeps a grandparent inside their window and their children", async () => {
    const old = entry({ start_at: daysAgo(10) });
    const anna = entry({ child_id: otherChild });
    const recent = entry({ start_at: daysAgo(6) });
    await push(owner, old, anna, recent);
    const seen = ids(await pull(gran));
    expect(seen).toContain(recent.id);
    expect(seen).not.toContain(old.id);
    expect(seen).not.toContain(anna.id);
    expect(ids(await pull(parent))).toEqual(expect.arrayContaining([old.id, anna.id, recent.id]));

    for (const forbidden of [entry({ start_at: daysAgo(10) }), entry({ child_id: otherChild })]) {
      expect((await push(gran, forbidden)).rejected[0]!.reason).toBe("forbidden");
    }
    // not even a look at what they may not see
    const peek = await push(gran, edit(old, { note: "x" }));
    expect(peek.rejected[0]).toEqual({ id: old.id, reason: "forbidden" });
  });

  it("lets a grandparent log, edit their own, and nobody else's", async () => {
    const theirs = entry();
    expect((await push(gran, theirs)).applied).toHaveLength(1);
    const own = await push(gran, edit(theirs, { attrs: { amount: 1 } }));
    expect(own.applied[0]!.attrs.amount).toBe(1);

    const parents = entry();
    await push(parent, parents);
    const res = await push(gran, edit(parents, { attrs: { amount: 0 } }));
    expect(res.rejected[0]).toMatchObject({
      reason: "forbidden",
      current: { attrs: { amount: 3 } },
    });
  });

  it("lets anyone who sees a running sleep stop it, and nothing more", async () => {
    const sleep = entry({ tracker_key: "sleep", slot_key: null, attrs: {} });
    await push(parent, sleep);
    const stop = edit(sleep, { end_at: new Date().toISOString() });
    expect((await push(gran, edit(stop, { note: "x" }))).rejected[0]!.reason).toBe("forbidden");
    expect((await push(gran, stop)).applied[0]!.end_at).toBe(stop.end_at);
    // once stopped it is closed to them
    const reopen = edit(stop, { end_at: null }, Date.now() + 10);
    expect((await push(gran, reopen)).rejected[0]!.reason).toBe("forbidden");
  });

  it("gives a stranger and a removed member 404", async () => {
    const paths = (c: Client) => [
      c.get(`/api/families/${familyId}/entries`),
      c.post(`/api/families/${familyId}/entries/batch`, { entries: [entry()] }),
      c.get(`/api/families/${familyId}/export`),
      c.post(`/api/families/${familyId}/activities/rename`, { from: "a", to: "b" }),
    ];
    for (const res of await Promise.all(paths(stranger))) expect(res.status).toBe(404);

    const leaving = await h.join((await h.invite(owner, familyId)).token, "Παλιός");
    await h.sql`
      update family_members set status = 'removed' where user_id = ${await userId(leaving)}`;
    for (const res of await Promise.all(paths(leaving))) expect(res.status).toBe(404);
  });

  it("keeps export to owners and parents, and filters it by date", async () => {
    expect((await gran.get(`/api/families/${familyId}/export`)).status).toBe(403);
    const ancient = entry({ start_at: "2024-01-15T10:00:00.000Z" });
    await push(owner, ancient);
    type Exported = { entries: { id: string }[] };
    const all = (await (await parent.get(`/api/families/${familyId}/export`)).json()) as Exported;
    const range = (await (
      await parent.get(`/api/families/${familyId}/export?from=2024-01-01&to=2024-01-31`)
    ).json()) as Exported;
    expect(all.entries.map((e) => e.id)).toContain(ancient.id);
    expect(range.entries.map((e) => e.id)).toEqual([ancient.id]);
    expect((await owner.get(`/api/families/${familyId}/export?from=xx`)).status).toBe(400);
    // too old for a device's ordinary pull
    expect(ids(await pull(owner))).not.toContain(ancient.id);
  });
});

describe("optional trackers (M8)", () => {
  const one = (tracker_key: string, attrs: Record<string, unknown>) =>
    entry({ tracker_key, slot_key: null, attrs });

  it("takes each optional tracker with its own fields", async () => {
    const good = [
      one("mood", { score: 4 }),
      one("rest", {}),
      one("toilet", { kind: "dry_night" }),
      one("teeth", { when: "evening" }),
      one("health", { kind: "fever", temp_c: 38.46, medicine: "Depon", dose: "5 ml" }),
      one("water", { glasses: 2 }),
    ];
    const res = await push(owner, ...good);
    expect(res.rejected).toEqual([]);
    const fever = res.applied.find((e) => e.tracker_key === "health")!;
    expect(fever.attrs.temp_c).toBe(38.5);
  });

  it("refuses values outside each tracker's fields", async () => {
    const bad = [
      one("mood", { score: 7 }),
      one("rest", { duration_min: 30 }),
      one("toilet", { kind: "bath" }),
      one("teeth", { when: "noon" }),
      one("health", { kind: "fever", temp_c: 50 }),
      one("health", { medicine: "x".repeat(81) }),
      one("water", { glasses: 0 }),
      one("dance", {}),
    ];
    const res = await push(owner, ...bad);
    expect(res.applied).toEqual([]);
    expect(res.rejected.map((r) => r.reason)).toEqual(bad.map(() => "invalid"));
  });

  it("lets anyone who sees a running rest stop it", async () => {
    const rest = one("rest", {});
    await push(parent, rest);
    const stop = edit(rest, { end_at: new Date().toISOString() });
    expect((await push(gran, stop)).applied[0]!.end_at).toBe(stop.end_at);
  });
});

describe("day tags (M8)", () => {
  const tag = (c: Client, body: Record<string, unknown>) =>
    c.post(`/api/families/${familyId}/day-tags`, body);
  const today = () => todayIn(TZ);

  it("turns one tag on or off without touching the others, and pulls it", async () => {
    const { cursor } = await pull(owner);
    const day = addDays(today(), -1);
    expect((await tag(owner, { child_id: childId, day, tag: "sick", on: true })).status).toBe(200);
    const both = await tag(parent, { child_id: childId, day, tag: "travel", on: true });
    expect(await both.json()).toMatchObject({ day, tags: ["sick", "travel"] });
    // twice on is still once
    await tag(parent, { child_id: childId, day, tag: "travel", on: true });
    const off = await tag(owner, { child_id: childId, day, tag: "sick", on: false });
    expect(await off.json()).toMatchObject({ tags: ["travel"] });

    const since = await pull(parent, cursor);
    expect(since.day_tags).toEqual([
      expect.objectContaining({ child_id: childId, family_id: familyId, day, tags: ["travel"] }),
    ]);
    const exported = (await (
      await owner.get(`/api/families/${familyId}/export?from=${day}&to=${day}`)
    ).json()) as { day_tags: { day: string }[] };
    expect(exported.day_tags.map((x) => x.day)).toEqual([day]);
  });

  it("follows who may log for that child and day", async () => {
    const old = addDays(today(), -10);
    const sick = { tag: "sick", on: true };
    expect((await tag(gran, { child_id: childId, day: today(), ...sick })).status).toBe(200);
    expect((await tag(gran, { child_id: childId, day: old, ...sick })).status).toBe(403);
    expect((await tag(gran, { child_id: otherChild, day: today(), ...sick })).status).toBe(403);
    await tag(owner, { child_id: otherChild, day: today(), ...sick });
    expect((await pull(gran)).day_tags.map((x) => x.child_id)).not.toContain(otherChild);
  });

  it("refuses bad input, other families, the future, and strangers", async () => {
    const strangerFamily = await h.newFamily(stranger);
    const [theirChild] = await h.sql`
      select id from children where family_id = ${strangerFamily}`;
    const base = { child_id: childId, day: today(), tag: "sick", on: true };
    for (const body of [
      { ...base, tag: "bored" },
      { ...base, day: "2026-02-30" },
      { ...base, child_id: theirChild!.id },
      { ...base, day: addDays(today(), 5) },
      { ...base, family_id: strangerFamily },
    ]) {
      expect((await tag(owner, body)).status).toBe(400);
    }
    expect((await tag(stranger, base)).status).toBe(404);
  });
});

describe("renaming an activity", () => {
  const skate = (over: Partial<PushEntry> = {}) =>
    entry({
      tracker_key: "activity",
      slot_key: null,
      attrs: { type: "custom", custom: { key: "σκειτ", label: "Σκέιτ" } },
      ...over,
    });
  const rename = (c: Client, from: string, to: string) =>
    c.post(`/api/families/${familyId}/activities/rename`, { from, to });

  it("rewrites every entry, old ones too, with history and an audit row", async () => {
    const recent = skate();
    const ancient = skate({ start_at: "2024-01-15T10:00:00.000Z" });
    await push(gran, recent);
    await push(owner, ancient);

    expect((await rename(gran, "σκειτ", "Άλλο όνομα")).status).toBe(403);
    expect((await rename(owner, "σκειτ", "Ποδήλατο")).status).toBe(400);
    expect((await rename(owner, "σκειτ", "bike")).status).toBe(400);
    const res = await rename(parent, "σκειτ", "Πατίνι με κράνος");
    expect(await res.json()).toEqual({ count: 2 });

    const rows = await h.sql`
      select attrs->'custom'->>'label' as label from entries
      where id in ${h.sql([recent.id, ancient.id])}`;
    expect(rows.map((r) => r.label)).toEqual(["Πατίνι με κράνος", "Πατίνι με κράνος"]);
    const [history] = await h.sql`
      select count(*)::int as n from entry_history where entry_id = ${ancient.id}`;
    expect(history!.n).toBe(1);
    const [row] = await h.sql`select meta from audit_log where action = 'activity.renamed'`;
    expect(row!.meta).toEqual({ count: 2 });
  });
});

describe("live updates", () => {
  it("tells members, and only members, that something changed", async () => {
    const listen = async (c: Client) => {
      const res = await c.get("/api/events");
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const reader = res.body!.getReader();
      const read = async () => new TextDecoder().decode((await reader.read()).value);
      await read(); // "ready"
      return { read, stop: () => reader.cancel() };
    };
    const member = await listen(parent);
    const outsider = await listen(stranger);
    await push(owner, entry());

    expect(await member.read()).toContain(`data: {"f":"${familyId}","k":"entries"}`);
    const silence = new Promise((r) => setTimeout(() => r("silence"), 200));
    expect(await Promise.race([outsider.read(), silence])).toBe("silence");
    await member.stop();
    await outsider.stop();
  });
});
