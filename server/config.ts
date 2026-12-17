// All configuration comes from environment variables, read once here.
// The browser needs none of it: the API is always same-origin (docs/spec/02).

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer`);
  return n;
}

export interface Config {
  production: boolean;
  port: number;
  databaseUrl: string;
  /** The one origin the browser app is served from; non-GET requests must carry it (SEC-37). */
  origin: string;
  staticDir: string;
  photosDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  const port = int("PORT", 8080);
  const domain = env.DOMAIN?.trim();
  const origin =
    env.APP_ORIGIN?.trim() || (domain ? `https://${domain}` : `http://127.0.0.1:${port}`);
  if (production && !origin.startsWith("https://")) {
    throw new Error("In production the app origin must be https:// (set DOMAIN)");
  }
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    if (production) throw new Error("DATABASE_URL is required");
  }
  return {
    production,
    port,
    databaseUrl: databaseUrl || "postgres://app:dev@127.0.0.1:54329/child_monitor",
    origin,
    staticDir: env.STATIC_DIR?.trim() || "dist/public",
    // In the container the volume is mounted here (docker-compose.yml).
    photosDir: env.APP_PHOTOS_DIR?.trim() || (production ? "/data/photos" : ".data/photos"),
  };
}
