import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createSigninCode } from "./auth.ts";
import { loadConfig } from "./config.ts";
import { connect } from "./db.ts";
import { isUuid } from "./http.ts";
import { createOwnerLink } from "./invites.ts";
import { migrate } from "./migrate.ts";
import { probe } from "./probe.ts";
import { vapidKeys, webPushSender } from "./push.ts";
import { startReminders } from "./reminders.ts";

const USAGE = `usage: server <command>
  serve         apply pending migrations, then start the HTTP server
  migrate       apply pending migrations and exit
  new-family-link [--if-none]
                print a one-time "create your own family" link; with --if-none, only while
                nobody has an account yet
  signin-code --user <id>
                print a single-use sign-in code; without a known id, list the users
  healthcheck   exit 0 if the running server answers /api/health (used by Docker)
  probe <ip>    prove this container is confined: db reachable, outside only HTTPS (used by run.sh)`;

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const config = loadConfig();

  switch (command) {
    case "serve": {
      const sql = connect(config.databaseUrl);
      const { applied } = await migrate(sql);
      for (const f of applied) console.log(JSON.stringify({ migrated: f }));
      const app = createApp({ config, sql });
      // Reminders (docs/spec/11), in this process: nothing else to deploy.
      startReminders(sql, async () => webPushSender(await vapidKeys(sql), config.origin));
      const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" });
      console.log(JSON.stringify({ listening: config.port, origin: config.origin }));
      const stop = () => {
        server.close();
        void sql.end({ timeout: 5 }).finally(() => process.exit(0));
      };
      process.on("SIGTERM", stop);
      process.on("SIGINT", stop);
      return -1; // keep running
    }
    case "migrate": {
      const sql = connect(config.databaseUrl, { max: 1 });
      const { applied } = await migrate(sql);
      console.log(applied.length ? `applied: ${applied.join(", ")}` : "up to date");
      await sql.end();
      return 0;
    }
    case "new-family-link": {
      const sql = connect(config.databaseUrl, { max: 1 });
      try {
        await migrate(sql);
        if (rest.includes("--if-none")) {
          const [any] = await sql`select 1 from users limit 1`;
          if (any) return 0;
        }
        console.log(`Create your family (single use, 7 days):`);
        console.log(await createOwnerLink(sql, config.origin));
        return 0;
      } finally {
        await sql.end();
      }
    }
    case "signin-code": {
      const sql = connect(config.databaseUrl, { max: 1 });
      try {
        const id = rest[0] === "--user" ? rest[1] : undefined;
        const [user] =
          id && isUuid(id)
            ? await sql`select id from users where id = ${id} and deleted_at is null`
            : [];
        if (!user) {
          console.error("usage: server signin-code --user <id>");
          for (const u of await sql`
            select id, display_name from users where deleted_at is null order by created_at`) {
            console.error(`  ${u.id}  ${u.display_name}`);
          }
          return 2;
        }
        const code = await createSigninCode(sql, user.id as string, null);
        console.log(`${code.slice(0, 4)} ${code.slice(4)}  (single use, 10 minutes)`);
        return 0;
      } finally {
        await sql.end();
      }
    }
    case "healthcheck": {
      try {
        const res = await fetch(`http://127.0.0.1:${config.port}/api/health`, {
          signal: AbortSignal.timeout(4000),
        });
        return res.ok ? 0 : 1;
      } catch {
        return 1;
      }
    }
    case "probe":
      return probe(rest[0]);
    default:
      console.error(USAGE);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code >= 0) process.exit(code);
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
