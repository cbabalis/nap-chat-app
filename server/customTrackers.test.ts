// M14: a family's own trackers: who may make them, what they may be, and that entries made with
// them are checked against the definition (docs/decisions.md).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newFieldKey,
  newOptionKey,
  type CustomInput,
  type CustomTracker,
} from "../shared/custom.ts";
import type { PushEntry, PushResult } from "../shared/entries.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, gran: Client, teacher: Client, stranger: Client;
let familyId: string, childId: string, otherFamily: string;

const stool = (): CustomInput => ({
  label: "Λέξεις",
  color: "mood",
  icon: "smile",
  fields: [
    {
      key: newFieldKey(),
      type: "enum",
      label: "Πού",
      options: [
        { key: newOptionKey(), label: "Σπίτι" },
        { key: newOptionKey(), label: "Βόλτα" },
      ],
    },
    { key: newFieldKey(), type: "number", label: "Πόσες", max: 10 },
    { key: newFieldKey(), type: "yesno", label: "Μόνος του" },
    { key: newFieldKey(), type: "text", label: "Η λέξη" },
  ],
});

async function make(c: Client, input: unknown = stool()): Promise<CustomTracker> {
  const res = await c.post(`/api/families/${familyId}/custom-trackers`, input);
  expect(res.status).toBe(201);
  return (await res.json()) as CustomTracker;
}
const list = async (c: Client, id = familyId) =>
  (await (await c.get(`/api/families/${id}/custom-trackers`)).json()) as CustomTracker[];

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  const [child] = await h.sql`select id from children where family_id = ${familyId}`;
  childId = child!.id as string;
  const add = async (role: "parent" | "grandparent", name: string) =>
    h.join(
      (await h.invite(owner, familyId, role === "parent" ? { role } : { role, historyDays: 30 }))
        .token,
      name,
    );
  parent = await add("parent", "Μαρία");
  gran = await add("grandparent", "Γιαγιά");
  teacher = await add("grandparent", "Δασκάλα");
  const [t] =
    await h.sql`select user_id from family_members where user_id = ${(await teacher.me()).user.id}`;
  await h.sql`update family_members set role = 'teacher', child_ids = ${[childId]},
    "grant" = ${h.sql.json({ valid_until: "2999-01-01" })} where user_id = ${t!.user_id}`;
  stranger = await h.newOwner("Ξένος");
  otherFamily = await h.newFamily(stranger, "Άρης");
});
afterAll(() => h.drop());

describe("who", () => {
  it("makes one: owners and parents; grandparents, teachers and strangers cannot", async () => {
    const made = await make(parent);
    expect(made.key).toMatch(/^x_[a-z]{8}$/);
    expect(made.archived).toBe(false);
    for (const c of [gran, teacher]) {
      expect((await c.post(`/api/families/${familyId}/custom-trackers`, stool())).status).toBe(403);
    }
    expect((await stranger.post(`/api/families/${familyId}/custom-trackers`, stool())).status).toBe(
      404,
    );
    const anon = h.client();
    expect((await anon.post(`/api/families/${familyId}/custom-trackers`, stool())).status).toBe(
      401,
    );
  });

  it("sees them: everyone who logs; a teacher gets none; a stranger gets nothing", async () => {
    const mine = await list(owner);
    expect(mine.length).toBeGreaterThan(0);
    expect(await list(gran)).toEqual(mine);
    expect(await list(teacher)).toEqual([]);
    expect((await stranger.get(`/api/families/${familyId}/custom-trackers`)).status).toBe(404);
    // and never another family's
    expect(await list(stranger, otherFamily)).toEqual([]);
  });

  it("is on for every child to start with", async () => {
    const made = await make(owner);
    const [row] = await h.sql`
      select enabled from child_trackers where child_id = ${childId} and tracker_key = ${made.key}`;
    expect(row!.enabled).toBe(true);
  });
});

describe("what it may be", () => {
  const bad = async (input: unknown) =>
    (await owner.post(`/api/families/${familyId}/custom-trackers`, input)).status;

  it("refuses what the definition does not allow", async () => {
    const ok = stool();
    expect(await bad({ ...ok, label: "" })).toBe(400);
    expect(await bad({ ...ok, color: "pink" })).toBe(400);
    expect(await bad({ ...ok, icon: "<svg>" })).toBe(400);
    expect(await bad({ ...ok, extra: 1 })).toBe(400);
    // a list needs two choices, and only a list has any
    const [pick] = ok.fields;
    expect(await bad({ ...ok, fields: [{ ...pick!, options: [pick!.options![0]] }] })).toBe(400);
    expect(await bad({ ...ok, fields: [{ ...ok.fields[1]!, options: pick!.options }] })).toBe(400);
    expect(await bad({ ...ok, fields: [{ ...ok.fields[3]!, max: 5 }] })).toBe(400);
    // keys are of the app's making
    expect(await bad({ ...ok, fields: [{ ...ok.fields[3]!, key: "text; drop" }] })).toBe(400);
    expect(await bad({ ...ok, fields: [ok.fields[3], ok.fields[3]] })).toBe(400);
    const nine = Array.from({ length: 9 }, () => ({ ...ok.fields[3]!, key: newFieldKey() }));
    expect(await bad({ ...ok, fields: nine })).toBe(400);
  });

  it("is limited to ten in use; putting one away makes room", async () => {
    const f = await h.newOwner("Άλλος");
    const fid = await h.newFamily(f, "Νίνα");
    const made: CustomTracker[] = [];
    for (let i = 0; i < 10; i++) {
      const res = await f.post(`/api/families/${fid}/custom-trackers`, stool());
      expect(res.status).toBe(201);
      made.push((await res.json()) as CustomTracker);
    }
    expect((await f.post(`/api/families/${fid}/custom-trackers`, stool())).status).toBe(409);
    const first = made[0]!;
    const away = await f.put(`/api/families/${fid}/custom-trackers/${first.id}`, {
      label: first.label,
      color: first.color,
      icon: first.icon,
      fields: first.fields,
      archived: true,
    });
    expect(away.status).toBe(200);
    expect(((await away.json()) as CustomTracker).archived).toBe(true);
    expect((await f.post(`/api/families/${fid}/custom-trackers`, stool())).status).toBe(201);
    // bringing it back would make eleven
    const back = await f.put(`/api/families/${fid}/custom-trackers/${first.id}`, {
      label: first.label,
      color: first.color,
      icon: first.icon,
      fields: first.fields,
      archived: false,
    });
    expect(back.status).toBe(409);
  });
});

describe("changing one", () => {
  it("may rename, add and put away, never remove or retype what entries may have", async () => {
    const made = await make(owner);
    const url = `/api/families/${familyId}/custom-trackers/${made.id}`;
    const { label, color, icon, fields } = made;
    const edit = (change: Partial<CustomInput>) =>
      owner.put(url, { label, color, icon, fields, ...change });
    const renamed = await edit({ label: "Νέο όνομα" });
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as CustomTracker).label).toBe("Νέο όνομα");

    const added = [...made.fields, { key: newFieldKey(), type: "scale5" as const, label: "Πώς" }];
    expect((await edit({ fields: added })).status).toBe(200);
    // from here on, what the server now holds
    const now = added;
    const hidden = now.map((f, i) => (i === 0 ? { ...f, hidden: true } : f));
    expect((await edit({ fields: hidden })).status).toBe(200);

    expect((await edit({ fields: now.slice(1) })).status).toBe(400);
    const retyped = now.map((f, i) => (i === 3 ? { ...f, type: "number" as const } : f));
    expect((await edit({ fields: retyped })).status).toBe(400);
    const lost = now.map((f, i) => (i === 0 ? { ...f, options: f.options!.slice(1) } : f));
    expect((await edit({ fields: lost })).status).toBe(400);
    // the added one cannot be taken out again either
    expect((await edit({ fields: made.fields })).status).toBe(400);

    const same = { label, color, icon, fields };
    expect((await gran.put(url, same)).status).toBe(403);
    expect((await stranger.put(url, same)).status).toBe(404);
    expect(
      (await owner.put(`/api/families/${familyId}/custom-trackers/not-an-id`, same)).status,
    ).toBe(404);
  });
});

describe("entries made with one", () => {
  let tracker: CustomTracker;
  const at = () => new Date(Date.now() - 60_000).toISOString();
  const clock = () => `${Date.now() - 1000}-0-dev`;
  function entry(key: string, attrs: Record<string, unknown>): PushEntry {
    const e: PushEntry = {
      id: crypto.randomUUID(),
      child_id: childId,
      tracker_key: key,
      slot_key: null,
      start_at: at(),
      end_at: null,
      attrs,
      place: "home",
      note: null,
      deleted_at: null,
      photo_id: null,
      field_clock: {},
    };
    for (const f of ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"]) {
      e.field_clock[f] = clock();
    }
    for (const k of Object.keys(attrs)) e.field_clock[`attrs.${k}`] = clock();
    return e;
  }
  const push = async (c: Client, ...entries: PushEntry[]) =>
    (await (
      await c.post(`/api/families/${familyId}/entries/batch`, { entries })
    ).json()) as PushResult;

  beforeAll(async () => {
    tracker = await make(owner);
  });

  it("are kept when they fit, by a parent and by a grandparent", async () => {
    const [where, count, alone, word] = tracker.fields;
    const good = {
      [where!.key]: where!.options![0]!.key,
      [count!.key]: 3,
      [alone!.key]: true,
      [word!.key]: "μπαμπάς",
    };
    const a = entry(tracker.key, good);
    const b = entry(tracker.key, {});
    const r = await push(parent, a);
    expect(r.applied.map((e) => e.id)).toEqual([a.id]);
    expect(r.applied[0]!.attrs).toEqual(good);
    expect((await push(gran, b)).applied.map((e) => e.id)).toEqual([b.id]);
  });

  it("are turned down when they do not, one by one", async () => {
    const [where, count, alone, word] = tracker.fields;
    const fits = entry(tracker.key, { [count!.key]: 2 });
    const wrong = [
      entry(tracker.key, { [where!.key]: "o_nothere" }),
      entry(tracker.key, { [count!.key]: 11 }),
      entry(tracker.key, { [count!.key]: 1.5 }),
      entry(tracker.key, { [alone!.key]: "yes" }),
      entry(tracker.key, { [word!.key]: "x".repeat(121) }),
      entry(tracker.key, { f_unknown: 1 }),
    ];
    const r = await push(owner, ...wrong, fits);
    expect(r.applied.map((e) => e.id)).toEqual([fits.id]);
    expect(r.rejected.map((x) => x.id).sort()).toEqual(wrong.map((e) => e.id).sort());
    expect(new Set(r.rejected.map((x) => x.reason))).toEqual(new Set(["invalid"]));
  });

  it("need a tracker of this family, and an unknown or foreign key is turned down", async () => {
    const [foreign] = await h.sql`select 1`;
    expect(foreign).toBeTruthy();
    const theirs = (await (
      await stranger.post(`/api/families/${otherFamily}/custom-trackers`, stool())
    ).json()) as CustomTracker;
    const r = await push(
      owner,
      entry(theirs.key, {}),
      entry("x_neverheard", {}),
      entry("x_ab", {}),
    ).catch(() => undefined);
    // the last is not even a key: the whole entry is refused as malformed
    expect(r === undefined || r.rejected.length >= 2).toBe(true);
    const two = await push(owner, entry(theirs.key, {}), entry("x_neverheard", {}));
    expect(two.applied).toEqual([]);
    expect(two.rejected).toHaveLength(2);
  });

  it("are still taken after the tracker is put away", async () => {
    const made = await make(owner);
    await owner.put(`/api/families/${familyId}/custom-trackers/${made.id}`, {
      label: made.label,
      color: made.color,
      icon: made.icon,
      fields: made.fields,
      archived: true,
    });
    const e = entry(made.key, {});
    expect((await push(owner, e)).applied.map((x) => x.id)).toEqual([e.id]);
  });

  it("cannot be read by a teacher: it is not in any grant", async () => {
    const mine = entry(tracker.key, {});
    expect((await push(teacher, mine)).rejected.map((x) => x.id)).toEqual([mine.id]);
  });
});

describe("a child's trackers", () => {
  it("may include the family's own, and only those", async () => {
    const made = await make(owner);
    const url = `/api/families/${familyId}/children/${childId}/trackers`;
    const rows = [
      { key: "meal", enabled: true },
      { key: made.key, enabled: false },
    ];
    expect((await owner.put(url, { trackers: rows })).status).toBe(200);
    const [row] = await h.sql`
      select enabled from child_trackers where child_id = ${childId} and tracker_key = ${made.key}`;
    expect(row!.enabled).toBe(false);

    const theirs = (await (
      await stranger.post(`/api/families/${otherFamily}/custom-trackers`, stool())
    ).json()) as CustomTracker;
    expect((await owner.put(url, { trackers: [{ key: theirs.key, enabled: true }] })).status).toBe(
      400,
    );
    expect(
      (await owner.put(url, { trackers: [{ key: "x_neverheard", enabled: true }] })).status,
    ).toBe(400);
    expect((await owner.put(url, { trackers: [{ key: "nonsense", enabled: true }] })).status).toBe(
      400,
    );
  });
});
