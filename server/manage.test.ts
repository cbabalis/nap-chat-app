// M6 (docs/spec/04, 15): people, children, the family, one's account and photos.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AuditRow,
  Child,
  Device,
  Family,
  FamilyMember,
  MemberDetail,
  PendingInvite,
} from "../shared/api.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.drop());

const id = async (c: Client) => (await c.me()).user.id;
const json = async <T>(res: Response) => (await res.json()) as T;

/** An owner, a parent, a grandparent and someone from another family altogether. */
async function family() {
  const owner = await h.newOwner();
  const fid = await h.newFamily(owner);
  const base = `/api/families/${fid}`;
  const parent = await h.join((await h.invite(owner, fid)).token, "Μαρία");
  const gran = await h.join(
    (await h.invite(owner, fid, { role: "grandparent", historyDays: 7 })).token,
    "Ελένη",
  );
  const stranger = await h.newOwner("Ξένος");
  await h.newFamily(stranger);
  const children = await json<Child[]>(await owner.get(`${base}/children`));
  return { owner, parent, gran, stranger, fid, base, child: children[0]!.id };
}

const asMember = { role: "grandparent", label: null, childIds: null, historyDays: 30 };
const jpeg = (size = 100) => {
  const data = new Uint8Array(size);
  data.set([0xff, 0xd8, 0xff, 0xe0]);
  return data;
};

describe("managing people", () => {
  it("follows the role table", async () => {
    const f = await family();
    const [owner, parent, gran] = await Promise.all([id(f.owner), id(f.parent), id(f.gran)]);
    const patch = (c: Client, who: string) => c.patch(`${f.base}/members/${who}`, asMember);
    const remove = (c: Client, who: string) => c.delete(`${f.base}/members/${who}`);
    const code = (c: Client, who: string) => c.post(`${f.base}/members/${who}/signin-code`);

    for (const act of [patch, remove, code]) {
      expect((await act(f.stranger, gran)).status).toBe(404);
      expect((await act(f.gran, parent)).status).toBe(403);
      expect((await act(f.parent, owner)).status).toBe(403);
      expect((await act(f.parent, parent)).status).toBe(403); // not oneself
      expect((await act(f.owner, owner)).status).toBe(403);
    }
    // the stranger's id in this family's address is nobody
    expect((await remove(f.owner, await id(f.stranger))).status).toBe(404);
    expect((await patch(f.parent, gran)).status).toBe(200);
    expect((await code(f.parent, gran)).status).toBe(201);
    expect((await patch(f.owner, parent)).status).toBe(200);
  });

  it("refuses fields a client may not set, and another family's child", async () => {
    const f = await family();
    const url = `${f.base}/members/${await id(f.gran)}`;
    for (const forged of [{ role: "owner" }, { status: "active" }, { family_id: f.fid }]) {
      expect((await f.owner.patch(url, { ...asMember, ...forged })).status).toBe(400);
    }
    const other = await f.stranger.me();
    const theirs = await json<Child[]>(
      await f.stranger.get(`/api/families/${other.families[0]!.id}/children`),
    );
    const res = await f.owner.patch(url, { ...asMember, childIds: [theirs[0]!.id] });
    expect(res.status).toBe(400);
  });

  it("cuts a removed person off at once, along with the invites they made", async () => {
    const f = await family();
    const invite = await h.invite(f.parent, f.fid, { role: "grandparent" });
    expect((await f.parent.get(`${f.base}/entries`)).status).toBe(200);
    expect((await f.owner.delete(`${f.base}/members/${await id(f.parent)}`)).status).toBe(200);
    expect((await f.parent.get(`${f.base}/entries`)).status).toBe(404);
    expect((await f.parent.get(`${f.base}/children`)).status).toBe(404);
    const res = await h.client().post("/api/invites/accept", { token: invite.token, name: "Χ" });
    expect(res.status).toBe(410);
    expect(await json<PendingInvite[]>(await f.owner.get(`${f.base}/invites`))).toEqual([]);
  });

  it("does not sign one family's parent into an account that is also elsewhere", async () => {
    const f = await family();
    const theirs = (await f.stranger.me()).families[0]!.id;
    await f.gran.post("/api/invites/accept", {
      token: (await h.invite(f.stranger, theirs)).token,
    });
    const res = await f.owner.post(`${f.base}/members/${await id(f.gran)}/signin-code`);
    expect(res.status).toBe(409);
  });

  it("shows details to the family and records changes in the history", async () => {
    const f = await family();
    const who = await id(f.gran);
    const detail = await json<MemberDetail>(await f.owner.get(`${f.base}/members/${who}`));
    expect(detail).toMatchObject({ displayName: "Ελένη", historyDays: 7, invitedBy: "Αντώνης" });
    await f.owner.patch(`${f.base}/members/${who}`, asMember);
    await f.owner.post(`${f.base}/members/${who}/signin-code`);
    const rows = await json<AuditRow[]>(await f.parent.get(`${f.base}/history`));
    expect(rows.slice(0, 2).map((r) => [r.action, r.actor, r.target])).toEqual([
      ["signin_code.created", "Αντώνης", "Ελένη"],
      ["member.changed", "Αντώνης", "Ελένη"],
    ]);
    expect((await f.gran.get(`${f.base}/history`)).status).toBe(403);
    expect((await f.stranger.get(`${f.base}/history`)).status).toBe(404);
  });

  it("lets a person leave, and ownership pass only to a parent, by the owner", async () => {
    const f = await family();
    const [owner, parent, gran] = await Promise.all([id(f.owner), id(f.parent), id(f.gran)]);
    expect((await f.owner.post(`${f.base}/leave`)).status).toBe(409);
    expect((await f.parent.post(`${f.base}/transfer`, { userId: parent })).status).toBe(403);
    expect((await f.owner.post(`${f.base}/transfer`, { userId: gran })).status).toBe(403);
    expect((await f.owner.post(`${f.base}/transfer`, { userId: parent })).status).toBe(200);
    const members = await json<FamilyMember[]>(await f.parent.get(`${f.base}/members`));
    expect(members.find((m) => m.userId === parent)!.role).toBe("owner");
    expect(members.find((m) => m.userId === owner)!.role).toBe("parent");
    expect((await f.owner.post(`${f.base}/leave`)).status).toBe(200);
    expect((await f.owner.get(f.base)).status).toBe(404);
  });
});

describe("children and the family", () => {
  it("adds, changes, archives and restores a child, for managers only", async () => {
    const f = await family();
    const input = { name: "Άννα", birthDate: "2024-01-02", school: null };
    expect((await f.gran.post(`${f.base}/children`, input)).status).toBe(403);
    expect((await f.stranger.post(`${f.base}/children`, input)).status).toBe(404);
    const made = await f.parent.post(`${f.base}/children`, input);
    expect(made.status).toBe(201);
    const { id: child } = await json<{ id: string }>(made);
    const url = `${f.base}/children/${child}`;

    expect((await f.gran.patch(url, { name: "Χ" })).status).toBe(403);
    expect((await f.stranger.patch(url, { name: "Χ" })).status).toBe(404);
    expect((await f.parent.patch(url, { name: "Αννούλα", color: "#112233" })).status).toBe(200);
    expect((await f.parent.patch(url, { familyId: f.fid })).status).toBe(400);
    expect((await f.parent.patch(url, { archived: true })).status).toBe(200);
    expect(await json<Child[]>(await f.owner.get(`${f.base}/children`))).toHaveLength(1);
    expect(await json(await f.owner.get(`${f.base}/archived-children`))).toEqual([
      { id: child, name: "Αννούλα" },
    ]);
    expect((await f.parent.patch(url, { archived: false })).status).toBe(200);
    expect(await json<Child[]>(await f.owner.get(`${f.base}/children`))).toHaveLength(2);
  });

  it("saves trackers and meals", async () => {
    const f = await family();
    const slot = { key: "brunch", label: "Δεύτερο", time: "11:30", days: [6, 7], icon: "cup" };
    const trackers = [
      { key: "meal", enabled: true, slots: [slot] },
      { key: "snack", enabled: false },
    ];
    const url = `${f.base}/children/${f.child}/trackers`;
    expect((await f.gran.put(url, { trackers })).status).toBe(403);
    expect((await f.parent.put(url, { trackers })).status).toBe(200);
    const [child] = await json<Child[]>(await f.owner.get(`${f.base}/children`));
    expect(child!.trackers.find((t) => t.key === "meal")!.config.slots).toEqual([slot]);
    expect(child!.trackers.find((t) => t.key === "snack")!.enabled).toBe(false);
    // switching off keeps the meals that were set up
    await f.parent.put(url, { trackers: [{ key: "meal", enabled: false }] });
    const [after] = await json<Child[]>(await f.owner.get(`${f.base}/children`));
    expect(after!.trackers.find((t) => t.key === "meal")).toMatchObject({
      enabled: false,
      config: { slots: [slot] },
    });
  });

  it("deletes a child or the family only for the owner, typing its name", async () => {
    const f = await family();
    const url = `${f.base}/children/${f.child}`;
    expect((await f.parent.delete(url, { confirm: "Νίκος" })).status).toBe(403);
    expect((await f.owner.delete(url, { confirm: "Νικος" })).status).toBe(400);
    expect((await f.owner.delete(url, { confirm: "Νίκος" })).status).toBe(200);
    expect(await json(await f.owner.get(`${f.base}/children`))).toEqual([]);

    expect((await f.parent.delete(f.base, { confirm: "Οικογένεια του Νίκος" })).status).toBe(403);
    expect((await f.owner.delete(f.base, { confirm: "όχι" })).status).toBe(400);
    expect((await f.owner.delete(f.base, { confirm: "Οικογένεια του Νίκος" })).status).toBe(200);
    for (const c of [f.owner, f.parent, f.gran]) expect((await c.get(f.base)).status).toBe(404);
  });

  it("renames the family and keeps its own places", async () => {
    const f = await family();
    const change = { name: "Εμείς", places: ["Σπίτι μαμάς", "Σπίτι μαμάς"] };
    expect((await f.gran.patch(f.base, change)).status).toBe(403);
    expect((await f.parent.patch(f.base, { timezone: "Mars/Olympus" })).status).toBe(400);
    expect((await f.parent.patch(f.base, change)).status).toBe(200);
    expect(await json<Family>(await f.gran.get(f.base))).toMatchObject({
      name: "Εμείς",
      places: ["Σπίτι μαμάς"],
    });
  });
});

describe("one's own account", () => {
  it("lists devices and signs another one out", async () => {
    const owner = await h.newOwner();
    const second = h.client();
    const code = await json<{ code: string }>(await owner.post("/api/me/signin-code"));
    expect((await second.post("/api/auth/signin-code", { code: code.code })).status).toBe(200);
    const devices = await json<Device[]>(await owner.get("/api/me/devices"));
    expect(devices.map((d) => d.current).sort()).toEqual([false, true]);
    const other = devices.find((d) => !d.current)!;
    // someone else cannot reach it
    const stranger = await h.newOwner();
    expect((await stranger.delete(`/api/me/devices/${other.id}`)).status).toBe(404);
    expect((await owner.delete(`/api/me/devices/${other.id}`)).status).toBe(200);
    expect((await second.get("/api/me")).status).toBe(401);
    expect((await owner.post("/api/me/signout-all")).status).toBe(200);
    expect((await owner.get("/api/me")).status).toBe(401);
  });

  it("changes only the allowed fields", async () => {
    const owner = await h.newOwner();
    expect((await owner.patch("/api/me", { displayName: "Μπ", simpleMode: true })).status).toBe(
      200,
    );
    expect((await owner.me()).user).toMatchObject({ displayName: "Μπ", simpleMode: true });
    expect((await owner.patch("/api/me", { deletedAt: null })).status).toBe(400);
  });

  it("asks an owner with others to hand over first, then keeps their name off the record", async () => {
    const f = await family();
    expect((await f.owner.delete("/api/me")).status).toBe(409);
    const who = await id(f.gran);
    expect((await f.gran.delete("/api/me")).status).toBe(200);
    expect((await f.gran.get("/api/me")).status).toBe(401);
    const [user] = await h.sql`select display_name, deleted_at from users where id = ${who}`;
    expect(user).toMatchObject({ display_name: "Πρώην μέλος" });
    expect(user!.deleted_at).not.toBeNull();
    expect((await f.owner.get(`${f.base}/members/${who}`)).status).toBe(404);
  });

  it("takes a family with no one else in it away with the account", async () => {
    const owner = await h.newOwner();
    const fid = await h.newFamily(owner);
    expect((await owner.delete("/api/me")).status).toBe(200);
    expect(await h.sql`select 1 from families where id = ${fid}`).toHaveLength(0);
  });
});

describe("photos", () => {
  it("are stored for the family and served only to those who see the child", async () => {
    const f = await family();
    const url = `${f.base}/photos?childId=${f.child}`;
    expect((await f.stranger.upload(url, jpeg())).status).toBe(404);
    expect((await f.owner.upload(url, jpeg(), "image/png")).status).toBe(415);
    expect((await f.owner.upload(url, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).status).toBe(400);
    expect((await f.owner.upload(url, jpeg(1_500_001))).status).toBe(413);
    const res = await f.owner.upload(url, jpeg(200_000));
    expect(res.status).toBe(201);
    const { id: photo } = await json<{ id: string }>(res);

    const got = await f.gran.get(`${f.base}/photos/${photo}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/jpeg");
    expect(got.headers.get("cache-control")).toBe("private, max-age=604800");
    expect((await got.arrayBuffer()).byteLength).toBe(200_000);
    expect((await f.stranger.get(`${f.base}/photos/${photo}`)).status).toBe(404);
    expect((await h.client().get(`${f.base}/photos/${photo}`)).status).toBe(401);
    // nor through another family's address
    const theirs = (await f.stranger.me()).families[0]!.id;
    expect((await f.stranger.get(`/api/families/${theirs}/photos/${photo}`)).status).toBe(404);
    // every other answer stays uncached
    expect((await f.gran.get(f.base)).headers.get("cache-control")).toBe("no-store");

    // someone limited to another child does not see this one's photo
    const { id: second } = await json<{ id: string }>(
      await f.owner.post(`${f.base}/children`, { name: "Άννα", birthDate: null, school: null }),
    );
    await f.owner.patch(`${f.base}/members/${await id(f.gran)}`, {
      ...asMember,
      childIds: [second],
    });
    expect((await f.gran.get(`${f.base}/photos/${photo}`)).status).toBe(404);
    expect((await f.gran.upload(url, jpeg())).status).toBe(404);
    // and it cannot become another child's picture
    const wrong = await f.owner.patch(`${f.base}/children/${second}`, { photoId: photo });
    expect(wrong.status).toBe(400);
    expect((await f.owner.patch(`${f.base}/children/${f.child}`, { photoId: photo })).status).toBe(
      200,
    );
  });
});

describe("saved questions (M10)", () => {
  const query = {
    subject: "night",
    slot: null,
    metric: "duration",
    groupBy: "weekday",
    period: { last: 56 },
    compare: false,
    skipTags: ["sick"],
    dayMode: "child",
  };

  it("are shared by owners and parents, and closed to everyone else", async () => {
    const { owner, parent, gran, stranger, base } = await family();
    const made = await parent.post(`${base}/saved-queries`, { name: "Ύπνος", query });
    expect(made.status).toBe(201);
    const saved = await json<{ id: string; name: string; createdBy: string }>(made);
    expect(saved.createdBy).toBe(await id(parent));
    const list = await json<{ id: string }[]>(await owner.get(`${base}/saved-queries`));
    expect(list.map((x) => x.id)).toEqual([saved.id]);

    expect((await gran.get(`${base}/saved-queries`)).status).toBe(403);
    expect((await gran.post(`${base}/saved-queries`, { name: "x", query })).status).toBe(403);
    expect((await gran.delete(`${base}/saved-queries/${saved.id}`)).status).toBe(403);
    expect((await stranger.get(`${base}/saved-queries`)).status).toBe(404);

    expect((await owner.delete(`${base}/saved-queries/${saved.id}`)).status).toBe(200);
    expect((await owner.delete(`${base}/saved-queries/${saved.id}`)).status).toBe(404);
  });

  it("take only a well-formed question", async () => {
    const { owner, base } = await family();
    for (const bad of [
      { name: "", query },
      { name: "x".repeat(61), query },
      { name: "x", query: { ...query, metric: "drop table" } },
      { name: "x", query: { ...query, period: { last: 1000 } } },
      { name: "x", query: { ...query, extra: 1 } },
      { name: "x", query, family_id: "nope" },
    ]) {
      expect((await owner.post(`${base}/saved-queries`, bad)).status).toBe(400);
    }
  });
});
