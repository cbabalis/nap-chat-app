// Holes found in the pre-deployment review, each kept shut here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuditRow, Child, Device } from "../shared/api.ts";
import type { PushEntry, PushResult } from "../shared/entries.ts";
import { formatHlc } from "../shared/hlc.ts";
import { createLimiter, WRITES_PER_MINUTE } from "./limiter.ts";
import { UPLOADS_PER_HOUR } from "./photos.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.drop());

const id = async (c: Client) => (await c.me()).user.id;
const json = async <T>(res: Response) => (await res.json()) as T;
const at = (ms: number) => formatHlc({ ms, counter: 0, device: "dev" });
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function family() {
  const owner = await h.newOwner();
  const fid = await h.newFamily(owner);
  const base = `/api/families/${fid}`;
  const parent = await h.join((await h.invite(owner, fid)).token, "Μαρία");
  const gran = await h.join(
    (await h.invite(owner, fid, { role: "grandparent", historyDays: 7 })).token,
    "Ελένη",
  );
  const children = await json<Child[]>(await owner.get(`${base}/children`));
  return { owner, parent, gran, fid, base, child: children[0]!.id };
}

/** A new device, signed in with a code that `maker` got from the given address. */
async function device(maker: Client, path: string) {
  const { code } = await json<{ code: string }>(await maker.post(path));
  const c = h.client();
  expect((await c.post("/api/auth/signin-code", { code })).status).toBe(200);
  return c;
}

const running = (child: string, start: number): PushEntry => ({
  id: crypto.randomUUID(),
  child_id: child,
  tracker_key: "sleep",
  slot_key: null,
  start_at: new Date(start).toISOString(),
  end_at: null,
  attrs: {},
  place: "home",
  note: null,
  deleted_at: null,
  photo_id: null,
  field_clock: { start_at: at(start), place: at(start), note: at(start) },
});

const push = async (c: Client, base: string, e: unknown) =>
  json<PushResult>(await c.post(`${base}/entries/batch`, { entries: [e] }));

describe("devices opened with someone else's code", () => {
  it("end when the person who made the code is removed, and so do their own children", async () => {
    const f = await family();
    const who = await id(f.gran);
    const kept = await device(f.parent, `${f.base}/members/${who}/signin-code`);
    const again = await device(kept, "/api/me/signin-code");
    const listed = await json<Device[]>(await f.gran.get("/api/me/devices"));
    expect(listed.map((d) => d.codeFrom).sort()).toEqual([null, "Μαρία", "Μαρία"]);

    expect((await f.owner.delete(`${f.base}/members/${await id(f.parent)}`)).status).toBe(200);
    expect((await kept.get("/api/me")).status).toBe(401);
    expect((await again.get("/api/me")).status).toBe(401);
    expect((await f.gran.get("/api/me")).status).toBe(200);
  });

  it("do not get a family the person joins afterwards", async () => {
    const f = await family();
    const kept = await device(f.parent, `${f.base}/members/${await id(f.gran)}/signin-code`);
    const other = await h.newOwner("Άλλος");
    const theirs = await h.newFamily(other);
    const invite = await h.invite(other, theirs);
    expect((await f.gran.post("/api/invites/accept", { token: invite.token })).status).toBe(200);
    expect((await kept.get("/api/me")).status).toBe(401);
    expect((await f.gran.get("/api/me")).status).toBe(200);
  });
});

it("keeps other children's names out of a limited parent's history", async () => {
  const f = await family();
  await f.owner.post(`${f.base}/children`, { name: "Κρυφό", birthDate: null, school: null });
  await f.owner.patch(`${f.base}/members/${await id(f.parent)}`, {
    role: "parent",
    label: null,
    childIds: [f.child],
    historyDays: null,
  });
  const seen = await json<AuditRow[]>(await f.parent.get(`${f.base}/history`));
  expect(JSON.stringify(seen)).not.toContain("Κρυφό");
  const all = await json<AuditRow[]>(await f.owner.get(`${f.base}/history`));
  expect(JSON.stringify(all)).toContain("Κρυφό");
});

it("lets a timer stop change the stop and nothing else", async () => {
  const f = await family();
  const start = Date.now() - 3_600_000;
  const e = running(f.child, start);
  await push(f.owner, f.base, e);
  const later = at(Date.now() - 1000);
  const res = await push(f.gran, f.base, {
    ...e,
    end_at: new Date().toISOString(),
    field_clock: { start_at: later, place: later, note: later, end_at: later },
  });
  expect(res.rejected).toEqual([]);
  expect(res.applied[0]!.end_at).not.toBeNull();
  expect(res.applied[0]!.field_clock).toEqual({ ...e.field_clock, end_at: later });
});

describe("photos", () => {
  it("can be put on an entry only by whoever uploaded them", async () => {
    const f = await family();
    const up = await f.owner.upload(`${f.base}/photos?childId=${f.child}`, jpeg());
    const { id: photo } = await json<{ id: string }>(up);
    const mine = running(f.child, Date.now() - 1000);
    const fresh = { ...mine, photo_id: photo };
    fresh.field_clock = { ...fresh.field_clock, photo_id: at(Date.now() - 500) };
    expect((await push(f.gran, f.base, fresh)).rejected[0]?.reason).toBe("forbidden");
    // nor added afterwards to an entry of their own
    await push(f.gran, f.base, mine);
    expect((await push(f.gran, f.base, fresh)).rejected[0]?.reason).toBe("forbidden");
    expect((await push(f.owner, f.base, fresh)).rejected).toEqual([]);
  });

  it("are limited per hour", async () => {
    const f = await family();
    await h.sql`
      insert into photos (family_id, child_id, created_by, bytes)
      select ${f.fid}, ${f.child}, ${await id(f.owner)}, 1 from generate_series(1, ${UPLOADS_PER_HOUR})`;
    const res = await f.owner.upload(`${f.base}/photos?childId=${f.child}`, jpeg());
    expect(res.status).toBe(429);
  });
});

it("stops one person writing without end", () => {
  let now = 0;
  const limiter = createLimiter(() => now);
  for (let i = 0; i < WRITES_PER_MINUTE; i++) expect(limiter.allowWrite("a")).toBe(true);
  expect(limiter.allowWrite("a")).toBe(false);
  expect(limiter.allowWrite("b")).toBe(true);
  now += 60_000;
  expect(limiter.allowWrite("a")).toBe(true);
});
