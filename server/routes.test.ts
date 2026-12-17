import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { guardOf, routes } from "./routes.ts";
import { createHarness } from "./testclient.ts";
import { createTestDb } from "./testdb.ts";

// SEC-38: the route table is closed by default. This test grows with every milestone's routes.

let t: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  t = await createTestDb();
  app = createApp({ config: t.config, sql: t.sql, log: () => {} });
});
afterAll(async () => {
  await t.drop();
});

const fill = (path: string) => path.replace(/:[A-Za-z]+/g, "00000000-0000-4000-8000-000000000000");

describe("route table", () => {
  it("has no duplicate method+path", () => {
    const keys = routes.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps every route under /api", () => {
    for (const r of routes) expect(r.path.startsWith("/api/")).toBe(true);
  });

  it("defaults to requiring a session", () => {
    expect(guardOf({ method: "GET", path: "/api/x", handler: () => new Response() })).toBe("user");
  });

  it("gives 401 without a session on every non-public route", async () => {
    for (const r of routes.filter((r) => guardOf(r) !== "public")) {
      const res = await app.request(fill(r.path), {
        method: r.method,
        headers: { origin: t.config.origin },
      });
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
  });

  it("guards every family-scoped route by membership", () => {
    for (const r of routes) {
      expect(guardOf(r) === "member", r.path).toBe(r.path.includes(":familyId"));
    }
  });

  it("gives a signed-in stranger 404 on every member route", async () => {
    const h = await createHarness();
    try {
      const owner = await h.newOwner();
      const familyId = await h.newFamily(owner);
      const stranger = await h.newOwner("Ξένος");
      const members = routes.filter((r) => guardOf(r) === "member");
      expect(members.length).toBeGreaterThan(0);
      for (const r of members) {
        const path = fill(r.path.replace(":familyId", familyId));
        const res = await stranger.request(r.method, path);
        expect(res.status, `${r.method} ${r.path}`).toBe(404);
      }
    } finally {
      await h.drop();
    }
  });

  it("rate-limits every unauthenticated way in (SEC-39)", () => {
    for (const r of routes) {
      if (/^\/api\/(auth|invites)\//.test(r.path)) expect(r.limited, r.path).toBe(true);
    }
  });

  it("keeps the list of public routes explicit", () => {
    const pub = routes.filter((r) => guardOf(r) === "public").map((r) => `${r.method} ${r.path}`);
    expect(pub).toEqual([
      "GET /api/health",
      "POST /api/invites/preview",
      "POST /api/invites/accept",
      "POST /api/auth/signin-code",
    ]);
  });

  it("refuses a state-changing request from a foreign origin on every route", async () => {
    for (const r of routes.filter((r) => r.method !== "GET")) {
      const res = await app.request(fill(r.path), {
        method: r.method,
        headers: { origin: "https://evil.example" },
      });
      expect(res.status, `${r.method} ${r.path}`).toBe(403);
    }
  });
});
