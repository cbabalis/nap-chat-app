import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.ts";
import { createScratchSchema, createTestDb } from "./testdb.ts";

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.drop();
});

const uid = () => crypto.randomUUID();

async function seedChild() {
  const { sql } = t;
  const [user] = await sql`insert into users (display_name) values ('Μαρία') returning id`;
  const [fam] = await sql`insert into families (name) values ('Οικογένεια') returning id`;
  const [child] =
    await sql`insert into children (family_id, name) values (${fam!.id}, 'Νίκος') returning id`;
  return { userId: user!.id as string, familyId: fam!.id as string, childId: child!.id as string };
}

describe("migrations", () => {
  it("creates the Phase 1 tables and records itself", async () => {
    const rows = await t.sql`
      select table_name from information_schema.tables
      where table_schema = current_schema() order by 1`;
    const names = rows.map((r) => r.table_name);
    for (const n of [
      "users",
      "sessions",
      "signin_codes",
      "families",
      "family_members",
      "children",
      "child_trackers",
      "entries",
      "entry_history",
      "day_tags",
      "saved_queries",
      "meta",
      "custom_trackers",
      "specialist_views",
      "care_goals",
      "care_exercises",
      "care_sessions",
      "care_questions",
      "push_subscriptions",
      "reminder_prefs",
      "sent_reminders",
      "invites",
      "photos",
      "audit_log",
      "schema_migrations",
    ]) {
      expect(names).toContain(n);
    }
    const done = await t.sql`select filename from schema_migrations`;
    expect(done.map((r) => r.filename)).toEqual([
      "0001_init.sql",
      "0002_places.sql",
      "0003_issued_sessions.sql",
      "0004_day_tags.sql",
      "0005_saved_queries.sql",
      "0006_push.sql",
      "0007_custom_trackers.sql",
      "0008_specialist.sql",
      "0009_care_goals.sql",
      "0010_packs_sessions.sql",
    ]);
  });

  it("is idempotent", async () => {
    expect((await migrate(t.sql)).applied).toEqual([]);
  });

  it("applies each file once when two servers start at the same time", async () => {
    const scratch = await createScratchSchema();
    const a = scratch.open();
    const b = scratch.open();
    try {
      const [ra, rb] = await Promise.all([migrate(a), migrate(b)]);
      expect(ra.applied.length + rb.applied.length).toBe(10);
    } finally {
      await a.end();
      await b.end();
      await scratch.drop();
    }
  });
});

describe("schema constraints", () => {
  it("allows only one active owner per family", async () => {
    const { sql } = t;
    const { familyId, userId } = await seedChild();
    const [other] = await sql`insert into users (display_name) values ('Άλλος') returning id`;
    await sql`insert into family_members (family_id, user_id, role) values (${familyId}, ${userId}, 'owner')`;
    await expect(
      sql`insert into family_members (family_id, user_id, role) values (${familyId}, ${other!.id}, 'owner')`,
    ).rejects.toThrow(/family_members_one_owner/);
    // a removed owner no longer counts
    await sql`update family_members set status = 'removed' where family_id = ${familyId} and user_id = ${userId}`;
    await sql`insert into family_members (family_id, user_id, role) values (${familyId}, ${other!.id}, 'owner')`;
  });

  it("refuses an entry whose child belongs to another family (composite FK)", async () => {
    const { sql } = t;
    const a = await seedChild();
    const b = await seedChild();
    await expect(
      sql`insert into entries (id, family_id, child_id, tracker_key, start_at, logged_by)
          values (${uid()}, ${b.familyId}, ${a.childId}, 'meal', now(), ${a.userId})`,
    ).rejects.toThrow(/foreign key/);
    await sql`insert into entries (id, family_id, child_id, tracker_key, start_at, logged_by)
              values (${uid()}, ${a.familyId}, ${a.childId}, 'meal', now(), ${a.userId})`;
  });

  it("enforces entry checks (end before start, oversized attrs/note, bad tracker key)", async () => {
    const { sql } = t;
    const c = await seedChild();
    const ins = (over: Record<string, unknown>) => {
      const v = {
        id: uid(),
        tracker_key: "meal",
        start_at: new Date(),
        end_at: null,
        attrs: {},
        note: null as string | null,
        ...over,
      };
      return sql`insert into entries (id, family_id, child_id, tracker_key, start_at, end_at, attrs, note, logged_by)
        values (${v.id}, ${c.familyId}, ${c.childId}, ${v.tracker_key}, ${v.start_at}, ${v.end_at},
                ${sql.json(v.attrs as never)}, ${v.note}, ${c.userId})`;
    };
    await expect(ins({ end_at: new Date(Date.now() - 60_000) })).rejects.toThrow(/check/);
    await expect(ins({ attrs: { x: "y".repeat(5000) } })).rejects.toThrow(/check/);
    await expect(ins({ note: "n".repeat(1001) })).rejects.toThrow(/check/);
    await expect(ins({ tracker_key: "Bad Key!" })).rejects.toThrow(/check/);
    await ins({});
  });

  it("only allows owner links without a family, and member invites with one", async () => {
    const { sql } = t;
    const { familyId } = await seedChild();
    const exp = new Date(Date.now() + 86_400_000);
    const hash = () => Buffer.from(crypto.randomUUID());
    await sql`insert into invites (family_id, token_hash, role, expires_at) values (null, ${hash()}, 'owner', ${exp})`;
    await sql`insert into invites (family_id, token_hash, role, expires_at) values (${familyId}, ${hash()}, 'parent', ${exp})`;
    await expect(
      sql`insert into invites (family_id, token_hash, role, expires_at) values (${familyId}, ${hash()}, 'owner', ${exp})`,
    ).rejects.toThrow(/check/);
    await expect(
      sql`insert into invites (family_id, token_hash, role, expires_at) values (null, ${hash()}, 'parent', ${exp})`,
    ).rejects.toThrow(/check/);
  });

  it("cascades deleting a family through children and entries", async () => {
    const { sql } = t;
    const c = await seedChild();
    await sql`insert into entries (id, family_id, child_id, tracker_key, start_at, logged_by)
              values (${uid()}, ${c.familyId}, ${c.childId}, 'meal', now(), ${c.userId})`;
    await sql`delete from families where id = ${c.familyId}`;
    const rows = await sql`select count(*)::int as n from entries where family_id = ${c.familyId}`;
    expect(rows[0]!.n).toBe(0);
  });
});
