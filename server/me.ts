import type { Context } from "hono";
import type { Me } from "../shared/api.ts";
import { loadMembership } from "./access.ts";
import type { AppEnv } from "./types.ts";

export async function getMe(c: Context<AppEnv>): Promise<Response> {
  const sql = c.get("sql");
  const { userId } = c.get("user");
  const [user] = await sql`
    select id, display_name, color, simple_mode, last_family_id from users where id = ${userId}`;
  const rows = await sql`
    select f.id, f.name, m.role
    from family_members m join families f on f.id = m.family_id
    where m.user_id = ${userId} and m.status = 'active'
    order by m.joined_at, f.id`;
  const families: Me["families"] = [];
  for (const r of rows) {
    // Same rule as the routes: a lapsed grant hides the family.
    if (await loadMembership(sql, userId, r.id as string)) {
      families.push({ id: r.id, name: r.name, role: r.role });
    }
  }
  const last = families.find((f) => f.id === user!.last_family_id) ?? families.at(-1);
  return c.json({
    user: {
      id: user!.id,
      displayName: user!.display_name,
      color: user!.color,
      simpleMode: user!.simple_mode,
    },
    families,
    lastFamilyId: last?.id ?? null,
  } satisfies Me);
}
