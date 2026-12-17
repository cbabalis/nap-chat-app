// SEC test 5: invites and sign-in codes (SEC-07, SEC-12, SEC-39).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
let owner: ReturnType<Harness["client"]>;
let familyId: string;
beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
});
afterAll(() => h.drop());

const accept = (token: string, name = "Μαρία") =>
  h.client().post("/api/invites/accept", { token, name });

describe("invites", () => {
  it("store only the hash of the token", async () => {
    const { token } = await h.invite(owner, familyId);
    const rows = await h.sql`select encode(token_hash, 'hex') as hex, * from invites`;
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows.every((r) => r.hex.length === 64)).toBe(true);
  });

  it("give the same error when unknown, used, expired or revoked", async () => {
    const used = await h.invite(owner, familyId);
    expect((await accept(used.token)).status).toBe(200);

    const expired = await h.invite(owner, familyId);
    await h.sql`update invites set expires_at = now() - interval '1 second' where id = ${expired.id}`;

    const revoked = await h.invite(owner, familyId);
    expect((await owner.delete(`/api/families/${familyId}/invites/${revoked.id}`)).status).toBe(
      200,
    );

    const answers = [];
    for (const token of [used.token, expired.token, revoked.token, "A".repeat(43)]) {
      for (const path of ["/api/invites/preview", "/api/invites/accept"]) {
        const res = await h
          .client()
          .post(path, path.endsWith("accept") ? { token, name: "Χ" } : { token });
        answers.push(`${res.status} ${await res.text()}`);
      }
    }
    expect(new Set(answers)).toEqual(new Set(['410 {"error":"invite_invalid"}']));
  });

  it("let exactly one of many concurrent accepts win", async () => {
    for (let round = 0; round < 3; round++) {
      const { id, token } = await h.invite(owner, familyId);
      const [before] = await h.sql`select count(*)::int as n from users`;
      const results = await Promise.all([accept(token, "Α"), accept(token, "Β")]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
      // the loser leaves nothing behind
      const [after] = await h.sql`select count(*)::int as n from users`;
      expect(after!.n).toBe(before!.n + 1);
      const [joined] = await h.sql`
        select count(*)::int as n from audit_log
        where action = 'member.joined' and meta->>'invite' = ${id}`;
      expect(joined!.n).toBe(1);
    }
  });

  it("show who is inviting and to which children before accepting", async () => {
    const { token } = await h.invite(owner, familyId, { role: "grandparent", historyDays: 7 });
    const res = await h.client().post("/api/invites/preview", { token });
    expect(await res.json()).toEqual({
      kind: "family",
      role: "grandparent",
      label: null,
      familyName: "Οικογένεια του Νίκος",
      inviterName: "Αντώνης",
      childNames: ["Νίκος"],
    });
  });

  it("need a name from someone who is not signed in, without using the link up", async () => {
    const { token } = await h.invite(owner, familyId);
    expect((await h.client().post("/api/invites/accept", { token })).status).toBe(400);
    expect((await accept(token)).status).toBe(200);
  });

  it("add a membership to a signed-in account instead of making a new one", async () => {
    const other = await h.newOwner("Άλλη");
    const theirs = await h.newFamily(other, "Ελένη");
    const { token } = await h.invite(other, theirs, { role: "grandparent", historyDays: 30 });
    const before = (await owner.me()).user.id;
    expect((await owner.post("/api/invites/accept", { token })).status).toBe(200);
    const me = await owner.me();
    expect(me.user.id).toBe(before);
    expect(me.families.map((f) => [f.id, f.role])).toEqual([
      [familyId, "owner"],
      [theirs, "grandparent"],
    ]);
    expect(me.lastFamilyId).toBe(theirs);
  });

  it("neither consume the link nor demote someone who is already a member", async () => {
    const { token } = await h.invite(owner, familyId, { role: "grandparent", historyDays: 7 });
    expect((await owner.post("/api/invites/accept", { token })).status).toBe(200);
    expect((await owner.me()).families.find((f) => f.id === familyId)!.role).toBe("owner");
    expect((await accept(token)).status).toBe(200);
  });

  it("bring a removed member back with exactly what the new link says", async () => {
    const first = await h.invite(owner, familyId);
    const back = await h.join(first.token, "Πάλι");
    const userId = (await back.me()).user.id;
    await h.sql`update family_members set status = 'removed' where user_id = ${userId}`;
    expect((await back.get(`/api/families/${familyId}`)).status).toBe(404);
    const again = await h.invite(owner, familyId, { role: "grandparent", historyDays: 30 });
    expect((await back.post("/api/invites/accept", { token: again.token })).status).toBe(200);
    const [m] = await h.sql`
      select role, history_days, status from family_members where user_id = ${userId}`;
    expect({ ...m }).toEqual({ role: "grandparent", history_days: 30, status: "active" });
  });

  it("can be revoked only by the family they belong to", async () => {
    const { id } = await h.invite(owner, familyId);
    const other = await h.newOwner("Ξένος");
    const theirs = await h.newFamily(other, "Άρης");
    expect((await other.delete(`/api/families/${theirs}/invites/${id}`)).status).toBe(404);
    expect((await other.delete(`/api/families/${familyId}/invites/${id}`)).status).toBe(404);
  });

  it("replace the earlier owner link when a new one is printed", async () => {
    const first = await h.ownerToken();
    const second = await h.ownerToken();
    expect((await accept(first)).status).toBe(410);
    expect((await accept(second)).status).toBe(200);
  });
});

describe("sign-in codes", () => {
  const signIn = (code: string, c = h.client()) => c.post("/api/auth/signin-code", { code });

  it("work once, on another device, and then fail", async () => {
    const userId = (await owner.me()).user.id;
    const code = await h.code(userId);
    expect(code).toMatch(/^\d{8}$/);
    const second = h.client();
    expect((await signIn(code, second)).status).toBe(200);
    expect((await second.me()).user.id).toBe(userId);
    expect((await signIn(code)).status).toBe(410);
  });

  it("fail when expired or replaced, with the same answer as a wrong one", async () => {
    const userId = (await owner.me()).user.id;
    const old = await h.code(userId);
    const next = await h.code(userId);
    await h.sql`update signin_codes set expires_at = now() - interval '1 second'`;
    const answers = [];
    for (const code of [old, next, "00000000"]) {
      const res = await signIn(code);
      answers.push(`${res.status} ${await res.text()}`);
    }
    expect(new Set(answers)).toEqual(new Set(['410 {"error":"bad_code"}']));
  });

  it("are recorded in the audit log without the code", async () => {
    const userId = (await owner.me()).user.id;
    const code = await h.code(userId);
    const rows = await h.sql`select * from audit_log where action = 'signin_code.created'`;
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(code);
  });
});

describe("sessions (SEC-36)", () => {
  it("set an HttpOnly, SameSite=Strict cookie and store only its hash", async () => {
    const userId = (await owner.me()).user.id;
    const res = await h.client().post("/api/auth/signin-code", { code: await h.code(userId) });
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^cm=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    const raw = cookie.slice(3, 46);
    const rows = await h.sql`select encode(token_hash, 'hex') as hex, * from sessions`;
    expect(JSON.stringify(rows)).not.toContain(raw);
  });

  it("use a __Host- Secure cookie in production", async () => {
    const { createApp } = await import("./app.ts");
    const prod = createApp({
      config: { ...h.config, production: true, origin: "https://cm.example" },
      sql: h.sql,
      log: () => {},
    });
    const userId = (await owner.me()).user.id;
    const res = await prod.request("/api/auth/signin-code", {
      method: "POST",
      headers: { origin: "https://cm.example", "content-type": "application/json" },
      body: JSON.stringify({ code: await h.code(userId) }),
    });
    expect(res.headers.get("set-cookie")).toMatch(/^__Host-cm=.*Secure/);
  });

  it("end at sign-out, after 365 idle days, and with the account", async () => {
    const userId = (await owner.me()).user.id;
    const fresh = async () => {
      const c = h.client();
      await c.post("/api/auth/signin-code", { code: await h.code(userId) });
      return c;
    };

    const a = await fresh();
    const stolen = h.client(a.cookie);
    expect((await a.post("/api/auth/signout")).status).toBe(200);
    expect((await stolen.get("/api/me")).status).toBe(401);

    const b = await fresh();
    await h.sql`update sessions set last_seen_at = now() - interval '366 days'`;
    expect((await b.get("/api/me")).status).toBe(401);

    const c = await h.newOwner("Φεύγω");
    const gone = (await c.me()).user.id;
    await h.sql`update users set deleted_at = now() where id = ${gone}`;
    expect((await c.get("/api/me")).status).toBe(401);
  });
});

describe("rate limits (SEC-39)", () => {
  async function fresh() {
    const { createApp } = await import("./app.ts");
    const app = createApp({ config: h.config, sql: h.sql, log: () => {} });
    return (ip: string, code = "00000000") =>
      app.request("/api/auth/signin-code", {
        method: "POST",
        headers: {
          origin: h.config.origin,
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ code }),
      });
  }

  it("allow 10 a minute per address, counting IPv6 by /64", async () => {
    const hit = await fresh();
    for (let i = 0; i < 10; i++) expect((await hit(`2001:db8:1:2::${i + 1}`)).status).toBe(410);
    expect((await hit("2001:db8:1:2:ffff::1")).status).toBe(429);
    expect((await hit("2001:db8:1:3::1")).status).toBe(410);
    // a client cannot pick its own address: the proxy's entry is the last one
    expect((await hit("9.9.9.9, 2001:db8:1:2::1")).status).toBe(429);
  });

  it("pause code sign-in for everyone after 30 failures, even with a good code", async () => {
    const hit = await fresh();
    for (let i = 0; i < 30; i++) expect((await hit(`192.0.2.${i}`)).status).toBe(410);
    const [user] = await h.sql`select id from users limit 1`;
    const code = await h.code(user!.id as string);
    expect((await hit("198.51.100.1", code)).status).toBe(429);
  });
});
