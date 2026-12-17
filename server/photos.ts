// Child and entry photos (SEC-26): JPEG only, re-encoded by the device (which drops EXIF and
// GPS), stored outside the web root and served after the same check as any other read.
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { Context } from "hono";
import { canReadEntry, canSeeChild } from "../shared/policy.ts";
import { local } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { HttpError, isUuid } from "./http.ts";
import type { AppEnv } from "./types.ts";

export const PHOTO_BYTES = 1_500_000;
const WEEK = 7 * 86_400;
/** So that no one can fill the disk the server shares with other things. */
export const UPLOADS_PER_HOUR = 100;
export const STORAGE_BYTES = 3_000_000_000;

/** Both parts are uuids from the database, never anything a request sent as a path. */
export const photoDir = (root: string, familyId: string) => path.resolve(root, familyId);
export const photoFile = (root: string, familyId: string, id: string) =>
  path.join(photoDir(root, familyId), `${id}.jpg`);
export const removePhoto = (root: string, familyId: string, id: string) =>
  rm(photoFile(root, familyId, id), { force: true });

export async function uploadPhoto(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const childId = c.req.query("childId") ?? "";
  if (c.req.header("content-type") !== "image/jpeg") throw new HttpError(415, "jpeg_only");
  const sql = c.get("sql");
  const [child] = isUuid(childId)
    ? await sql`select 1 from children where id = ${childId} and family_id = ${m.familyId}`
    : [];
  const today = todayIn(m.timezone);
  // whoever may log for this child may add a photo to what they log
  if (!child || !canReadEntry(m, { childId, date: today }, today)) {
    throw new HttpError(404, "not_found");
  }
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
    throw new HttpError(400, "not_jpeg");
  }
  const [used] = await sql`
    select coalesce(sum(bytes), 0)::float8 as total,
      (count(*) filter (
        where created_by = ${m.userId} and created_at > now() - interval '1 hour'))::int as recent
    from photos`;
  // 429, so the device keeps the picture and tries later.
  if (used!.recent >= UPLOADS_PER_HOUR || used!.total + data.length > STORAGE_BYTES) {
    throw new HttpError(429, "too_many");
  }
  const [row] = await sql`
    insert into photos (family_id, child_id, created_by, bytes)
    values (${m.familyId}, ${childId}, ${m.userId}, ${data.length})
    returning id`;
  const id = row!.id as string;
  const root = c.get("config").photosDir;
  await mkdir(photoDir(root, m.familyId), { recursive: true, mode: 0o700 });
  await writeFile(photoFile(root, m.familyId, id), data, { mode: 0o600 });
  return c.json({ id }, 201);
}

export async function getPhoto(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const id = c.req.param("photoId") ?? "";
  if (!isUuid(id)) throw new HttpError(404, "not_found");
  const sql = c.get("sql");
  const [photo] = await sql`
    select child_id from photos where id = ${id} and family_id = ${m.familyId}`;
  const today = todayIn(m.timezone);
  if (!photo || !canSeeChild(m, photo.child_id as string, today)) {
    throw new HttpError(404, "not_found");
  }
  // A photo on an entry is as visible as that entry; a child's own picture, as the child.
  const entries = await sql`
    select child_id, start_at, tracker_key, slot_key from entries
    where photo_id = ${id} and family_id = ${m.familyId}`;
  const visible =
    entries.length === 0 ||
    entries.some((e) => {
      const at = local((e.start_at as Date).getTime(), m.timezone);
      return canReadEntry(
        m,
        {
          childId: e.child_id,
          date: at.date,
          minutes: at.minutes,
          trackerKey: e.tracker_key,
          slotKey: e.slot_key,
        },
        today,
      );
    });
  if (!visible) throw new HttpError(404, "not_found");

  const file = photoFile(c.get("config").photosDir, m.familyId, id);
  const info = await stat(file).catch(() => null);
  if (!info) throw new HttpError(404, "not_found");
  c.set("cacheable", true);
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(info.size),
      "Cache-Control": `private, max-age=${WEEK}`,
      // signed out, or someone else: the cached copy no longer matches
      Vary: "Cookie",
    },
  });
}
