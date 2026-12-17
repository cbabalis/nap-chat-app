// M13 (docs/spec/11): push subscriptions, reminder settings, the scheduler's rules, and presence.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReminderPrefs } from "../shared/api.ts";
import { defaultGrant } from "../shared/grant.ts";
import { addDays, instant } from "../shared/time.ts";
import { todayIn } from "./access.ts";
import { createHub } from "./events.ts";
import { isPushEndpoint, type Sender } from "./push.ts";
import { isQuiet, runReminders } from "./reminders.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, teacher: Client;
let familyId: string, childA: string, childB: string, ownerId: string, teacherId: string;

const TZ = "Europe/Athens";
// A day in the past, so every time below is already over.
const D = () => addDays(todayIn(TZ), -1);
const at = (day: string, h: number, m = 0) => instant(day, h * 60 + m, TZ);
const endpoint = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const keys = {
  p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
  auth: "tBHItJI5svbpez7KI4CCXg",
};

async function put(c: Client, prefs: ReminderPrefs) {
  const res = await c.request("PUT", `/api/families/${familyId}/reminders`, prefs);
  expect(res.status).toBe(200);
}
async function entry(
  child: string,
  tracker: string,
  start: number,
  over: Record<string, unknown> = {},
) {
  await h.sql`
    insert into entries (id, family_id, child_id, tracker_key, slot_key, start_at, end_at, logged_by)
    values (${crypto.randomUUID()}, ${familyId}, ${child}, ${tracker},
            ${(over.slot as string) ?? null}, ${new Date(start)},
            ${over.end ? new Date(over.end as number) : null}, ${ownerId})`;
}
function recorder(gone = false) {
  const sent: { endpoint: string; body: string }[] = [];
  const send: Sender = async (sub, payload) => {
    sent.push({ endpoint: sub.endpoint, body: (JSON.parse(payload) as { body: string }).body });
    return { gone };
  };
  return { sent, send };
}

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  ownerId = (await owner.me()).user.id;
  const [a] = await h.sql`select id from children where family_id = ${familyId}`;
  childA = a!.id as string;
  const res = await owner.post(`/api/families/${familyId}/children`, {
    name: "Άννα",
    birthDate: null,
    school: null,
  });
  childB = ((await res.json()) as { id: string }).id;
});
afterAll(() => h.drop());

describe("subscriptions", () => {
  it("only to the browsers' push services", () => {
    expect(isPushEndpoint(endpoint("x"))).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil.example/fcm.googleapis.com",
      "https://fcm.googleapis.com:8443/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://10.0.0.1/x",
      "https://localhost/x",
      "not a url",
    ]) {
      expect(isPushEndpoint(bad)).toBe(false);
    }
  });

  it("are kept for a signed-in person, and go when that device signs out", async () => {
    const key = await owner.get("/api/push/key");
    expect(key.status).toBe(200);
    expect(((await key.json()) as { publicKey: string }).publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect((await h.client().post("/api/me/push", { endpoint: endpoint("a"), keys })).status).toBe(
      401,
    );
    expect(
      (await owner.post("/api/me/push", { endpoint: "https://evil.example/x", keys })).status,
    ).toBe(400);
    expect((await owner.post("/api/me/push", { endpoint: endpoint("a"), keys })).status).toBe(201);
    const other = await h.join((await h.invite(owner, familyId)).token, "Μαρία");
    expect((await other.post("/api/me/push", { endpoint: endpoint("b"), keys })).status).toBe(201);
    expect((await other.post("/api/auth/signout")).status).toBe(200);
    const left = await h.sql`select endpoint from push_subscriptions order by endpoint`;
    expect(left.map((r) => r.endpoint)).toEqual([endpoint("a")]);
  });

  it("are removed by their owner only", async () => {
    const stranger = await h.newOwner("Ξένος");
    await stranger.request("DELETE", "/api/me/push", { endpoint: endpoint("a") });
    expect((await h.sql`select 1 from push_subscriptions`).length).toBe(1);
  });
});

describe("reminder settings", () => {
  it("have defaults, and are each member's own", async () => {
    const path = `/api/families/${familyId}/reminders`;
    expect(await (await owner.get(path)).json()).toEqual({
      missedMeal: true,
      longSleep: true,
      quietStart: "21:00",
      quietEnd: "07:00",
    });
    const half = { missedMeal: true, longSleep: true, quietStart: "21:00", quietEnd: null };
    expect((await owner.request("PUT", path, half)).status).toBe(400);
    expect((await owner.request("PUT", path, { ...half, quietEnd: "25:00" })).status).toBe(400);
    await put(owner, { missedMeal: false, longSleep: true, quietStart: null, quietEnd: null });
    expect(((await (await owner.get(path)).json()) as ReminderPrefs).missedMeal).toBe(false);
  });

  it("know quiet hours across midnight", () => {
    const p = { missedMeal: true, longSleep: true, quietStart: "21:00", quietEnd: "07:00" };
    expect(isQuiet(p, 22 * 60)).toBe(true);
    expect(isQuiet(p, 6 * 60)).toBe(true);
    expect(isQuiet(p, 7 * 60)).toBe(false);
    expect(isQuiet({ ...p, quietStart: "13:00", quietEnd: "15:00" }, 14 * 60)).toBe(true);
    expect(isQuiet({ ...p, quietStart: null, quietEnd: null }, 3 * 60)).toBe(false);
  });
});

describe("reminders", () => {
  it("a meal not logged an hour after its time: once, outside quiet hours, if wanted", async () => {
    await entry(childA, "wake", at(D(), 7));
    const { sent, send } = recorder();
    await put(owner, { missedMeal: false, longSleep: true, quietStart: null, quietEnd: null });
    expect(await runReminders(h.sql, at(D(), 9), send)).toBe(0);
    await put(owner, { missedMeal: true, longSleep: true, quietStart: "08:00", quietEnd: "10:00" });
    expect(await runReminders(h.sql, at(D(), 9), send)).toBe(0);
    await put(owner, { missedMeal: true, longSleep: true, quietStart: "21:00", quietEnd: "07:00" });
    expect(await runReminders(h.sql, at(D(), 9), send)).toBe(1);
    expect(sent[0]!.body).toBe("Νίκος: δεν έχει καταγραφεί το Πρωινό");
    expect(sent[0]!.endpoint).toBe(endpoint("a"));
    // the next run, five minutes later, sends nothing new
    expect(await runReminders(h.sql, at(D(), 9, 5), send)).toBe(0);
    // nor hours later for a meal long gone
    expect(sent.map((s) => s.body).filter((b) => b.includes("Πρωινό"))).toHaveLength(1);
  });

  it("asks if a child is awake an hour past the usual wake-up", async () => {
    for (const n of [2, 3, 4]) await entry(childB, "wake", at(addDays(D(), -n), 7));
    await entry(childB, "sleep", at(addDays(D(), -1), 21));
    const { sent, send } = recorder();
    expect(await runReminders(h.sql, at(D(), 7, 30), send)).toBe(0);
    expect(await runReminders(h.sql, at(D(), 8, 10), send)).toBeGreaterThan(0);
    expect(sent.map((s) => s.body)).toContain("Άννα: ξύπνησε;");
  });

  it("at school, a teacher gets it instead of the parents", async () => {
    const grant = { ...defaultGrant(null, todayIn(TZ)), weekdays: [1, 2, 3, 4, 5, 6, 7] };
    const { token } = await h.invite(owner, familyId, {
      role: "teacher",
      childIds: [childA],
      grant,
    });
    teacher = await h.join(token, "Κατερίνα");
    teacherId = (await teacher.me()).user.id;
    expect((await teacher.post("/api/me/push", { endpoint: endpoint("t"), keys })).status).toBe(
      201,
    );
    const { sent, send } = recorder();
    await runReminders(h.sql, at(D(), 14, 10), send);
    const lunch = sent.filter((s) => s.body.includes("Μεσημεριανό"));
    expect(lunch.map((s) => s.endpoint)).toEqual([endpoint("t")]);
    expect(teacherId).toBeTruthy();
  });

  it("forgets a subscription the push service says is gone", async () => {
    const { send } = recorder(true);
    await runReminders(h.sql, at(D(), 18, 10), send);
    const left = await h.sql`select endpoint from push_subscriptions`;
    expect(left.map((r) => r.endpoint)).not.toContain(endpoint("a"));
  });
});

describe("presence", () => {
  it("is who has the family open, told when it changes", () => {
    const hub = createHub();
    const told: string[] = [];
    const off1 = hub.subscribe("u1", ["f"], (d) => told.push(`u1 ${d}`))!;
    const off2 = hub.subscribe("u2", ["f"], (d) => told.push(`u2 ${d}`))!;
    const off3 = hub.subscribe("u2", ["f"], () => {})!;
    expect(hub.present("f").sort()).toEqual(["u1", "u2"]);
    // u1 arrives (u1 told), u2 arrives (both told), u2's second tab is no news
    const heard = () => told.filter((x) => x.includes("presence"));
    expect(heard()).toHaveLength(3);
    off3();
    // still there on another tab: nobody is told
    expect(heard()).toHaveLength(3);
    off2();
    expect(hub.present("f")).toEqual(["u1"]);
    expect(heard().slice(3)).toEqual(['u1 {"f":"f","k":"presence"}']);
    off1();
    expect(hub.present("f")).toEqual([]);
  });

  it("is for members", async () => {
    expect((await owner.get(`/api/families/${familyId}/presence`)).status).toBe(200);
    const stranger = await h.newOwner("Άλλος");
    expect((await stranger.get(`/api/families/${familyId}/presence`)).status).toBe(404);
  });
});
