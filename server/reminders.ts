// The reminder scheduler (docs/spec/11): every 5 minutes, in this process, look at each family in
// its own time zone and remind whoever asked for it. One reminder per rule, child and day. The
// message carries a sentence and a link, nothing else about the child.
import el from "../src/i18n/el.json" with { type: "json" };
import type { Child } from "../shared/api.ts";
import type { Entry } from "../shared/entries.ts";
import { coversTracker, inWindow, parseGrant } from "../shared/grant.ts";
import {
  canSeeChild,
  isActive,
  isGranted,
  isScoped,
  type Member,
  type Role,
} from "../shared/policy.ts";
import { instant, local, toMinutes } from "../shared/time.ts";
import {
  currentDay,
  entriesOfDay,
  slotState,
  slotsFor,
  slotTime,
  usualWake,
  type DayContext,
} from "../shared/today.ts";
import { DEFAULT_MEAL_SLOTS, type MealSlot } from "../shared/trackers.ts";
import type { Sql } from "./db.ts";
import { toEntry } from "./entries.ts";
import { DEFAULT_PREFS, type Sender, type Subscription } from "./push.ts";

const MINUTE = 60_000;
export const INTERVAL_MS = 5 * MINUTE;
/** A reminder later than this after it was due is no use any more (or the server was down). */
const STALE_MS = 3 * 60 * MINUTE;
/** A sleep started longer ago than this is a forgotten timer, not a long night. */
const NIGHT_MS = 16 * 60 * MINUTE;

export type Rule = "missed_meal" | "long_sleep";

export interface Due {
  familyId: string;
  childId: string;
  rule: Rule;
  key: string;
  day: string;
  text: string;
  recipients: string[];
}

interface Person extends Member {
  userId: string;
  prefs: typeof DEFAULT_PREFS;
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k] ?? "");

/** Quiet hours may run over midnight (21:00–07:00). */
export function isQuiet(prefs: typeof DEFAULT_PREFS, minutes: number): boolean {
  if (!prefs.quietStart || !prefs.quietEnd) return false;
  const from = toMinutes(prefs.quietStart);
  const to = toMinutes(prefs.quietEnd);
  return from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

const slotLabel = (slot: MealSlot) =>
  (slot.label ?? (el.trackers.slots as Record<string, string>)[slot.key] ?? slot.key).replaceAll(
    "­",
    "",
  );

/** What is due now, and to whom. Pure apart from the reads. */
export async function dueReminders(sql: Sql, now: number): Promise<Due[]> {
  // Only families where someone can be reached.
  const families = await sql`
    select distinct f.id, f.timezone from families f
    join family_members m on m.family_id = f.id and m.status = 'active'
    join push_subscriptions s on s.user_id = m.user_id`;
  const due: Due[] = [];
  for (const f of families) {
    due.push(...(await dueIn(sql, f.id as string, f.timezone as string, now)));
  }
  return due;
}

async function dueIn(sql: Sql, familyId: string, timezone: string, now: number): Promise<Due[]> {
  const today = local(now, timezone).date;
  const nowMinutes = local(now, timezone).minutes;
  const members = await sql`
    select m.user_id, m.role, m.child_ids, m.history_days, m."grant",
      p.missed_meal, p.long_sleep, p.quiet_start, p.quiet_end,
      exists (select 1 from push_subscriptions s where s.user_id = m.user_id) as reachable
    from family_members m
    left join reminder_prefs p on p.family_id = m.family_id and p.user_id = m.user_id
    where m.family_id = ${familyId} and m.status = 'active'`;
  const people: Person[] = members
    .filter((r) => r.reachable)
    .map((r) => ({
      userId: r.user_id as string,
      role: r.role as Role,
      childIds: r.child_ids as string[] | null,
      historyDays: r.history_days as number | null,
      grant: r.grant,
      prefs:
        r.missed_meal === null
          ? DEFAULT_PREFS
          : {
              missedMeal: r.missed_meal as boolean,
              longSleep: r.long_sleep as boolean,
              quietStart: r.quiet_start as string | null,
              quietEnd: r.quiet_end as string | null,
            },
    }))
    .filter((p) => isActive(p, today) && !isQuiet(p.prefs, nowMinutes));
  if (people.length === 0) return [];

  const children = await sql`
    select c.id, c.name, c.school,
      coalesce((select json_agg(json_build_object('key', t.tracker_key, 'enabled', t.enabled,
                                                  'config', t.config))
                from child_trackers t where t.child_id = c.id), '[]') as trackers
    from children c where c.family_id = ${familyId} and c.archived_at is null`;
  const rows = await sql`
    select * from entries
    where family_id = ${familyId} and deleted_at is null
      and start_at >= ${new Date(now - 16 * 24 * 60 * MINUTE)} and start_at <= ${new Date(now)}`;
  const entries: Entry[] = rows.map((r) => ({ ...toEntry(r), sync_state: "synced" }));

  const out: Due[] = [];
  for (const c of children) {
    const child = c as unknown as Pick<Child, "id" | "name" | "trackers">;
    const ctx: DayContext = {
      entries: entries.filter((e) => e.child_id === child.id),
      now,
      timezone,
    };
    const sees = (p: Person) => canSeeChild(p, child.id, today);
    const on = (key: string) => child.trackers.some((x) => x.key === key && x.enabled);
    const day = currentDay(ctx);
    const todays = entriesOfDay(ctx, day);

    // A meal not logged an hour after its usual time, on a day someone is logging at all.
    if (on("meal") && todays.length > 0) {
      const meal = child.trackers.find((x) => x.key === "meal");
      const slots = meal?.config.slots ?? DEFAULT_MEAL_SLOTS;
      for (const slot of slotsFor(day, slots)) {
        const minutes = slotTime(ctx, slot);
        const logged = todays.find((e) => e.tracker_key === "meal" && e.slot_key === slot.key);
        if (slotState(ctx, day, minutes, logged) !== "missed") continue;
        if (now > instant(day, minutes, timezone) + 60 * MINUTE + STALE_MS) continue;
        // At school, during the grant's hours, it is the teacher's to log (docs/spec/09).
        const teachers = people.filter((p) => {
          const grant = isScoped(p) ? parseGrant(p.grant) : null;
          return (
            !!grant &&
            sees(p) &&
            coversTracker(grant, "meal", slot.key) &&
            inWindow(grant, day, minutes)
          );
        });
        const to = (teachers.length ? teachers : people.filter((p) => !isGranted(p) && sees(p)))
          .filter((p) => p.prefs.missedMeal)
          .map((p) => p.userId);
        if (to.length === 0) continue;
        out.push({
          familyId,
          childId: child.id,
          rule: "missed_meal",
          key: slot.key,
          day,
          text: fill(el.reminders.missedMeal, { name: child.name, slot: slotLabel(slot) }),
          recipients: to,
        });
      }
    }

    // A night that runs an hour past the usual wake-up.
    const asleep = ctx.entries.find(
      (e) => e.tracker_key === "sleep" && !e.end_at && now - Date.parse(e.start_at) < NIGHT_MS,
    );
    const usual = usualWake(ctx);
    if (on("sleep") && asleep && usual !== null) {
      const wake = instant(today, usual, timezone);
      const late = now >= wake + 60 * MINUTE && now <= wake + 60 * MINUTE + STALE_MS;
      if (late && Date.parse(asleep.start_at) < wake) {
        const to = people
          .filter((p) => !isGranted(p) && sees(p) && p.prefs.longSleep)
          .map((p) => p.userId);
        if (to.length) {
          out.push({
            familyId,
            childId: child.id,
            rule: "long_sleep",
            key: "",
            day: today,
            text: fill(el.reminders.stillAsleep, { name: child.name }),
            recipients: to,
          });
        }
      }
    }
  }
  return out;
}

/** Sends what is due and not sent yet. Returns how many messages went out. */
export async function runReminders(sql: Sql, now: number, send: Sender): Promise<number> {
  let sent = 0;
  for (const d of await dueReminders(sql, now)) {
    // Claimed first: two servers, or a slow run overlapping the next, send it once.
    const [claimed] = await sql`
      insert into sent_reminders (family_id, child_id, rule, key, day)
      values (${d.familyId}, ${d.childId}, ${d.rule}, ${d.key}, ${d.day})
      on conflict do nothing returning 1 as ok`;
    if (!claimed) continue;
    const subs = (await sql`
      select id, endpoint, p256dh, auth from push_subscriptions
      where user_id in ${sql(d.recipients)}`) as unknown as Subscription[];
    const payload = JSON.stringify({
      title: "Nap Chat",
      body: d.text,
      url: "/",
      tag: `${d.rule}:${d.childId}:${d.key}`,
    });
    for (const sub of subs) {
      const { gone } = await send(sub, payload);
      if (gone) await sql`delete from push_subscriptions where id = ${sub.id}`;
      else sent++;
    }
  }
  // A month of history is plenty to de-duplicate against.
  await sql`delete from sent_reminders where day < ${local(now - 31 * 24 * 60 * MINUTE, "UTC").date}`;
  return sent;
}

/** Runs every 5 minutes for as long as the server does. */
export function startReminders(sql: Sql, send: () => Promise<Sender>): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await runReminders(sql, Date.now(), await send());
      if (n) console.log(JSON.stringify({ reminders: n }));
    } catch (error) {
      console.error(JSON.stringify({ reminders: "failed", error: String(error) }));
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
