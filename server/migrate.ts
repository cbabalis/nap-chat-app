import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "./db.ts";

// The only file allowed to use sql.unsafe(): migrations are multi-statement SQL files
// shipped with the app, never anything a request can influence.

const here = path.dirname(fileURLToPath(import.meta.url));
export const defaultMigrationsDir = path.join(here, "migrations");

const LOCK_KEY = 727_274_001; // arbitrary, stable: "child-monitor migrations"

export interface MigrateResult {
  applied: string[];
}

/**
 * Applies every `NNNN_name.sql` in `dir` that is not yet in `schema_migrations`, in filename order,
 * inside a single transaction. A transaction-level advisory lock makes two servers starting at the
 * same time apply each file exactly once.
 */
export async function migrate(
  sql: Sql,
  dir: string = defaultMigrationsDir,
): Promise<MigrateResult> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
  const applied: string[] = [];

  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
    await tx.unsafe(`set local statement_timeout = '120s'`);
    await tx`
      create table if not exists schema_migrations (
        filename text primary key,
        applied_at timestamptz not null default now()
      )`;
    const done = new Set(
      (await tx`select filename from schema_migrations`).map((r) => r.filename as string),
    );
    for (const file of files) {
      if (done.has(file)) continue;
      const body = await readFile(path.join(dir, file), "utf8");
      await tx.unsafe(body);
      await tx`insert into schema_migrations (filename) values (${file})`;
      applied.push(file);
    }
  });

  return { applied };
}
