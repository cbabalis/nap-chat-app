import { Hono, type Context } from "hono";
import { matchedRoutes } from "hono/route";
import { bodyLimit } from "hono/body-limit";
import { loadMembership } from "./access.ts";
import { authenticate } from "./auth.ts";
import type { Config } from "./config.ts";
import type { Sql } from "./db.ts";
import { createHub } from "./events.ts";
import { HttpError } from "./http.ts";
import { clientIp, createLimiter } from "./limiter.ts";
import { PHOTO_BYTES } from "./photos.ts";
import { guardOf, routes as defaultRoutes, type Route } from "./routes.ts";
import { staticHandler } from "./static.ts";
import type { AppEnv } from "./types.ts";

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  // React sets inline style="" attributes; element <style> blocks stay forbidden.
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export interface AppOptions {
  config: Config;
  sql: Sql;
  routes?: Route[];
  /** One JSON line per request: method, route pattern, status, duration. Never bodies or cookies (SEC-43). */
  log?: (line: Record<string, unknown>) => void;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const API_BODY_LIMIT = 64 * 1024;

/** The matched route pattern, never the URL: URLs can carry ids. */
function routeLabel(c: Context<AppEnv>): string {
  const hit = matchedRoutes(c).find((r) => r.method !== "ALL");
  if (hit) return hit.path;
  return c.req.path.startsWith("/api/") ? "/api/*" : "static";
}

export function createApp(options: AppOptions) {
  const { config, sql } = options;
  const routes = options.routes ?? defaultRoutes;
  const log = options.log ?? ((line) => console.log(JSON.stringify(line)));

  const limiter = createLimiter();
  const events = createHub();
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const started = performance.now();
    c.set("sql", sql);
    c.set("config", config);
    c.set("limiter", limiter);
    c.set("events", events);
    await next();

    const h = c.res.headers;
    h.set("Content-Security-Policy", CSP);
    h.set("Referrer-Policy", "no-referrer");
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    if (config.production) h.set("Strict-Transport-Security", "max-age=31536000");
    if (c.req.path.startsWith("/api/") && !c.get("cacheable")) h.set("Cache-Control", "no-store");

    log({
      t: new Date().toISOString(),
      m: c.req.method,
      route: routeLabel(c),
      s: c.res.status,
      ms: Math.round(performance.now() - started),
    });
  });

  // SEC-37: every state-changing request must come from our own origin.
  app.use("*", async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method) && c.req.header("origin") !== config.origin) {
      return c.json({ error: "bad_origin" }, 403);
    }
    await next();
  });

  const tooLarge = (c: Context) => c.json({ error: "too_large" }, 413);
  const small = bodyLimit({ maxSize: API_BODY_LIMIT, onError: tooLarge });
  const photo = bodyLimit({ maxSize: PHOTO_BYTES, onError: tooLarge });
  app.use("/api/*", (c, next) =>
    (/^\/api\/families\/[^/]+\/photos$/.test(c.req.path) ? photo : small)(c, next),
  );

  for (const route of routes) {
    const guard = guardOf(route);
    app.on(
      route.method,
      route.path,
      async (c, next) => {
        // SEC-39: before anything touches the database.
        if (route.limited && !limiter.allow(clientIp(c))) {
          return c.json({ error: "too_many" }, 429);
        }
        if (guard !== "public") {
          const user = await authenticate(c);
          if (!user) return c.json({ error: "unauthorized" }, 401);
          c.set("user", user);
          if (!SAFE_METHODS.has(c.req.method) && !limiter.allowWrite(user.userId)) {
            return c.json({ error: "too_many" }, 429);
          }
          if (guard === "member") {
            const familyId = c.req.param("familyId") ?? "";
            const member = await loadMembership(sql, user.userId, familyId);
            // 404, never 403: family ids must not be probeable (SEC-38).
            if (!member) return c.json({ error: "not_found" }, 404);
            c.set("member", member);
          }
        }
        return next();
      },
      route.handler,
    );
  }

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  app.all("*", staticHandler(config.staticDir));

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    log({ t: new Date().toISOString(), error: err.name, route: routeLabel(c) });
    return c.json({ error: "internal" }, 500);
  });

  return app;
}
