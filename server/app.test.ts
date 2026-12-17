import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createTestDb } from "./testdb.ts";

let t: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createApp>;
const lines: Record<string, unknown>[] = [];

beforeAll(async () => {
  t = await createTestDb();
  app = createApp({ config: t.config, sql: t.sql, log: (l) => lines.push(l) });
});
afterAll(async () => {
  await t.drop();
});

describe("security headers", () => {
  for (const url of ["/", "/api/health", "/some/client/route", "/api/nope"]) {
    it(`are present on ${url}`, async () => {
      const res = await app.request(url);
      const csp = res.headers.get("content-security-policy")!;
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toMatch(/script-src[^;]*unsafe/);
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
    });
  }

  it("marks API responses uncacheable", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("health", () => {
  it("reports the database as reachable", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, db: true });
  });
});

describe("origin check (SEC-37)", () => {
  const post = (origin?: string) =>
    app.request("/api/health", { method: "POST", headers: origin ? { origin } : {} });

  it("rejects state-changing requests with no or a foreign Origin", async () => {
    expect((await post()).status).toBe(403);
    expect((await post("https://evil.example")).status).toBe(403);
    expect((await post(t.config.origin + ".evil.example")).status).toBe(403);
  });

  it("lets our own origin through (to the normal 404/405 handling)", async () => {
    expect((await post(t.config.origin)).status).toBe(404);
  });

  it("does not apply to GET", async () => {
    expect((await app.request("/api/health")).status).toBe(200);
  });
});

describe("static files", () => {
  it("serves index.html at / and for client routes, with no-cache", async () => {
    for (const url of ["/", "/day/2026-12-12"]) {
      const res = await app.request(url);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(await res.text()).toContain("fixture");
    }
  });

  it("serves hashed assets as immutable", async () => {
    const res = await app.request("/assets/app-abc.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("immutable");
  });

  it("does not turn a missing file into index.html", async () => {
    expect((await app.request("/assets/missing.js")).status).toBe(404);
  });

  it("does not escape the static directory", async () => {
    for (const url of ["/..%2Fsecret.txt", "/%2e%2e/secret.txt", "/..%2f..%2fpackage.json"]) {
      const res = await app.request(url);
      expect([400, 404]).toContain(res.status);
      expect(await res.text()).not.toContain("secret");
    }
  });
});

describe("api", () => {
  it("answers unknown /api paths with JSON 404, not the app shell", async () => {
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("rejects oversized bodies", async () => {
    const res = await app.request("/api/health", {
      method: "POST",
      headers: { origin: t.config.origin, "content-type": "application/json" },
      body: JSON.stringify({ x: "y".repeat(70_000) }),
    });
    expect(res.status).toBe(413);
  });

  it("logs method, route and status, never bodies or cookies (SEC-43)", async () => {
    lines.length = 0;
    await app.request("/api/health", { headers: { cookie: "cm=supersecret" } });
    const line = lines.at(-1)!;
    expect(line.route).toBe("/api/health");
    expect(Object.keys(line).sort()).toEqual(["m", "ms", "route", "s", "t"]);
    expect(JSON.stringify(lines)).not.toContain("supersecret");
  });
});
