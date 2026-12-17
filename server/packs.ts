// Observation packs (docs/spec/16, M17). Turning one on gives the family its trackers, as ordinary
// custom trackers that remember their pack; turning it off puts them away, never deletes them,
// because the entries made with them stay in the history.
import type { Context } from "hono";
import type postgres from "postgres";
import { newTrackerKey } from "../shared/custom.ts";
import { isPack, PACK_TRACKERS } from "../shared/packs.ts";
import { requireAction } from "./access.ts";
import { audit } from "./audit.ts";
import { body, HttpError } from "./http.ts";
import type { AppEnv } from "./types.ts";
import { z } from "zod";

export async function setPack(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  requireAction(m, "manageTrackers");
  const pack = c.req.param("pack") ?? "";
  if (!isPack(pack)) throw new HttpError(404, "not_found");
  const { enabled } = await body(c, z.strictObject({ enabled: z.boolean() }));
  await c.get("sql").begin(async (tx: postgres.TransactionSql) => {
    await tx`select 1 from families where id = ${m.familyId} for update`;
    if (!enabled) {
      await tx`
        update custom_trackers set archived_at = coalesce(archived_at, now())
        where family_id = ${m.familyId} and pack = ${pack}`;
    } else {
      for (const t of PACK_TRACKERS[pack]) {
        const [have] = await tx`
          select key from custom_trackers
          where family_id = ${m.familyId} and pack = ${pack} and pack_key = ${t.packKey}`;
        let key = have?.key as string | undefined;
        if (have) {
          await tx`update custom_trackers set archived_at = null where key = ${key!}`;
        } else {
          const [made] = await tx`
            insert into custom_trackers
              (family_id, key, label, color, icon, fields, pack, pack_key, created_by)
            values (${m.familyId}, ${newTrackerKey()}, ${t.label}, ${t.color}, ${t.icon},
                    ${tx.json(t.fields as unknown as postgres.JSONValue)}, ${pack}, ${t.packKey},
                    ${m.userId})
            returning key`;
          key = made!.key as string;
        }
        // on for every child; a child's own settings can turn it off again
        await tx`
          insert into child_trackers (child_id, tracker_key, sort_order)
          select c.id, ${key!}, coalesce((select max(sort_order) + 1 from child_trackers
                                          where child_id = c.id), 0)
          from children c where c.family_id = ${m.familyId}
          on conflict (child_id, tracker_key) do nothing`;
      }
    }
    await audit(tx, {
      familyId: m.familyId,
      actor: m.userId,
      action: "pack.changed",
      target: pack,
      meta: { enabled },
    });
  });
  c.get("events").notify(m.familyId, "family");
  const rows = await c.get("sql")`
    select * from custom_trackers where family_id = ${m.familyId} and pack = ${pack}
    order by created_at`;
  return c.json(rows.map((r) => ({ key: r.key, packKey: r.pack_key, archived: !!r.archived_at })));
}
