// Web Push (docs/spec/11): the VAPID keys, each browser's subscription, and each member's
// reminder settings. The server sends to a subscription's endpoint, so only the known push
// services are accepted there: an endpoint is never a way to make this server call elsewhere.
import type { Context } from "hono";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { z } from "zod";
import type { ReminderPrefs } from "../shared/api.ts";
import type { Sql } from "./db.ts";
import { body, HttpError } from "./http.ts";
import type { AppEnv } from "./types.ts";

/** Hosts of the browsers' push services (Chrome/Android, Firefox, Safari/iOS, Edge). */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9.-]+\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.port === "" &&
      !url.username &&
      !url.password &&
      PUSH_HOSTS.some((h) => h.test(url.hostname))
    );
  } catch {
    return false;
  }
}

const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/);
export const subscriptionSchema = z.strictObject({
  endpoint: z.string().max(1024).refine(isPushEndpoint),
  keys: z.strictObject({ p256dh: base64url.max(200), auth: base64url.max(100) }),
});
const endpointSchema = z.strictObject({ endpoint: z.string().max(1024) });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const prefsSchema = z.strictObject({
  missedMeal: z.boolean(),
  longSleep: z.boolean(),
  quietStart: time.nullable(),
  quietEnd: time.nullable(),
});

export const DEFAULT_PREFS: ReminderPrefs = {
  missedMeal: true,
  longSleep: true,
  quietStart: "21:00",
  quietEnd: "07:00",
};

export interface Vapid {
  publicKey: string;
  privateKey: string;
}

/** Made once, on first use, and kept in the database (and so in its backups). */
export async function vapidKeys(sql: Sql): Promise<Vapid> {
  const [row] = await sql`select value from meta where key = 'vapid'`;
  if (row) return row.value as Vapid;
  const made = generateVAPIDKeys();
  await sql`
    insert into meta (key, value) values ('vapid', ${sql.json({ ...made })})
    on conflict (key) do nothing`;
  // Another server may have got there first: theirs is the one.
  const [kept] = await sql`select value from meta where key = 'vapid'`;
  return kept!.value as Vapid;
}

export async function pushKey(c: Context<AppEnv>): Promise<Response> {
  const { publicKey } = await vapidKeys(c.get("sql"));
  return c.json({ publicKey });
}

export async function subscribe(c: Context<AppEnv>): Promise<Response> {
  const input = await body(c, subscriptionSchema);
  const { userId, tokenHash } = c.get("user");
  const sql = c.get("sql");
  // The same browser signing in as someone else takes the subscription with it.
  await sql`
    insert into push_subscriptions (user_id, session_hash, endpoint, p256dh, auth)
    values (${userId}, ${tokenHash}, ${input.endpoint}, ${input.keys.p256dh}, ${input.keys.auth})
    on conflict (endpoint) do update set user_id = excluded.user_id,
      session_hash = excluded.session_hash, p256dh = excluded.p256dh, auth = excluded.auth`;
  // At most a handful of devices per person.
  await sql`
    delete from push_subscriptions where user_id = ${userId} and id not in (
      select id from push_subscriptions where user_id = ${userId}
      order by created_at desc limit 10)`;
  return c.json({ ok: true }, 201);
}

export async function unsubscribe(c: Context<AppEnv>): Promise<Response> {
  const { endpoint } = await body(c, endpointSchema);
  await c.get("sql")`
    delete from push_subscriptions where endpoint = ${endpoint} and user_id = ${c.get("user").userId}`;
  return c.json({ ok: true });
}

export async function getPrefs(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const [row] = await c.get("sql")`
    select missed_meal, long_sleep, quiet_start, quiet_end from reminder_prefs
    where family_id = ${m.familyId} and user_id = ${m.userId}`;
  return c.json(
    row
      ? ({
          missedMeal: row.missed_meal,
          longSleep: row.long_sleep,
          quietStart: row.quiet_start,
          quietEnd: row.quiet_end,
        } satisfies ReminderPrefs)
      : DEFAULT_PREFS,
  );
}

export async function putPrefs(c: Context<AppEnv>): Promise<Response> {
  const m = c.get("member");
  const p = await body(c, prefsSchema);
  if ((p.quietStart === null) !== (p.quietEnd === null)) throw new HttpError(400, "invalid");
  await c.get("sql")`
    insert into reminder_prefs (family_id, user_id, missed_meal, long_sleep, quiet_start, quiet_end)
    values (${m.familyId}, ${m.userId}, ${p.missedMeal}, ${p.longSleep}, ${p.quietStart},
            ${p.quietEnd})
    on conflict (family_id, user_id) do update set missed_meal = excluded.missed_meal,
      long_sleep = excluded.long_sleep, quiet_start = excluded.quiet_start,
      quiet_end = excluded.quiet_end`;
  return c.json(p);
}

export interface Subscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
export type Sender = (sub: Subscription, payload: string) => Promise<{ gone: boolean }>;

/** The real sender. A 404 or 410 means the browser dropped the subscription. */
export function webPushSender(vapid: Vapid, subject: string): Sender {
  return async (sub, payload) => {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { vapidDetails: { subject, ...vapid }, TTL: 3600, timeout: 10_000 },
      );
      return { gone: false };
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return { gone: true };
      console.error(JSON.stringify({ push: "failed", status: status ?? null }));
      return { gone: false };
    }
  };
}
