import postgres from "postgres";

export type Sql = postgres.Sql;

/**
 * One pool for the app. SQL is only ever written as tagged templates (sql`...`);
 * `.unsafe()` is banned by ESLint outside server/migrate.ts (SEC-40).
 */
export function connect(databaseUrl: string, options: { schema?: string; max?: number } = {}): Sql {
  return postgres(databaseUrl, {
    max: options.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    // The role also has a server-side statement_timeout (deploy/db-init.sh); this keeps
    // an unreachable database from hanging a request forever.
    connection: {
      application_name: "child-monitor",
      ...(options.schema ? { search_path: options.schema } : {}),
    },
  });
}
