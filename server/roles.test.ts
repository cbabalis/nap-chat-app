// SEC tests 3 and 4: the role matrix and forgeries, for the routes that exist at M2. Entry routes
// (and their logged_by / child_id / clock forgeries) join at M4, member editing at M6.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./testclient.ts";
import type { Child, FamilyMember, PendingInvite } from "../shared/api.ts";

let h: Harness;
type Client = ReturnType<Harness["client"]>;
let familyId: string;
let childA: string;
let childB: string;
const who: Record<string, Client> = {};

beforeAll(async () => {
  h = await createHarness();
  who.owner = await h.newOwner();
  familyId = await h.newFamily(who.owner);
  const [a] = await h.sql`select id from children where family_id = ${familyId}`;
  childA = a!.id as string;
  const [b] = await h.sql`
    insert into children (family_id, name, sort_order) values (${familyId}, 'Άννα', 1) returning id`;
  childB = b!.id as string;

  const add = async (key: string, over: Parameters<Harness["invite"]>[2]) => {
    const { token } = await h.invite(who.owner!, familyId, over);
    who[key] = await h.join(token, key);
  };
  await add("parent", { role: "parent" });
  await add("grandparent", { role: "grandparent", historyDays: 7 });
  await add("limitedGrandparent", { role: "grandparent", historyDays: 7, childIds: [childB] });
  await add("removed", { role: "parent" });
  await add("left", { role: "grandparent", historyDays: 7 });
  // rows made directly: a grant of an older shape, and one that has ended
  await add("teacher", { role: "grandparent" });
  await add("lapsedTeacher", { role: "grandparent" });

  const id = async (key: string) => (await who[key]!.me()).user.id;
  const [teacher, lapsed] = [await id("teacher"), await id("lapsedTeacher")];
  const removed = await id("removed");
  const left = await id("left");
  await h.sql`update family_members set role = 'teacher', child_ids = ${[childA]},
    "grant" = ${h.sql.json({ valid_until: "2999-01-01" })} where user_id = ${teacher}`;
  await h.sql`update family_members set role = 'teacher',
    "grant" = ${h.sql.json({ valid_until: "2000-01-01" })} where user_id = ${lapsed}`;
  await h.sql`update family_members set status = 'removed' where user_id = ${removed}`;
  await h.sql`update family_members set status = 'left' where user_id = ${left}`;

  who.stranger = await h.newOwner("Ξένος");
  await h.newFamily(who.stranger, "Άρης");
  who.anonymous = h.client();
});
afterAll(() => h.drop());

const PEOPLE = [
  "owner",
  "parent",
  "grandparent",
  "limitedGrandparent",
  "teacher",
  "lapsedTeacher",
  "removed",
  "left",
  "stranger",
  "anonymous",
];

type Row = [method: string, path: () => string, expected: number[], payload?: () => unknown];
const fam = () => `/api/families/${familyId}`;
//                               own par  gp  lgp tea laps rem left str anon
const MATRIX: Row[] = [
  ["GET", () => fam(), [200, 200, 200, 200, 200, 404, 404, 404, 404, 401]],
  ["GET", () => `${fam()}/children`, [200, 200, 200, 200, 200, 404, 404, 404, 404, 401]],
  ["GET", () => `${fam()}/members`, [200, 200, 200, 200, 200, 404, 404, 404, 404, 401]],
  ["GET", () => `${fam()}/invites`, [200, 200, 403, 403, 403, 404, 404, 404, 404, 401]],
  [
    "POST",
    () => `${fam()}/invites`,
    [201, 201, 403, 403, 403, 404, 404, 404, 404, 401],
    () => h.inviteInput(),
  ],
];

describe("role matrix", () => {
  for (const [method, path, expected, payload] of MATRIX) {
    it.each(PEOPLE.map((p, i) => [p, expected[i]!]))(
      `${method} ${path.toString().slice(6)} as %s → %i`,
      async (person, status) => {
        const res = await who[person as string]!.request(method, path(), payload?.());
        expect(res.status).toBe(status);
      },
    );
  }

  it.each([
    ["owner", 200],
    ["parent", 200],
    ["grandparent", 403],
    ["teacher", 403],
    ["removed", 404],
    ["stranger", 404],
    ["anonymous", 401],
  ])("DELETE an invite as %s → %i", async (person, status) => {
    const { id } = await h.invite(who.owner!, familyId);
    expect((await who[person]!.delete(`${fam()}/invites/${id}`)).status).toBe(status);
  });

  it("shows each person only their own children", async () => {
    const names = async (p: string) =>
      ((await (await who[p]!.get(`${fam()}/children`)).json()) as Child[]).map((c) => c.id);
    expect(await names("owner")).toEqual([childA, childB]);
    expect(await names("limitedGrandparent")).toEqual([childB]);
    expect(await names("teacher")).toEqual([childA]);
  });

  it("sends each child's school hours and trackers with it", async () => {
    const list = (await (await who.owner!.get(`${fam()}/children`)).json()) as Child[];
    expect(list[0]!.trackers.map((t) => t.key)).toEqual([
      "wake",
      "sleep",
      "meal",
      "snack",
      "activity",
    ]);
    expect(list[1]!.trackers).toEqual([]);
    expect(list[0]!.school).toBeNull();
  });

  it("keeps others' access details from those who do not manage access", async () => {
    const list = (await (await who.grandparent!.get(`${fam()}/members`)).json()) as FamilyMember[];
    expect(list.filter((m) => m.historyDays !== null)).toHaveLength(1);
    expect(list.map((m) => m.displayName)).not.toContain("removed");
    const full = (await (await who.parent!.get(`${fam()}/members`)).json()) as FamilyMember[];
    expect(full.filter((m) => m.historyDays === 7).length).toBeGreaterThan(1);
  });

  it("treats a family id that is not a uuid as not found", async () => {
    expect((await who.owner!.get("/api/families/nope")).status).toBe(404);
  });
});

describe("forgery", () => {
  const post = (path: string, payload: unknown, as = "owner") => who[as]!.post(path, payload);

  it.each(["owner", "teacher", "specialist"])("cannot invite as %s", async (role) => {
    expect((await post(`${fam()}/invites`, { ...h.inviteInput(), role })).status).toBe(400);
  });

  it.each([
    { familyId: "00000000-0000-4000-8000-000000000000" },
    { family_id: "00000000-0000-4000-8000-000000000000" },
    { id: "00000000-0000-4000-8000-000000000000" },
    { createdBy: "00000000-0000-4000-8000-000000000000" },
    { grant: { trackers: ["meal"] } },
  ])("rejects an extra invite field %o", async (extra) => {
    expect((await post(`${fam()}/invites`, { ...h.inviteInput(), ...extra })).status).toBe(400);
  });

  it("rejects extra fields when creating a family or accepting an invite", async () => {
    const input = h.familyInput();
    expect((await post("/api/families", { ...input, id: familyId })).status).toBe(400);
    const child = { ...input.child, family_id: familyId };
    expect((await post("/api/families", { ...input, child })).status).toBe(400);
    const { token } = await h.invite(who.owner!, familyId);
    const res = await h.client().post("/api/invites/accept", { token, name: "Χ", role: "owner" });
    expect(res.status).toBe(400);
  });

  it("cannot invite to another family's child", async () => {
    const [other] = await h.sql`select id from children where family_id <> ${familyId}`;
    const res = await post(`${fam()}/invites`, { ...h.inviteInput(), childIds: [other!.id] });
    expect(res.status).toBe(400);
  });

  it("cannot grant more children than the inviter has", async () => {
    const { token } = await h.invite(who.owner!, familyId, { childIds: [childA] });
    const limited = await h.join(token, "limitedParent");
    const send = (childIds: string[] | null) =>
      limited.post(`${fam()}/invites`, { ...h.inviteInput(), childIds });
    expect((await send(null)).status).toBe(403);
    expect((await send([childB])).status).toBe(403);
    expect((await send([childA])).status).toBe(201);
    const listed = (await (await limited.get(`${fam()}/invites`)).json()) as PendingInvite[];
    expect(listed).toHaveLength(1);
  });

  it("bounds input sizes and types (SEC-06)", async () => {
    const input = h.familyInput();
    for (const bad of [
      { ...input, familyName: "α".repeat(61) },
      { ...input, familyName: "   " },
      { ...input, timezone: "Mars/Olympus" },
      { ...input, trackers: ["meal", "bitcoin"] },
    ]) {
      expect((await post("/api/families", bad)).status).toBe(400);
    }
    expect((await post("/api/families", { ...input, familyName: "α".repeat(70_000) })).status).toBe(
      413,
    );
  });

  it("accepts JSON bodies only (SEC-37)", async () => {
    const res = await h.app.request("/api/families", {
      method: "POST",
      headers: {
        origin: h.config.origin,
        cookie: who.owner!.cookie,
        "content-type": "text/plain",
      },
      body: JSON.stringify(h.familyInput()),
    });
    expect(res.status).toBe(415);
  });
});

describe("creating a family", () => {
  it("makes the owner, child, trackers and audit row together", async () => {
    const owner = await h.newOwner("Νέος");
    const id = await h.newFamily(owner, "Ζωή");
    const [m] = await h.sql`select role from family_members where family_id = ${id}`;
    expect(m!.role).toBe("owner");
    const trackers = await h.sql`
      select t.tracker_key from child_trackers t join children c on c.id = t.child_id
      where c.family_id = ${id} order by t.sort_order`;
    expect(trackers.map((r) => r.tracker_key)).toEqual([
      "wake",
      "sleep",
      "meal",
      "snack",
      "activity",
    ]);
    const [a] = await h.sql`select action from audit_log where family_id = ${id}`;
    expect(a!.action).toBe("family.created");
  });
});
