// M12 (docs/spec/09, SEC-18..22): teachers are members with a grant. Invites and grant editing,
// what they may log and when, what they see, and the line about home.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Family, HomeSummary, MemberDetail } from "../shared/api.ts";
import type { PullResult, PushEntry, PushResult } from "../shared/entries.ts";
import { defaultGrant, type TeacherGrant } from "../shared/grant.ts";
import { formatHlc } from "../shared/hlc.ts";
import { addDays, instant, weekday } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, teacher: Client;
let familyId: string, childA: string, childB: string, teacherId: string;

const TZ = "Europe/Athens";
const today = () => todayIn(TZ);
const at = (day: string, minutes: number) => new Date(instant(day, minutes, TZ)).toISOString();
/** Every day, all day: the test does not depend on when it runs. */
const always = (): TeacherGrant => ({
  ...defaultGrant(null, today()),
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  start: "00:00",
  end: "23:59",
});

function entry(over: Partial<PushEntry> = {}): PushEntry {
  const e: PushEntry = {
    id: crypto.randomUUID(),
    child_id: childA,
    tracker_key: "meal",
    slot_key: "lunch",
    start_at: new Date(Date.now() - 60_000).toISOString(),
    end_at: null,
    attrs: { amount: 3 },
    place: "school",
    note: null,
    deleted_at: null,
    photo_id: null,
    field_clock: {},
    ...over,
  };
  const clock = formatHlc({ ms: Date.now() - 1000, counter: 0, device: "dev" });
  for (const f of ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"]) {
    e.field_clock[f] ??= clock;
  }
  for (const k of Object.keys(e.attrs)) e.field_clock[`attrs.${k}`] ??= clock;
  return e;
}
async function push(c: Client, ...entries: PushEntry[]): Promise<PushResult> {
  const res = await c.post(`/api/families/${familyId}/entries/batch`, { entries });
  expect(res.status).toBe(200);
  return (await res.json()) as PushResult;
}
const outcome = async (c: Client, e: PushEntry) => {
  const r = await push(c, e);
  return r.applied.length ? "applied" : r.rejected[0]!.reason;
};
const setGrant = (grant: TeacherGrant | null, over: Record<string, unknown> = {}) =>
  owner.patch(`/api/families/${familyId}/members/${teacherId}`, {
    role: "teacher",
    label: null,
    childIds: [childA],
    historyDays: null,
    grant,
    ...over,
  });

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  const [a] = await h.sql`select id from children where family_id = ${familyId}`;
  childA = a!.id as string;
  const [b] = await h.sql`
    insert into children (family_id, name, sort_order) values (${familyId}, 'Άννα', 1) returning id`;
  childB = b!.id as string;
  parent = await h.join((await h.invite(owner, familyId)).token, "Μαρία");
  const { token } = await h.invite(owner, familyId, {
    role: "teacher",
    childIds: [childA],
    grant: always(),
  });
  teacher = await h.join(token, "κ. Κατερίνα");
  teacherId = (await teacher.me()).user.id;
});
afterAll(() => h.drop());

describe("teacher invites", () => {
  it("come with a grant and named children, and nobody else gets one", async () => {
    const post = (over: Record<string, unknown>) =>
      owner.post(`/api/families/${familyId}/invites`, h.inviteInput(over));
    const grant = always();
    expect((await post({ role: "teacher", childIds: [childA] })).status).toBe(400);
    expect((await post({ role: "teacher", childIds: null, grant })).status).toBe(400);
    expect(
      (await post({ role: "teacher", childIds: [childA], grant, historyDays: 7 })).status,
    ).toBe(400);
    expect((await post({ role: "grandparent", grant })).status).toBe(400);
    const sleep = { ...grant, trackers: ["sleep"] };
    expect((await post({ role: "teacher", childIds: [childA], grant: sleep })).status).toBe(400);
    const ended = { ...grant, valid_until: addDays(today(), -1) };
    expect((await post({ role: "teacher", childIds: [childA], grant: ended })).status).toBe(400);
    expect((await post({ role: "teacher", childIds: [childA], grant })).status).toBe(201);
  });

  it("a teacher cannot invite, and sees the grant on the family", async () => {
    const res = await teacher.post(`/api/families/${familyId}/invites`, h.inviteInput());
    expect(res.status).toBe(403);
    const family = (await (await teacher.get(`/api/families/${familyId}`)).json()) as Family;
    expect(family.role).toBe("teacher");
    expect(family.grant?.trackers).toEqual(["meal", "snack", "activity", "rest"]);
  });
});

describe("what a teacher may log", () => {
  it("a granted meal for a granted child, now", async () => {
    expect(await outcome(teacher, entry())).toBe("applied");
    expect(await outcome(teacher, entry({ tracker_key: "snack", slot_key: null, attrs: {} }))).toBe(
      "applied",
    );
  });

  it("not another meal, tracker or child, nor yesterday", async () => {
    expect(await outcome(teacher, entry({ slot_key: "breakfast" }))).toBe("forbidden");
    const sleep = entry({ tracker_key: "sleep", slot_key: null, attrs: {} });
    expect(await outcome(teacher, sleep)).toBe("forbidden");
    expect(await outcome(teacher, entry({ child_id: childB }))).toBe("forbidden");
    const yesterday = entry({ start_at: at(addDays(today(), -1), 12 * 60) });
    expect(await outcome(teacher, yesterday)).toBe("forbidden");
  });

  it("not outside the grant's days (SEC-21)", async () => {
    const off = (weekday(today()) % 7) + 1;
    expect((await setGrant({ ...always(), weekdays: [off] })).status).toBe(200);
    expect(await outcome(teacher, entry())).toBe("forbidden");
    expect((await setGrant(always())).status).toBe(200);
  });

  it("edits only their own entries", async () => {
    const mine = entry();
    expect(await outcome(teacher, mine)).toBe("applied");
    const theirs = entry();
    expect(await outcome(parent, theirs)).toBe("applied");
    const later = formatHlc({ ms: Date.now(), counter: 0, device: "dev" });
    const change = (e: PushEntry) => ({
      ...e,
      attrs: { amount: 1 },
      field_clock: { ...e.field_clock, "attrs.amount": later },
    });
    expect(await outcome(teacher, change(mine))).toBe("applied");
    expect(await outcome(teacher, change(theirs))).toBe("forbidden");
  });
});

describe("what a teacher sees", () => {
  it("today's granted entries only", async () => {
    const lunch = entry();
    const breakfast = entry({ slot_key: "breakfast" });
    const old = entry({ start_at: at(addDays(today(), -2), 12 * 60) });
    const other = entry({ child_id: childB });
    await push(parent, lunch, breakfast, old, other);
    const seen = (
      (await (await teacher.get(`/api/families/${familyId}/entries`)).json()) as PullResult
    ).entries.map((e) => e.id);
    expect(seen).toContain(lunch.id);
    for (const e of [breakfast, old, other]) expect(seen).not.toContain(e.id);
  });

  it("no day tags, export, insights or member details", async () => {
    const tag = await teacher.post(`/api/families/${familyId}/day-tags`, {
      child_id: childA,
      day: today(),
      tag: "sick",
      on: true,
    });
    expect(tag.status).toBe(403);
    expect((await teacher.get(`/api/families/${familyId}/export`)).status).toBe(403);
    expect((await teacher.get(`/api/families/${familyId}/saved-queries`)).status).toBe(403);
    const detail = (await (
      await teacher.get(`/api/families/${familyId}/members/${(await owner.me()).user.id}`)
    ).json()) as MemberDetail;
    expect(detail.childIds).toBeNull();
    expect(detail.grant).toBeNull();
  });

  it("a line about home, only when the parents allow it", async () => {
    const path = `/api/families/${familyId}/home-summary`;
    expect((await teacher.get(path)).status).toBe(403);
    expect((await parent.get(path)).status).toBe(403);
    await setGrant({ ...always(), home_summary: true });
    const res = await teacher.get(path);
    expect(res.status).toBe(200);
    const [line] = (await res.json()) as HomeSummary[];
    expect(line!.childId).toBe(childA);
    expect(line!.meals).toBeGreaterThan(0);
    await setGrant(always());
  });

  it("the owner sees and edits the grant; another role drops it", async () => {
    const path = `/api/families/${familyId}/members/${teacherId}`;
    const read = async () => (await (await owner.get(path)).json()) as MemberDetail;
    expect((await read()).grant?.start).toBe("00:00");
    expect((await setGrant(null)).status).toBe(400);
    expect((await setGrant(always(), { childIds: null })).status).toBe(400);
    const res = await owner.patch(path, {
      role: "grandparent",
      label: null,
      childIds: [childA],
      historyDays: 7,
    });
    expect(res.status).toBe(200);
    expect((await read()).grant).toBeNull();
    // back to a teacher for good measure
    expect((await setGrant(always())).status).toBe(200);
    expect((await read()).role).toBe("teacher");
  });

  it("nothing once the grant has ended", async () => {
    await h.sql`
      update family_members set "grant" = ${h.sql.json({ ...always(), valid_until: "2000-01-01" })}
      where user_id = ${teacherId}`;
    expect((await teacher.get(`/api/families/${familyId}`)).status).toBe(404);
  });
});
