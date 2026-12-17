import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig, type Config } from "./config.ts";
import { connect, type Sql } from "./db.ts";
import { migrate } from "./migrate.ts";

/**
 * A throwaway schema inside the dev/CI database, migrated from scratch, so test files can run in
 * parallel against one real Postgres without seeing each other. Needs `npm run dev:db` locally.
 */
/** An empty (un-migrated) schema plus a way to open connections into it, for migration tests. */
export async function createScratchSchema(): Promise<{
  databaseUrl: string;
  open: () => Sql;
  drop: () => Promise<void>;
}> {
  const { databaseUrl } = loadConfig({ ...process.env, NODE_ENV: "test" });
  const schema = `t_${randomBytes(6).toString("hex")}`;
  const admin = connect(databaseUrl, { max: 1 });
  await admin.unsafe(`create schema ${schema}`);
  return {
    databaseUrl,
    open: () => connect(databaseUrl, { schema, max: 1 }),
    drop: async () => {
      await admin.unsafe(`drop schema ${schema} cascade`);
      await admin.end({ timeout: 2 });
    },
  };
}

export async function createTestDb(): Promise<{
  sql: Sql;
  config: Config;
  drop: () => Promise<void>;
}> {
  const config = loadConfig({ ...process.env, NODE_ENV: "test" });
  const schema = `t_${randomBytes(6).toString("hex")}`;
  const admin = connect(config.databaseUrl, { max: 1 });
  await admin.unsafe(`create schema ${schema}`);
  const sql = connect(config.databaseUrl, { schema, max: 4 });
  await migrate(sql);
  return {
    sql,
    config: {
      ...config,
      staticDir: "server/fixtures/public",
      photosDir: path.join(tmpdir(), `cm-photos-${schema}`),
    },
    drop: async () => {
      await rm(path.join(tmpdir(), `cm-photos-${schema}`), { recursive: true, force: true });
      await sql.end({ timeout: 2 });
      await admin.unsafe(`drop schema ${schema} cascade`);
      await admin.end({ timeout: 2 });
    },
  };
}
