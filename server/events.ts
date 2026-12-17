// Live updates (docs/spec/06). An event only says "go and pull": who may see what is decided in
// one place, the pull. So there is nothing here to leak (SEC-16, SEC-17).
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { loadMembership, requireAction } from "./access.ts";
import type { AppEnv } from "./types.ts";

export type EventKind = "entries" | "family" | "presence";
type Listener = (data: string) => void;

const HEARTBEAT_MS = 25_000;
/** One person's phone, tablet and a few tabs; more is something else. */
const MAX_STREAMS_PER_USER = 8;

export function createHub() {
  const families = new Map<string, Set<Listener>>();
  const users = new Map<string, number>();
  /** Whose stream each listener is: presence (docs/spec/06) is who has one open. */
  const owner = new Map<Listener, string>();
  const here = (familyId: string) =>
    new Set([...(families.get(familyId) ?? [])].map((l) => owner.get(l)!));
  const hub = {
    subscribe(userId: string, familyIds: string[], listener: Listener): (() => void) | null {
      const open = users.get(userId) ?? 0;
      if (open >= MAX_STREAMS_PER_USER) return null;
      users.set(userId, open + 1);
      owner.set(listener, userId);
      const arrived = familyIds.filter((id) => !here(id).has(userId));
      for (const id of familyIds) {
        const set = families.get(id) ?? new Set();
        families.set(id, set.add(listener));
      }
      for (const id of arrived) hub.notify(id, "presence");
      let done = false;
      return () => {
        if (done) return;
        done = true;
        users.set(userId, users.get(userId)! - 1);
        for (const id of familyIds) families.get(id)?.delete(listener);
        owner.delete(listener);
        for (const id of familyIds) if (!here(id).has(userId)) hub.notify(id, "presence");
      };
    },
    notify(familyId: string, kind: EventKind): void {
      const data = JSON.stringify({ f: familyId, k: kind });
      for (const listener of families.get(familyId) ?? []) listener(data);
    },
    /** Who has this family open right now. */
    present(familyId: string): string[] {
      return [...here(familyId)];
    },
  };
  return hub;
}
export type Hub = ReturnType<typeof createHub>;

export async function events(c: Context<AppEnv>): Promise<Response> {
  const sql = c.get("sql");
  const { userId } = c.get("user");
  const rows = await sql`
    select family_id from family_members where user_id = ${userId} and status = 'active'`;
  const ids: string[] = [];
  for (const r of rows) {
    if (await loadMembership(sql, userId, r.family_id as string)) ids.push(r.family_id as string);
  }

  const hub = c.get("events");
  let off: (() => void) | null = null;
  let send: Listener = () => {};
  off = hub.subscribe(userId, ids, (data) => send(data));
  if (!off) return c.json({ error: "too_many" }, 429);

  return streamSSE(c, async (stream) => {
    send = (data) => void stream.writeSSE({ data });
    stream.onAbort(off);
    await stream.writeSSE({ event: "ready", data: "" });
    while (!stream.aborted) {
      await stream.sleep(HEARTBEAT_MS);
      if (!stream.aborted) await stream.write(": ping\n\n");
    }
    off();
  });
}

/** Who else has the family open now: user ids only, for members who may list members. */
export async function presence(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "viewMembers");
  return c.json(c.get("events").present(m.familyId));
}
