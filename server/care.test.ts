// M15 (docs/spec/16, SEC-44..47): a specialist is a member with a grant. What they see, what the
// parents must agree to, who else they are, and the log of when they looked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CareMember, Family, MemberDetail } from "../shared/api.ts";
import type { PullResult, PushEntry, PushResult } from "../shared/entries.ts";
import { formatHlc } from "../shared/hlc.ts";
import { defaultSpecialistGrant, type SpecialistGrant } from "../shared/specialist.ts";
import { addDays, instant } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, grandparent: Client, spec: Client;
let familyId: string, childA: string, childB: string, specId: string;

const TZ = "Europe/Athens";
const today = () => todayIn(TZ);
const at = (day: string, minutes: number) => new Date(instant(day, minutes, TZ)).toISOString();

/** What the specialist is given in most tests: snacks and water for a week. */
const grant = (over: Partial<SpecialistGrant> = {}): SpecialistGrant => ({
  ...defaultSpecialistGrant("ot", today()),
  title: "Εργοθεραπεύτρια",
  see_trackers: ["snack", "water"],
  history_days: 7,
  ...over,
});

function entry(over: Partial<PushEntry> = {}): PushEntry {
  const e: PushEntry = {
    id: crypto.randomUUID(),
    child_id: childA,
    tracker_key: "snack",
    slot_key: null,
    start_at: new Date(Date.now() - 60_000).toISOString(),
    end_at: null,
    attrs: {},
    place: "home",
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
async function push(c: Client, fid: string, ...entries: PushEntry[]): Promise<PushResult> {
  const res = await c.post(`/api/families/${fid}/entries/batch`, { entries });
  expect(res.status).toBe(200);
  return (await res.json()) as PushResult;
}
const pull = async (c: Client, fid = familyId) => {
  const res = await c.get(`/api/families/${fid}/entries`);
  expect(res.status).toBe(200);
  return (await res.json()) as PullResult;
};

const inviteBody = (over: Record<string, unknown> = {}) =>
  h.inviteInput({
    role: "specialist",
    childIds: [childA],
    grant: grant(),
    consent: true,
    ...over,
  } as never);
const memberUrl = (id = specId, fid = familyId) => `/api/families/${fid}/members/${id}`;
const edit = (over: Record<string, unknown> = {}, id = specId) =>
  owner.patch(memberUrl(id), {
    role: "specialist",
    label: null,
    childIds: [childA],
    historyDays: null,
    grant: grant(),
    ...over,
  });
const audited = async (action: string) =>
  h.sql`select * from audit_log where family_id = ${familyId} and action = ${action} order by id`;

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
  grandparent = await h.join(
    (await h.invite(owner, familyId, { role: "grandparent", historyDays: 7 })).token,
    "Γιαγιά",
  );
  const { token } = await h.invite(owner, familyId, inviteBody() as never);
  spec = await h.join(token, "Ελένη");
  specId = (await spec.me()).user.id;
});
afterAll(() => h.drop());

describe("inviting a specialist", () => {
  const post = (over: Record<string, unknown>) =>
    owner.post(`/api/families/${familyId}/invites`, inviteBody(over));

  it("needs the parents' consent, a specialist grant and named children", async () => {
    expect((await post({ consent: undefined })).status).toBe(400);
    expect((await post({ consent: false })).status).toBe(400);
    expect((await post({ grant: undefined })).status).toBe(400);
    expect((await post({ childIds: null })).status).toBe(400);
    expect((await post({ historyDays: 7 })).status).toBe(400);
    expect((await post({})).status).toBe(201);
  });

  it("refuses health, an ended grant, a teacher's grant and odd values", async () => {
    expect((await post({ grant: grant({ see_trackers: ["health"] as never }) })).status).toBe(400);
    expect((await post({ grant: grant({ valid_until: addDays(today(), -1) }) })).status).toBe(400);
    expect((await post({ grant: grant({ history_days: 365 as never }) })).status).toBe(400);
    expect((await post({ grant: grant({ see_trackers: ["snack", "snack"] }) })).status).toBe(400);
    expect((await post({ grant: { ...grant(), extra: 1 } })).status).toBe(400);
    const teacher = { trackers: ["meal"], weekdays: [1], start: "08:00", end: "09:00" };
    expect((await post({ grant: { ...teacher, home_summary: false } })).status).toBe(400);
    // and a specialist's grant is nobody else's
    expect((await post({ role: "parent", childIds: null, grant: grant() })).status).toBe(400);
    expect((await post({ role: "teacher", grant: grant() })).status).toBe(400);
  });

  it("is on record with the consent and the exact grant", async () => {
    const meta = (await audited("invite.created")).at(-1)!.meta as Record<string, unknown>;
    expect(meta.consent).toBe(true);
    expect((meta.grant as SpecialistGrant).see_trackers).toEqual(["snack", "water"]);
  });

  it("a specialist and a grandparent cannot invite one", async () => {
    for (const c of [spec, grandparent]) {
      const res = await c.post(`/api/families/${familyId}/invites`, inviteBody());
      expect(res.status).toBe(403);
    }
  });
});

describe("what a specialist sees (SEC-44)", () => {
  let snackToday: PushEntry, waterToday: PushEntry, old: PushEntry, inside: PushEntry;
  beforeAll(async () => {
    snackToday = entry();
    waterToday = entry({ tracker_key: "water", attrs: { glasses: 2 } });
    old = entry({ start_at: at(addDays(today(), -10), 11 * 60) });
    inside = entry({ start_at: at(addDays(today(), -6), 11 * 60) });
    const other = entry({ child_id: childB });
    const meal = entry({ tracker_key: "meal", slot_key: "lunch", attrs: { amount: 3 } });
    const r = await push(owner, familyId, snackToday, waterToday, old, inside, other, meal);
    expect(r.rejected).toEqual([]);
  });

  it("only the shared trackers, within the window, for the named children", async () => {
    const all = (await pull(spec)).entries;
    const ids = all.map((e) => e.id);
    expect(ids).toContain(snackToday.id);
    expect(ids).toContain(waterToday.id);
    expect(ids).toContain(inside.id);
    expect(ids).not.toContain(old.id);
    expect(all.every((e) => e.child_id === childA)).toBe(true);
    expect(all.every((e) => ["snack", "water"].includes(e.tracker_key))).toBe(true);
  });

  it("the owner still sees everything", async () => {
    const ids = (await pull(owner)).entries.map((e) => e.id);
    expect(ids).toContain(old.id);
  });

  it("sees only the children named", async () => {
    const kids = (await (await spec.get(`/api/families/${familyId}/children`)).json()) as {
      id: string;
    }[];
    expect(kids.map((k) => k.id)).toEqual([childA]);
  });

  it("logs nothing yet: pushes, edits and deletes are refused", async () => {
    const r = await push(spec, familyId, entry());
    expect(r.applied).toEqual([]);
    expect(r.rejected[0]!.reason).toBe("forbidden");
    // a newer delete of an entry they can read still does not go through
    const newer = formatHlc({ ms: Date.now() + 5000, counter: 0, device: "dev" });
    const edited = {
      ...snackToday,
      deleted_at: new Date().toISOString(),
      field_clock: { ...snackToday.field_clock, deleted_at: newer },
    };
    const edit = await push(spec, familyId, edited);
    expect(edit.applied.every((e) => e.deleted_at === null)).toBe(true);
    expect((await pull(owner)).entries.find((e) => e.id === snackToday.id)!.deleted_at).toBeNull();
  });

  it("has no members, history, export, insights, invites or care routes", async () => {
    const get = async (p: string) => (await spec.get(`/api/families/${familyId}/${p}`)).status;
    expect(await get("members")).toBe(403);
    expect(await get("presence")).toBe(403);
    expect(await get("history")).toBe(403);
    expect(await get("export")).toBe(403);
    expect(await get("saved-queries")).toBe(403);
    expect(await get("invites")).toBe(403);
    expect(await get("care")).toBe(403);
    expect(await get(`members/${specId}`)).toBe(403);
    expect(await (await spec.get(`/api/families/${familyId}/custom-trackers`)).json()).toEqual([]);
    expect((await pull(spec)).day_tags).toEqual([]);
    const rename = await spec.post(`/api/families/${familyId}/activities/rename`, {
      from: "a",
      to: "b",
    });
    expect(rename.status).toBe(403);
  });

  it("knows its own grant, and nobody else's", async () => {
    const family = (await (await spec.get(`/api/families/${familyId}`)).json()) as Family;
    expect(family.role).toBe("specialist");
    expect(family.care?.see_trackers).toEqual(["snack", "water"]);
    expect(family.grant).toBeNull();
    const mine = (await (await owner.get(memberUrl())).json()) as MemberDetail;
    expect(mine.care?.discipline).toBe("ot");
    const asParent = (await (await parent.get(`/api/families/${familyId}`)).json()) as Family;
    expect(asParent.care).toBeNull();
  });

  it("is not shown to a grandparent at all", async () => {
    const list = (await (await grandparent.get(`/api/families/${familyId}/members`)).json()) as {
      role: string;
    }[];
    expect(list.some((m) => m.role === "specialist")).toBe(false);
    expect((await grandparent.get(memberUrl())).status).toBe(404);
    const asOwner = (await (await owner.get(`/api/families/${familyId}/members`)).json()) as {
      role: string;
    }[];
    expect(asOwner.some((m) => m.role === "specialist")).toBe(true);
  });
});

describe("agreeing to more (SEC-45)", () => {
  it("narrowing needs no new consent", async () => {
    const res = await edit({ grant: grant({ see_trackers: ["snack"], history_days: 7 }) });
    expect(res.status).toBe(200);
    expect((await audited("access.widened")).length).toBe(0);
  });

  it("widening without consent changes nothing", async () => {
    const wider = grant({ see_trackers: ["snack", "water", "mood"] });
    const res = await edit({ grant: wider });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("consent_required");
    const mine = (await (await owner.get(memberUrl())).json()) as MemberDetail;
    expect(mine.care?.see_trackers).toEqual(["snack"]);
  });

  it("each way of widening needs it", async () => {
    const base = grant({ see_trackers: ["snack"] });
    const ways: Record<string, Record<string, unknown>> = {
      history: { grant: { ...base, history_days: 90 } },
      packs: { grant: { ...base, packs: ["ot", "speech"] } },
      care_team: { grant: { ...base, care_team: true } },
      later: { grant: { ...base, valid_until: addDays(today(), 300) } },
      children: { childIds: [childA, childB] },
    };
    for (const [name, change] of Object.entries(ways)) {
      const res = await edit({ grant: base, ...change });
      expect(res.status, name).toBe(400);
      expect(((await res.json()) as { error: string }).error, name).toBe("consent_required");
    }
    // a specialist is never open-ended in children
    expect((await edit({ grant: base, childIds: null, consent: true })).status).toBe(400);
    expect((await audited("access.widened")).length).toBe(0);
  });

  it("with consent it is allowed and the before and after are on record", async () => {
    const wider = grant({ see_trackers: ["snack", "water", "mood"], history_days: 30 });
    const res = await edit({ grant: wider, consent: true });
    expect(res.status).toBe(200);
    const rows = await audited("access.widened");
    expect(rows.length).toBe(1);
    const meta = rows[0]!.meta as {
      widened: string[];
      consent: boolean;
      before: { grant: SpecialistGrant };
      after: { grant: SpecialistGrant };
    };
    expect(meta.consent).toBe(true);
    expect([...meta.widened].sort()).toEqual(["history", "trackers"]);
    expect(meta.before.grant.see_trackers).toEqual(["snack"]);
    expect(meta.after.grant.see_trackers).toEqual(["snack", "water", "mood"]);
    expect(rows[0]!.actor).toBeTruthy();
    expect(rows[0]!.target).toBe(specId);
  });

  it("a specialist cannot edit their own access, but a parent can manage it", async () => {
    const res = await spec.patch(memberUrl(), {
      role: "specialist",
      label: null,
      childIds: [childA, childB],
      historyDays: null,
      grant: grant({ history_days: 180 }),
      consent: true,
    });
    expect(res.status).toBe(403);
    const ok = await parent.patch(memberUrl(), {
      role: "specialist",
      label: "Ελένη",
      childIds: [childA],
      historyDays: null,
      grant: grant({ see_trackers: ["snack"], history_days: 7 }),
    });
    expect(ok.status).toBe(200);
  });

  it("nobody becomes a specialist, or stops being one, by a role change", async () => {
    expect((await edit({ role: "parent", childIds: null, grant: null })).status).toBe(400);
    const parentId = (await parent.me()).user.id;
    const res = await owner.patch(memberUrl(parentId), {
      role: "specialist",
      label: null,
      childIds: [childA],
      historyDays: null,
      grant: grant(),
      consent: true,
    });
    expect(res.status).toBe(400);
  });
});

describe("pausing, ending and removing", () => {
  const care = async (c: Client = owner) =>
    (await (await c.get(`/api/families/${familyId}/care`)).json()) as CareMember[];
  const pause = (paused: unknown, id = specId, c: Client = owner, fid = familyId) =>
    c.put(`/api/families/${fid}/care/${id}`, { paused });

  it("parents see the team, nobody else does", async () => {
    const team = await care();
    expect(team.map((t) => t.userId)).toEqual([specId]);
    expect(team[0]!.grant.discipline).toBe("ot");
    expect(team[0]!.lastViewed).toBeNull();
    expect((await care(parent)).length).toBe(1);
    for (const c of [grandparent, spec]) {
      expect((await c.get(`/api/families/${familyId}/care`)).status).toBe(403);
    }
  });

  it("a pause ends access like a stranger's, and keeps the rest of the grant", async () => {
    expect((await pause(true)).status).toBe(200);
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(404);
    expect((await spec.get(`/api/families/${familyId}/entries`)).status).toBe(404);
    expect((await spec.me()).families).toEqual([]);
    expect((await care())[0]!.grant.paused).toBe(true);
    // editing the access does not resume it
    expect((await edit({ grant: grant({ see_trackers: ["snack"] }) })).status).toBe(200);
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(404);
    expect((await pause(false)).status).toBe(200);
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(200);
    expect((await audited("access.paused")).length).toBe(1);
    expect((await audited("access.resumed")).length).toBe(1);
  });

  it("only for specialists, and only by those who manage them", async () => {
    const parentId = (await parent.me()).user.id;
    expect((await pause(true, parentId)).status).toBe(404);
    expect((await pause(true, "nope")).status).toBe(404);
    expect((await pause(false, specId, spec)).status).toBe(403);
    expect((await pause(true, specId, grandparent)).status).toBe(403);
    expect((await pause("yes")).status).toBe(400);
  });

  it("access ends the day after valid_until", async () => {
    const setUntil = (day: string) => h.sql`
      update family_members
      set "grant" = jsonb_set("grant", '{valid_until}', to_jsonb(${day}::text))
      where family_id = ${familyId} and user_id = ${specId}`;
    await setUntil(addDays(today(), -1));
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(404);
    await setUntil(today());
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(200);
    await setUntil(addDays(today(), 30));
  });

  it("a grant that no longer parses grants nothing", async () => {
    const [before] = await h.sql`
      select "grant" from family_members where family_id = ${familyId} and user_id = ${specId}`;
    await h.sql`
      update family_members set "grant" = '{"discipline":"ot"}'::jsonb
      where family_id = ${familyId} and user_id = ${specId}`;
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(404);
    await h.sql`
      update family_members set "grant" = ${before!.grant}::jsonb
      where family_id = ${familyId} and user_id = ${specId}`;
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(200);
  });
});

describe("the log of looks (SEC-46)", () => {
  const view = (c: Client, childId: string, what = "care_page", fid = familyId) =>
    c.post(`/api/families/${fid}/care/views`, { childId, what });
  const count = async () =>
    (await h.sql`select count(*)::int as n from specialist_views where family_id = ${familyId}`)[0]!
      .n as number;

  it("records a look, once for opens within minutes of each other", async () => {
    const before = await count();
    expect((await view(spec, childA)).status).toBe(200);
    expect((await view(spec, childA)).status).toBe(200);
    expect(await count()).toBe(before + 1);
    expect((await view(spec, childA, "report")).status).toBe(200);
    expect(await count()).toBe(before + 2);
  });

  it("parents read it as 'last viewed'", async () => {
    const team = (await (await owner.get(`/api/families/${familyId}/care`)).json()) as CareMember[];
    expect(team[0]!.lastViewed).not.toBeNull();
  });

  it("is for specialists, and only for their children", async () => {
    expect((await view(spec, childB)).status).toBe(404);
    expect((await view(spec, crypto.randomUUID())).status).toBe(404);
    expect((await view(owner, childA)).status).toBe(403);
    expect((await view(parent, childA)).status).toBe(403);
    expect((await view(spec, childA, "nothing")).status).toBe(400);
  });

  it("older than twelve months goes when a new one comes", async () => {
    await h.sql`
      insert into specialist_views (family_id, child_id, specialist_id, what, at)
      values (${familyId}, ${childA}, ${specId}, 'care_page', now() - interval '13 months')`;
    await h.sql`delete from specialist_views where at > now() - interval '1 minute'`;
    await view(spec, childA, "report");
    const old = await h.sql`select 1 from specialist_views where at < now() - interval '12 months'`;
    expect(old.length).toBe(0);
  });
});

describe("a specialist in two families (SEC-47)", () => {
  let owner2: Client, family2: string, childC: string, both: Client, bothId: string;
  beforeAll(async () => {
    owner2 = await h.newOwner("Άλλος γονέας");
    family2 = await h.newFamily(owner2, "Μαρίνα");
    const [c] = await h.sql`select id from children where family_id = ${family2}`;
    childC = c!.id as string;
    const first = await h.invite(owner, familyId, inviteBody() as never);
    both = await h.join(first.token, "Κατερίνα");
    bothId = (await both.me()).user.id;
    const second = await h.invite(owner2, family2, inviteBody({ childIds: [childC] }) as never);
    const res = await both.post("/api/invites/accept", { token: second.token });
    expect(res.status).toBe(200);
    await push(owner2, family2, entry({ child_id: childC }));
    await push(owner, familyId, entry());
  });

  it("is a member of both, and each family answers on its own", async () => {
    expect((await both.me()).families.map((f) => f.role)).toEqual(["specialist", "specialist"]);
    const kids = async (fid: string) =>
      ((await (await both.get(`/api/families/${fid}/children`)).json()) as { id: string }[]).map(
        (k) => k.id,
      );
    expect(await kids(familyId)).toEqual([childA]);
    expect(await kids(family2)).toEqual([childC]);
  });

  it("one family's route never returns the other's children or entries", async () => {
    const inA = await pull(both, familyId);
    const inB = await pull(both, family2);
    expect(inA.entries.every((e) => e.child_id === childA)).toBe(true);
    expect(inB.entries.every((e) => e.child_id === childC)).toBe(true);
    expect(inA.entries.length).toBeGreaterThan(0);
    expect(inB.entries.length).toBeGreaterThan(0);
  });

  it("a child of one family is not there in the other", async () => {
    const view = (fid: string, childId: string) =>
      both.post(`/api/families/${fid}/care/views`, { childId, what: "care_page" });
    expect((await view(family2, childA)).status).toBe(404);
    expect((await view(familyId, childC)).status).toBe(404);
    expect((await view(family2, childC)).status).toBe(200);
    // an entry naming the other family's child is not applied
    const r = await push(owner2, family2, entry({ child_id: childA }));
    expect(r.applied).toEqual([]);
    expect((await pull(both, family2)).entries.every((e) => e.child_id === childC)).toBe(true);
  });

  it("a stranger is told nothing, and pausing one family keeps the other", async () => {
    const stranger = await h.newOwner("Άγνωστος");
    expect((await stranger.get(`/api/families/${familyId}/care`)).status).toBe(404);
    expect((await both.get(`/api/families/${family2}/care`)).status).toBe(403);
    await owner2.put(`/api/families/${family2}/care/${bothId}`, { paused: true });
    expect((await both.get(`/api/families/${family2}`)).status).toBe(404);
    expect((await both.get(`/api/families/${familyId}`)).status).toBe(200);
    expect((await both.me()).families.map((f) => f.id)).toEqual([familyId]);
  });

  it("the other family's owner cannot manage this specialist here", async () => {
    expect((await owner2.get(`/api/families/${familyId}/care`)).status).toBe(404);
    const res = await owner2.put(`/api/families/${familyId}/care/${bothId}`, { paused: true });
    expect(res.status).toBe(404);
  });
});

describe("removing and leaving", () => {
  it("a removed specialist is gone, and the care list no longer shows them", async () => {
    expect((await owner.delete(memberUrl())).status).toBe(200);
    expect((await spec.get(`/api/families/${familyId}`)).status).toBe(404);
    const team = (await (await owner.get(`/api/families/${familyId}/care`)).json()) as CareMember[];
    expect(team.map((t) => t.userId)).not.toContain(specId);
    expect((await audited("member.removed")).length).toBeGreaterThan(0);
  });

  it("a specialist may leave", async () => {
    const { token } = await h.invite(owner, familyId, inviteBody() as never);
    const again = await h.join(token, "Νίκη");
    expect((await again.post(`/api/families/${familyId}/leave`)).status).toBe(200);
    expect((await again.get(`/api/families/${familyId}`)).status).toBe(404);
  });
});
