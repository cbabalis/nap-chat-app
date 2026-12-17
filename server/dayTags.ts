// Day tags (docs/spec/05): one tag on or off for one child-day. Who may log for a day may tag it.
import type { Context } from "hono";
import type postgres from "postgres";
import { dayTagChangeSchema, type DayTags } from "../shared/dayTags.ts";
import { canCreateEntry, canReadEntry, type Member } from "../shared/policy.ts";
import { addDays } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { body, HttpError } from "./http.ts";
import type { AppEnv } from "./types.ts";

const iso = (d: unknown) => (d as Date).toISOString();

/** The date as text: postgres.js would make it a Date at UTC midnight. */
export const columns = (sql: postgres.Sql) =>
  sql`child_id, family_id, to_char(day, 'YYYY-MM-DD') as day, tags, updated_at`;

export function toDayTags(r: postgres.Row): DayTags {
  return {
    child_id: r.child_id,
    family_id: r.family_id,
    day: r.day,
    tags: r.tags,
    updated_at: iso(r.updated_at),
  };
}

export const mayReadDayTags = (m: Member, t: DayTags, today: string) =>
  canReadEntry(m, { childId: t.child_id, date: t.day }, today);

export async function setDayTag(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const input = await body(c, dayTagChangeSchema);
  const today = todayIn(m.timezone);
  const sql = c.get("sql");
  const [child] = await sql`
    select 1 from children where id = ${input.child_id} and family_id = ${m.familyId}`;
  if (!child) throw new HttpError(400, "invalid");
  if (!canCreateEntry(m, { childId: input.child_id, date: input.day }, today)) {
    throw new HttpError(403, "forbidden");
  }
  // A child-day never starts after tomorrow's date in the family's time zone.
  if (input.day > addDays(today, 1)) throw new HttpError(400, "future");

  const on = input.on;
  const [row] = await sql`
    insert into day_tags (child_id, family_id, day, tags)
    values (${input.child_id}, ${m.familyId}, ${input.day},
            ${on ? [input.tag] : []}::text[])
    on conflict (child_id, day) do update set
      tags = case
        when not ${on}::boolean then array_remove(day_tags.tags, ${input.tag}::text)
        when ${input.tag}::text = any(day_tags.tags) then day_tags.tags
        else day_tags.tags || ${input.tag}::text
      end,
      updated_at = now()
    returning ${columns(sql)}`;
  c.get("events").notify(m.familyId, "entries");
  return c.json(toDayTags(row!));
}
