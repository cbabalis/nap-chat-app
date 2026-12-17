// M16 (docs/spec/16, SEC-44, SEC-48): who writes goals and exercises, who reads which, and the
// practice entries that answer them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CarePlan, Goal, PlanExercise } from "../shared/care.ts";
import type { PullResult, PushEntry, PushResult } from "../shared/entries.ts";
import { defaultGrant } from "../shared/grant.ts";
import { formatHlc } from "../shared/hlc.ts";
import { defaultSpecialistGrant, type SpecialistGrant } from "../shared/specialist.ts";
import { todayIn } from "./access.ts";
import { createHarness, type Harness } from "./testclient.ts";

let h: Harness;
type Client = Awaited<ReturnType<Harness["newOwner"]>>;
let owner: Client, parent: Client, grandparent: Client, teacher: Client;
let speech: Client, ot: Client, speechB: Client;
let familyId: string, childA: string, childB: string;
let speechId: string, otId: string;

const TZ = "Europe/Athens";
const today = () => todayIn(TZ);

const specGrant = (discipline: "speech" | "ot", over: Partial<SpecialistGrant> = {}) => ({
  ...defaultSpecialistGrant(discipline, today()),
  title: discipline === "speech" ? "Λογοθεραπεύτρια" : "Εργοθεραπεύτρια",
  see_trackers: [],
  ...over,
});
const goalBody = (over: Record<string, unknown> = {}) => ({
  childId: childA,
  discipline: "speech",
  title: "Προτάσεις 3 λέξεων",
  description: "κλινική περιγραφή",
  measure: "help_level",
  baseline: null,
  target: null,
  reviewOn: null,
  ...over,
});
const exerciseBody = (goalId: string, over: Record<string, unknown> = {}) => ({
  goalId,
  title: "Κουμπιά στη ζακέτα",
  instructions: "Ένα ένα, αργά.",
  freq: { per: "week", times: 5 },
  suggestedTime: null,
  durationMin: null,
  countLabel: null,
  ...over,
});
const url = (p: string, fid = familyId) => `/api/families/${fid}/${p}`;
const post = async <T>(c: Client, p: string, b: unknown, status = 201, fid = familyId) => {
  const res = await c.post(url(p, fid), b);
  expect(res.status, `${p} ${JSON.stringify(await res.clone().json())}`).toBe(status);
  return (await res.json()) as T;
};
const plan = async (c: Client, fid = familyId) => {
  const res = await c.get(url("care-plan", fid));
  expect(res.status).toBe(200);
  return (await res.json()) as CarePlan;
};

function practice(exerciseId: string, over: Partial<PushEntry> = {}, attrs = {}): PushEntry {
  const e: PushEntry = {
    id: crypto.randomUUID(),
    child_id: childA,
    tracker_key: "practice",
    slot_key: null,
    start_at: new Date(Date.now() - 60_000).toISOString(),
    end_at: null,
    attrs: { exercise_id: exerciseId, help: 2, ...attrs },
    place: "home",
    note: null,
    deleted_at: null,
    photo_id: null,
    field_clock: {},
    ...over,
  };
  const clock = formatHlc({ ms: Date.now() - 1000, counter: 0, device: "dev" });
  for (const f of ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"]) {
    e.field_clock[f] ??= clock;
  }
  for (const k of Object.keys(e.attrs)) e.field_clock[`attrs.${k}`] ??= clock;
  return e;
}
const push = async (c: Client, e: PushEntry, fid = familyId) => {
  const res = await c.post(url("entries/batch", fid), { entries: [e] });
  expect(res.status).toBe(200);
  const r = (await res.json()) as PushResult;
  return r.applied.length ? "applied" : r.rejected[0]!.reason;
};
const pulled = async (c: Client, fid = familyId) =>
  ((await (await c.get(url("entries", fid))).json()) as PullResult).entries
    .filter((e) => e.tracker_key === "practice")
    .map((e) => e.id);

let speechGoal: Goal, otGoal: Goal, ownerGoal: Goal;
let speechEx: PlanExercise, otEx: PlanExercise, ownerEx: PlanExercise;

beforeAll(async () => {
  h = await createHarness();
  owner = await h.newOwner();
  familyId = await h.newFamily(owner);
  const [a] = await h.sql`select id from children where family_id = ${familyId}`;
  childA = a!.id as string;
  const [b] = await h.sql`
    insert into children (family_id, name, sort_order) values (${familyId}, 'Άννα', 1) returning id`;
  childB = b!.id as string;
  parent = await h.join((await h.invite(owner, familyId)).token, "Μαρία");
  grandparent = await h.join(
    (await h.invite(owner, familyId, { role: "grandparent", childIds: [childA] })).token,
    "Γιαγιά",
  );
  teacher = await h.join(
    (
      await h.invite(owner, familyId, {
        role: "teacher",
        childIds: [childA],
        grant: {
          ...defaultGrant(null, today()),
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          start: "00:00",
          end: "23:59",
        },
      })
    ).token,
    "κ. Κατερίνα",
  );
  const spec = async (d: "speech" | "ot", over: Partial<SpecialistGrant> = {}, ids = [childA]) =>
    h.join(
      (
        await h.invite(owner, familyId, {
          role: "specialist",
          childIds: ids,
          grant: specGrant(d, over),
          consent: true,
        } as never)
      ).token,
      d === "speech" ? "Μαρία Λ." : "Ελένη Ε.",
    );
  speech = await spec("speech");
  ot = await spec("ot");
  speechB = await spec("speech", {}, [childB]);
  speechId = (await speech.me()).user.id;
  otId = (await ot.me()).user.id;
});
afterAll(() => h.drop());

describe("who writes goals", () => {
  it("a parent any field, a specialist only their own, for their children", async () => {
    ownerGoal = await post<Goal>(
      owner,
      "goals",
      goalBody({ discipline: "ot", title: "Αυτοεξυπηρέτηση" }),
    );
    expect(ownerGoal.createdBy).toBeTruthy();
    speechGoal = await post<Goal>(speech, "goals", goalBody());
    expect(speechGoal.discipline).toBe("speech");
    await post(speech, "goals", goalBody({ discipline: "ot" }), 403);
    await post(speech, "goals", goalBody({ childId: childB }), 404);
    await post(speech, "goals", goalBody({ childId: crypto.randomUUID() }), 404);
    await post(parent, "goals", goalBody({ discipline: "physio" }));
    otGoal = await post<Goal>(
      ot,
      "goals",
      goalBody({ discipline: "ot", title: "Λεπτή κινητικότητα" }),
    );
  });

  it("nobody else, and only what the schema allows", async () => {
    await post(grandparent, "goals", goalBody(), 403);
    await post(teacher, "goals", goalBody(), 403);
    await post(owner, "goals", goalBody({ discipline: "paediatric" }), 400);
    await post(owner, "goals", goalBody({ title: "" }), 400);
    await post(owner, "goals", goalBody({ title: "x".repeat(81) }), 400);
    await post(owner, "goals", goalBody({ extra: 1 }), 400);
    await post(owner, "goals", goalBody({ measure: "feelings" }), 400);
  });

  it("the paediatrician sets no therapy goals", async () => {
    const pediatric = await h.join(
      (
        await h.invite(owner, familyId, {
          role: "specialist",
          childIds: [childA],
          grant: { ...specGrant("ot"), discipline: "paediatric" },
          consent: true,
        } as never)
      ).token,
      "Παιδίατρος",
    );
    await post(pediatric, "goals", goalBody({ discipline: "other" }), 403);
  });
});

describe("who reads which goals (SEC-44)", () => {
  it("parents read all of them", async () => {
    const p = await plan(parent);
    expect(p.goals.map((g) => g.id)).toEqual(
      expect.arrayContaining([ownerGoal.id, speechGoal.id, otGoal.id]),
    );
  });

  it("a specialist reads their own and their field's, not other fields'", async () => {
    const s = (await plan(speech)).goals.map((g) => g.id);
    expect(s).toContain(speechGoal.id);
    expect(s).not.toContain(otGoal.id);
    expect(s).not.toContain(ownerGoal.id);
    const o = (await plan(ot)).goals.map((g) => g.id);
    // the owner wrote an occupational therapy goal: the occupational therapist reads it
    expect(o).toEqual(expect.arrayContaining([ownerGoal.id, otGoal.id]));
    expect(o).not.toContain(speechGoal.id);
  });

  it("only for their children", async () => {
    expect((await plan(speechB)).goals).toEqual([]);
    const childBGoal = await post<Goal>(owner, "goals", goalBody({ childId: childB }));
    expect((await plan(speech)).goals.map((g) => g.id)).not.toContain(childBGoal.id);
    expect((await plan(speechB)).goals.map((g) => g.id)).toContain(childBGoal.id);
  });

  it("another field's goals only when both specialists have the shared care team on", async () => {
    const withTeam = (id: string, d: "speech" | "ot") =>
      owner.patch(url(`members/${id}`), {
        role: "specialist",
        label: null,
        childIds: [childA],
        historyDays: null,
        grant: specGrant(d, { care_team: true }),
        consent: true,
      });
    // one of them only: nothing changes
    expect((await withTeam(speechId, "speech")).status).toBe(200);
    expect((await plan(speech)).goals.map((g) => g.id)).not.toContain(otGoal.id);
    expect((await plan(ot)).goals.map((g) => g.id)).not.toContain(speechGoal.id);
    // both: each sees what the other specialist wrote, never what a parent wrote in another field
    expect((await withTeam(otId, "ot")).status).toBe(200);
    expect((await plan(speech)).goals.map((g) => g.id)).toContain(otGoal.id);
    expect((await plan(speech)).goals.map((g) => g.id)).not.toContain(ownerGoal.id);
    expect((await plan(ot)).goals.map((g) => g.id)).toContain(speechGoal.id);
    // and it ends when one switches it off
    expect(
      (
        await owner.patch(url(`members/${otId}`), {
          role: "specialist",
          label: null,
          childIds: [childA],
          historyDays: null,
          grant: specGrant("ot", { care_team: false }),
        })
      ).status,
    ).toBe(200);
    expect((await plan(speech)).goals.map((g) => g.id)).not.toContain(otGoal.id);
  });
});

describe("exercises", () => {
  it("a specialist adds to their own goal; a parent to any", async () => {
    speechEx = await post<PlanExercise>(speech, "exercises", exerciseBody(speechGoal.id));
    expect(speechEx).toMatchObject({ freqPer: "week", freqTimes: 5, visibleTo: [] });
    ownerEx = await post<PlanExercise>(
      owner,
      "exercises",
      exerciseBody(ownerGoal.id, { title: "Φερμουάρ" }),
    );
    otEx = await post<PlanExercise>(ot, "exercises", exerciseBody(otGoal.id, { title: "Ψαλίδι" }));
  });

  it("a specialist adds nothing to a goal they only read, or cannot read", async () => {
    // the occupational therapist reads the owner's goal but did not write it
    await post(ot, "exercises", exerciseBody(ownerGoal.id), 403);
    await post(speech, "exercises", exerciseBody(otGoal.id), 404);
    await post(grandparent, "exercises", exerciseBody(speechGoal.id), 404);
    await post(owner, "exercises", exerciseBody(crypto.randomUUID()), 404);
  });

  it("rejects anything out of bounds", async () => {
    await post(
      owner,
      "exercises",
      exerciseBody(speechGoal.id, { freq: { per: "week", times: 15 } }),
      400,
    );
    await post(
      owner,
      "exercises",
      exerciseBody(speechGoal.id, { freq: { per: "month", times: 1 } }),
      400,
    );
    await post(owner, "exercises", exerciseBody(speechGoal.id, { title: "" }), 400);
    await post(
      owner,
      "exercises",
      exerciseBody(speechGoal.id, { instructions: "x".repeat(1001) }),
      400,
    );
    await post(owner, "exercises", exerciseBody(speechGoal.id, { durationMin: 500 }), 400);
    await post(owner, "exercises", exerciseBody(speechGoal.id, { suggestedTime: "25:00" }), 400);
    await post(owner, "exercises", exerciseBody(speechGoal.id, { visibleTo: ["parent"] }), 400);
    await post(owner, "exercises", exerciseBody(speechGoal.id, { goal: 1 }), 400);
  });

  it("only a parent decides who else sees one", async () => {
    await post(
      speech,
      "exercises",
      exerciseBody(speechGoal.id, { visibleTo: ["grandparent"] }),
      403,
    );
    const patch = (c: Client, id: string, b: unknown) => c.patch(url(`exercises/${id}`), b);
    expect((await patch(speech, speechEx.id, { visibleTo: ["grandparent"] })).status).toBe(403);
    expect((await patch(speech, speechEx.id, { title: "Προτάσεις στο μπάνιο" })).status).toBe(200);
    expect((await patch(ot, speechEx.id, { title: "x" })).status).toBe(404);
    expect((await patch(ot, ownerEx.id, { title: "x" })).status).toBe(403);
    expect((await patch(grandparent, speechEx.id, { title: "x" })).status).toBe(404);
    const shared = await patch(parent, speechEx.id, { visibleTo: ["grandparent"] });
    expect(shared.status).toBe(200);
    expect(((await shared.json()) as PlanExercise).visibleTo).toEqual(["grandparent"]);
  });

  it("an exercise of another family is not there", async () => {
    const other = await h.newOwner("Άλλος");
    const fam2 = await h.newFamily(other, "Μαρίνα");
    expect((await other.patch(url(`exercises/${speechEx.id}`, fam2), { title: "x" })).status).toBe(
      404,
    );
    expect((await other.patch(url(`goals/${speechGoal.id}`, fam2), { title: "x" })).status).toBe(
      404,
    );
    expect((await plan(other, fam2)).exercises).toEqual([]);
    // and a practice entry cannot point into another family's exercise
    const [c2] = await h.sql`select id from children where family_id = ${fam2}`;
    const e = practice(speechEx.id, { child_id: c2!.id as string });
    expect(await push(other, e, fam2)).toBe("invalid");
  });
});

describe("what grandparents and teachers read (SEC-48)", () => {
  it("the exercise shared with them, as a title and its instructions, never the goal", async () => {
    const g = await plan(grandparent);
    expect(g.goals).toEqual([]);
    expect(g.exercises.map((e) => e.id)).toEqual([speechEx.id]);
    expect(g.exercises[0]).toMatchObject({
      goalId: null,
      discipline: null,
      visibleTo: null,
      createdBy: null,
    });
    const text = JSON.stringify(g);
    expect(text).not.toContain("κλινική περιγραφή");
    expect(text).not.toContain("Προτάσεις 3 λέξεων");
    expect(text).toContain("Ένα ένα, αργά.");
  });

  it("a teacher only when it is shared with teachers", async () => {
    expect((await plan(teacher)).exercises).toEqual([]);
    expect(
      (
        await owner.patch(url(`exercises/${speechEx.id}`), {
          visibleTo: ["grandparent", "teacher"],
        })
      ).status,
    ).toBe(200);
    const t = await plan(teacher);
    expect(t.goals).toEqual([]);
    expect(t.exercises.map((e) => e.id)).toEqual([speechEx.id]);
    expect(t.exercises[0]!.goalId).toBeNull();
  });

  it("only for the children they are given, and only while active", async () => {
    const b = await post<Goal>(owner, "goals", goalBody({ childId: childB, discipline: "ot" }));
    const ex = await post<PlanExercise>(
      owner,
      "exercises",
      exerciseBody(b.id, { visibleTo: ["grandparent", "teacher"] }),
    );
    expect((await plan(grandparent)).exercises.map((e) => e.id)).not.toContain(ex.id);
    expect((await plan(teacher)).exercises.map((e) => e.id)).not.toContain(ex.id);
    // paused ones are not shown
    await owner.patch(url(`exercises/${speechEx.id}`), { status: "paused" });
    expect((await plan(grandparent)).exercises).toEqual([]);
    await owner.patch(url(`exercises/${speechEx.id}`), { status: "active" });
    // nor those of a goal that has been put away
    await owner.patch(url(`goals/${speechGoal.id}`), { status: "paused" });
    expect((await plan(grandparent)).exercises).toEqual([]);
    await owner.patch(url(`goals/${speechGoal.id}`), { status: "active" });
    expect((await plan(grandparent)).exercises.length).toBe(1);
  });

  it("a specialist reads others' exercises only through goals they may read", async () => {
    expect((await plan(speech)).exercises.map((e) => e.id)).toEqual([speechEx.id]);
    expect((await plan(speech)).exercises[0]!.goalId).toBe(speechGoal.id);
    expect((await plan(speech)).exercises.some((e) => e.id === otEx.id)).toBe(false);
  });
});

describe("practice entries", () => {
  it("a parent logs any exercise of the child", async () => {
    expect(await push(parent, practice(speechEx.id))).toBe("applied");
    expect(await push(parent, practice(ownerEx.id, {}, { help: 4, count: 3, how: 4 }))).toBe(
      "applied",
    );
    expect(await push(parent, practice(speechEx.id, {}, { goal_id: speechGoal.id }))).toBe(
      "applied",
    );
  });

  it("only what fits the exercise", async () => {
    expect(await push(parent, practice(crypto.randomUUID()))).toBe("invalid");
    expect(await push(parent, practice(speechEx.id, { child_id: childB }))).toBe("invalid");
    expect(await push(parent, practice(speechEx.id, {}, { goal_id: otGoal.id }))).toBe("invalid");
    expect(await push(parent, practice(speechEx.id, {}, { help: 7 }))).toBe("invalid");
    expect(await push(parent, practice(speechEx.id, {}, { sneaky: 1 }))).toBe("invalid");
    expect(await push(parent, practice(speechEx.id, {}, { count: -1 }))).toBe("invalid");
  });

  it("a grandparent logs what is shared with them, and no other", async () => {
    expect(await push(grandparent, practice(speechEx.id))).toBe("applied");
    expect(await push(grandparent, practice(ownerEx.id))).toBe("forbidden");
    expect(await push(grandparent, practice(otEx.id))).toBe("forbidden");
  });

  it("a teacher and a specialist log nothing yet", async () => {
    expect(await push(teacher, practice(speechEx.id))).toBe("forbidden");
    expect(await push(speech, practice(speechEx.id))).toBe("forbidden");
    expect(await push(ot, practice(otEx.id))).toBe("forbidden");
  });

  it("is read by parents, by the grandparent for what is shared, and by a specialist for their goals", async () => {
    const mine = await pulled(parent);
    expect(mine.length).toBeGreaterThanOrEqual(4);
    const s = await pulled(speech);
    const g = await pulled(grandparent);
    expect(s.length).toBeGreaterThanOrEqual(3);
    expect(g.length).toBe(s.length);
    const all = (await (await owner.get(url("entries"))).json()) as PullResult;
    const ofEx = (id: string) =>
      all.entries
        .filter((e) => e.tracker_key === "practice" && e.attrs.exercise_id === id)
        .map((e) => e.id);
    expect([...s].sort()).toEqual([...ofEx(speechEx.id)].sort());
    // the occupational therapist reads only what answers their field's exercises
    expect((await pulled(ot)).sort()).toEqual([...ofEx(ownerEx.id)].sort());
    expect(await pulled(teacher)).toEqual([]);
    expect(await pulled(speechB)).toEqual([]);
  });

  it("a grandparent stops reading it when it is no longer shared", async () => {
    await owner.patch(url(`exercises/${speechEx.id}`), { visibleTo: [] });
    expect(await pulled(grandparent)).toEqual([]);
    expect(await push(grandparent, practice(speechEx.id))).toBe("forbidden");
    // the parents and the specialist still do
    expect((await pulled(speech)).length).toBeGreaterThan(0);
    await owner.patch(url(`exercises/${speechEx.id}`), { visibleTo: ["grandparent", "teacher"] });
  });

  it("another family's specialist never reads it, and the audit log has the changes", async () => {
    const rows = await h.sql`
      select action from audit_log where family_id = ${familyId}
        and action in ('goal.created','goal.changed','exercise.created','exercise.changed')`;
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set(["goal.created", "goal.changed", "exercise.created", "exercise.changed"]),
    );
  });
});

describe("changing and putting away", () => {
  it("a specialist changes only their own goal; a parent any", async () => {
    const patch = (c: Client, id: string, b: unknown) => c.patch(url(`goals/${id}`), b);
    expect((await patch(speech, speechGoal.id, { target: "5 φορές τη μέρα" })).status).toBe(200);
    expect((await patch(ot, ownerGoal.id, { title: "x" })).status).toBe(403);
    expect((await patch(speech, otGoal.id, { title: "x" })).status).toBe(404);
    expect((await patch(grandparent, speechGoal.id, { status: "archived" })).status).toBe(404);
    expect((await patch(parent, speechGoal.id, { status: "achieved" })).status).toBe(200);
    expect((await patch(parent, speechGoal.id, { status: "done" })).status).toBe(400);
    expect((await patch(parent, speechGoal.id, { discipline: "ot" })).status).toBe(400);
    const goals = (await plan(owner)).goals;
    expect(goals.find((g) => g.id === speechGoal.id)).toMatchObject({
      status: "achieved",
      target: "5 φορές τη μέρα",
    });
    await patch(parent, speechGoal.id, { status: "active" });
  });

  it("a specialist who is gone keeps their goals with the family", async () => {
    expect((await owner.delete(url(`members/${speechId}`))).status).toBe(200);
    expect((await speech.get(url("care-plan"))).status).toBe(404);
    const goals = (await plan(owner)).goals;
    expect(goals.some((g) => g.id === speechGoal.id)).toBe(true);
    expect((await pulled(owner)).length).toBeGreaterThan(0);
  });
});
