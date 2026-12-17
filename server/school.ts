// What a teacher sees of home (docs/spec/09): when grant.home_summary is on, one line per granted
// child for today — when they woke, how long last night's sleep was, how many meals so far. Numbers
// only, never the entries themselves.
import type { Context } from "hono";
import type { HomeSummary } from "../shared/api.ts";
import { parseGrant } from "../shared/grant.ts";
import { canSeeChild, isScoped } from "../shared/policy.ts";
import { addDays, instant, local } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { HttpError } from "./http.ts";
import type { AppEnv } from "./types.ts";

export async function homeSummary(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const grant = parseGrant(m.grant);
  if (!isScoped(m) || !grant?.home_summary) throw new HttpError(403, "forbidden");
  const today = todayIn(m.timezone);
  const ids = (m.childIds ?? []).filter((id) => canSeeChild(m, id, today));
  if (ids.length === 0) return c.json([]);
  const sql = c.get("sql");
  const since = new Date(instant(addDays(today, -1), 12 * 60, m.timezone));
  const rows = await sql`
    select child_id, tracker_key, start_at, end_at from entries
    where family_id = ${m.familyId} and child_id in ${sql(ids)} and deleted_at is null
      and tracker_key in ('wake', 'sleep', 'meal') and start_at >= ${since}
      and start_at <= now()`;
  const out = ids.map((childId): HomeSummary => {
    const mine = rows.filter((r) => r.child_id === childId);
    const day = (d: Date) => local(d.getTime(), m.timezone);
    const wakes = mine
      .filter((r) => r.tracker_key === "wake" && day(r.start_at as Date).date === today)
      .map((r) => day(r.start_at as Date).minutes);
    // last night: the longest sleep that ended this morning
    const nights = mine
      .filter((r) => r.tracker_key === "sleep" && r.end_at && day(r.end_at as Date).date === today)
      .map((r) =>
        Math.round(((r.end_at as Date).getTime() - (r.start_at as Date).getTime()) / 60_000),
      );
    return {
      childId,
      wokeAt: wakes.length ? Math.min(...wakes) : null,
      sleepMinutes: nights.length ? Math.max(...nights) : null,
      meals: mine.filter((r) => r.tracker_key === "meal" && day(r.start_at as Date).date === today)
        .length,
    };
  });
  return c.json(out);
}
